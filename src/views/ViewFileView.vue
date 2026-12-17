<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/pdfviewer/index.css'
import { computed, onBeforeUnmount, provide, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  PdfViewerComponent as EjsPdfviewer,
  Toolbar,
  Magnification,
  Navigation,
  LinkAnnotation,
  BookmarkView,
  ThumbnailView,
  Print,
  TextSelection,
  TextSearch,
  Annotation,
  FormFields,
  FormDesigner,
  ContextMenuItem,
} from '@syncfusion/ej2-vue-pdfviewer'
import FileComments from '@/components/FileComments.vue'
import { useFileComments } from '@/composables/useFileComments'
import { tokenStorage } from '@/utils/http'

provide('PdfViewer', [
  Toolbar,
  Magnification,
  Navigation,
  LinkAnnotation,
  BookmarkView,
  ThumbnailView,
  Print,
  TextSelection,
  TextSearch,
  Annotation,
  FormFields,
  FormDesigner,
])

const route = useRoute()
const fileId = computed(() => String(route.params.fileId))
/** Passed by the Document Manager; used for the heading and the download name. */
const fileName = computed(() =>
  typeof route.query.name === 'string' ? route.query.name : 'Document',
)

/**
 * The viewer's requests (Load, RenderPdfPages, …) go to the API's authenticated proxy, which forwards
 * them to the PDF Viewer server. The token is read once here: the viewer cannot refresh its headers.
 */
const serviceUrl = `${import.meta.env.VITE_API_BASE_URL}/pdfviewer`
const ajaxRequestSettings = {
  ajaxHeaders: [
    { headerName: 'Authorization', headerValue: `Bearer ${tokenStorage.get() ?? ''}` },
    // Without it, the API answers a missing or expired token with a redirect error (500) instead of 401.
    { headerName: 'Accept', headerValue: 'application/json' },
  ],
  withCredentials: false,
}

/**
 * Left out: opening another file (its annotations would be saved to this one), reordering pages (saved
 * annotations are placed by page number), undo (it would not reach the saved annotations) and the
 * viewer's own comments, which the panel beside it replaces.
 */
const toolbarSettings = {
  showTooltip: true,
  toolbarItems: [
    'PageNavigationTool',
    'MagnificationTool',
    'PanTool',
    'SelectionTool',
    'SearchOption',
    'PrintOption',
    'DownloadOption',
    'AnnotationEditTool',
    'FormDesignerEditTool',
    'SubmitForm',
  ],
  /** Only the kinds of annotation the app saves. */
  annotationToolbarItems: [
    'HighlightTool',
    'UnderlineTool',
    'StrikethroughTool',
    'FreeTextAnnotationTool',
    'ColorEditTool',
    'OpacityEditTool',
    'FontFamilyAnnotationTool',
    'FontSizeAnnotationTool',
    'FontColorAnnotationTool',
    'FontAlignAnnotationTool',
    'StrokeColorEditTool',
    'ThicknessEditTool',
    'AnnotationDeleteTool',
  ],
}
const contextMenuSettings = {
  contextMenuItems: [
    ContextMenuItem.Copy,
    ContextMenuItem.Highlight,
    ContextMenuItem.Underline,
    ContextMenuItem.Strikethrough,
    ContextMenuItem.Delete,
  ],
}

const error = ref('')

const viewer = ref<InstanceType<typeof EjsPdfviewer> | null>(null)

const {
  comments,
  drafts,
  loading: loadingComments,
  error: commentsError,
  selectedId,
  deletingId,
  replyLists,
  ...fileComments
} = useFileComments(fileId.value, () => viewer.value?.ej2Instances)

/* ---------- Comments width ---------- */

/** The comments' share of the width they have with the viewer, in percent. */
const MAX_COMMENTS_SHARE = 45
/** Narrower than this, the comments' buttons and dates no longer fit. */
const MIN_COMMENTS_WIDTH_PX = 260
const DEFAULT_COMMENTS_SHARE = 30
const KEYBOARD_STEP = 2
/** localStorage key: the width is kept for every file, in this browser. */
const COMMENTS_SHARE_KEY = 'docnalyze-comments-width'
/** Refitting the viewer draws its pages again, so it waits for a pause in the resizing. */
const REFIT_DELAY_MS = 150

/** The share used last, or the default when there is none or it is not valid. Storage can throw in private mode. */
function savedCommentsShare(): number {
  try {
    const share = Number(localStorage.getItem(COMMENTS_SHARE_KEY))
    if (share > 0 && share <= MAX_COMMENTS_SHARE) return share
  } catch {
    // Storage blocked: use the default.
  }
  return DEFAULT_COMMENTS_SHARE
}

const content = ref<HTMLElement | null>(null)
const commentsShare = ref(savedCommentsShare())
/** Where the drag in progress started; null when there is none. */
const drag = ref<{ x: number; share: number } | null>(null)

const contentWidth = () => content.value?.clientWidth || 1

function setCommentsShare(share: number) {
  const min = (MIN_COMMENTS_WIDTH_PX / contentWidth()) * 100
  commentsShare.value = Math.min(Math.max(share, min), MAX_COMMENTS_SHARE)
}

/** Captures the pointer, so the drag goes on over the viewer, which handles pointer events itself. */
function startDrag(event: PointerEvent) {
  if (event.button !== 0) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  // From the width shown: the share may be under the minimum in a window made smaller since.
  const shown = handle.nextElementSibling?.getBoundingClientRect().width ?? 0
  drag.value = { x: event.clientX, share: (shown / contentWidth()) * 100 }
}

function onDrag(event: PointerEvent) {
  if (!drag.value) return
  setCommentsShare(drag.value.share + ((drag.value.x - event.clientX) / contentWidth()) * 100)
}

let refitTimer: ReturnType<typeof setTimeout> | undefined

/** Refits the viewer, which only follows the window's size by itself, and remembers the width. */
watch(commentsShare, (share) => {
  try {
    localStorage.setItem(COMMENTS_SHARE_KEY, String(share))
  } catch {
    // Not saved; the width still applies until the page is left.
  }
  clearTimeout(refitTimer)
  refitTimer = setTimeout(() => viewer.value?.ej2Instances.updateViewerContainer(), REFIT_DELAY_MS)
})

onBeforeUnmount(() => clearTimeout(refitTimer))

/* ---------- Document ---------- */

/**
 * The viewer loads the file's ID, never a URL: the API checks the user can open the file and hands the
 * PDF Viewer server a short-lived signed link to it in its place. It is loaded with `load()` instead of the
 * `document-path` prop, which runs its value through the viewer's HTML sanitizer.
 */
function onViewerCreated() {
  viewer.value?.ej2Instances.load(fileId.value, '')
}

function onDocumentLoadFailed() {
  error.value = `Could not open "${fileName.value}". The file may not be a valid PDF.`
}

function onAjaxRequestFailed(args: { errorStatusCode?: number; errorMessage?: string }) {
  if (args.errorStatusCode === 401) {
    error.value = 'Your session has expired. Sign in again to view this file.'
  } else if (args.errorStatusCode === 404) {
    error.value = `Could not open "${fileName.value}": it no longer exists or is no longer shared with you.`
  } else if (args.errorStatusCode === 502) {
    error.value = 'The PDF viewer service is unavailable. Try again in a moment.'
  } else {
    error.value = `Could not load "${fileName.value}"${args.errorMessage ? `: ${args.errorMessage}` : '.'}`
  }
}
</script>

<template>
  <main class="view-file">
    <div class="toolbar">
      <RouterLink :to="{ name: 'document-manager' }" class="back">&larr; Documents</RouterLink>
      <h1 :title="fileName">{{ fileName }}</h1>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div ref="content" class="content" :class="{ resizing: drag }">
      <ejs-pdfviewer
        id="pdf-viewer"
        ref="viewer"
        class="viewer"
        :service-url="serviceUrl"
        :ajax-request-settings="ajaxRequestSettings"
        :download-file-name="fileName"
        :toolbar-settings="toolbarSettings"
        :context-menu-settings="contextMenuSettings"
        :enable-comment-panel="false"
        :enable-page-organizer="false"
        height="100%"
        @created="onViewerCreated"
        @document-load="fileComments.onDocumentLoad"
        @document-load-failed="onDocumentLoadFailed"
        @ajax-request-failed="onAjaxRequestFailed"
        @annotation-add="fileComments.onAnnotationAdd"
        @annotation-move="fileComments.onAnnotationChange"
        @annotation-resize="fileComments.onAnnotationChange"
        @annotation-properties-change="fileComments.onAnnotationChange"
        @annotation-remove="fileComments.onAnnotationRemove"
        @annotation-select="fileComments.onAnnotationSelect"
        @page-click="fileComments.onPageClick"
      />
      <div
        class="resize-handle"
        role="separator"
        tabindex="0"
        aria-label="Comments width"
        aria-orientation="vertical"
        aria-valuemin="0"
        :aria-valuemax="MAX_COMMENTS_SHARE"
        :aria-valuenow="Math.round(commentsShare)"
        :aria-valuetext="`${Math.round(commentsShare)}%`"
        title="Drag to resize"
        @pointerdown.prevent="startDrag"
        @pointermove="onDrag"
        @lostpointercapture="drag = null"
        @keydown.left.prevent="setCommentsShare(commentsShare + KEYBOARD_STEP)"
        @keydown.right.prevent="setCommentsShare(commentsShare - KEYBOARD_STEP)"
      />
      <FileComments
        class="comments"
        :style="{
          '--comments-width': `${commentsShare}%`,
          '--comments-min-width': `${MIN_COMMENTS_WIDTH_PX}px`,
          '--comments-max-width': `${MAX_COMMENTS_SHARE}%`,
        }"
        :file-id="fileId"
        :comments="comments"
        :drafts="drafts"
        :loading="loadingComments"
        :error="commentsError"
        :selected-id="selectedId"
        :deleting-id="deletingId"
        :reply-lists="replyLists"
        :save-reply="fileComments.saveReply"
        @add="fileComments.add"
        @select="fileComments.select"
        @update="fileComments.replace"
        @save-draft="fileComments.saveDraft"
        @discard-draft="fileComments.discardDraft"
        @ask-delete="(commentId) => (deletingId = commentId)"
        @cancel-delete="deletingId = null"
        @confirm-delete="fileComments.confirmDelete"
        @show-replies="fileComments.loadReplies"
        @hide-replies="fileComments.hideReplies"
        @start-reply="fileComments.startReply"
        @end-reply="fileComments.endReply"
      />
    </div>
  </main>
</template>

<style scoped>
.view-file {
  display: flex;
  flex-direction: column;
  height: 100%; /* fills the app shell's content area (App.vue) */
  padding: 1rem 0;
  box-sizing: border-box;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-bottom: 1rem;
  min-width: 0;
}

.toolbar h1 {
  font-size: 1.25rem;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.back {
  flex-shrink: 0;
}

.error {
  color: #c0392b;
  margin-bottom: 1rem;
}

.content {
  display: flex;
  flex: 1;
  min-height: 0;
}

.viewer {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden; /* its pages are wider than it until it is refitted after a resize */
}

/* Fills the gap between the viewer and the comments, with a line in the middle. */
.resize-handle {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 1rem;
  cursor: col-resize;
  touch-action: none;
}

.resize-handle::before {
  width: 4px;
  height: 3rem;
  content: '';
  background: var(--color-border-hover);
  border-radius: 2px;
}

.resize-handle:hover::before,
.resizing .resize-handle::before {
  background: var(--color-button-primary);
}

.resize-handle:focus-visible {
  outline: none;
}

.resize-handle:focus-visible::before {
  background: var(--color-button-primary);
  box-shadow: 0 0 0 3px var(--color-button-primary-ring);
}

.resizing {
  user-select: none;
}

.comments {
  flex-shrink: 0;
  width: max(var(--comments-width), var(--comments-min-width));
  max-width: var(--comments-max-width);
}

@media (max-width: 900px) {
  .content {
    flex-direction: column;
    gap: 1rem;
  }

  /* The comments are under the viewer, at its width. */
  .resize-handle {
    display: none;
  }

  .comments {
    width: auto;
    max-width: none;
    max-height: 40%;
  }
}
</style>
