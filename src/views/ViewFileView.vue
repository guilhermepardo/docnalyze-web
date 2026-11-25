<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/pdfviewer/index.css'
import { computed, onMounted, provide, ref } from 'vue'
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
  PageOrganizer,
} from '@syncfusion/ej2-vue-pdfviewer'
import { getFileUrl } from '@/services/files'
import { tokenStorage } from '@/utils/http'
import { apiErrorMessage } from '@/utils/errors'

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
  PageOrganizer,
])

const route = useRoute()
const fileId = computed(() => String(route.params.fileId))
/** Passed by the Document Manager; used for the heading and the download name. */
const fileName = computed(() => (typeof route.query.name === 'string' ? route.query.name : 'Document'))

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
 * Short-lived signed link to the file. The PDF Viewer server downloads the document from it on Load
 * and caches it afterwards, so the link expiring later does not affect the open document.
 */
const documentPath = ref<string | null>(null)
const loading = ref(true)
const error = ref('')

const viewer = ref<InstanceType<typeof EjsPdfviewer> | null>(null)

/**
 * The link is loaded with `load()` instead of the `document-path` prop: the viewer runs that prop through
 * its HTML sanitizer, which decodes `&times` in `&timestamp=` to `×` and breaks the signed link.
 */
function onViewerCreated() {
  if (documentPath.value) viewer.value?.ej2Instances.load(documentPath.value, '')
}

function onDocumentLoadFailed() {
  error.value = `Could not open "${fileName.value}". The file may not be a valid PDF.`
}

function onAjaxRequestFailed(args: { errorStatusCode?: number; errorMessage?: string }) {
  if (args.errorStatusCode === 401) {
    error.value = 'Your session has expired. Sign in again to view this file.'
  } else if (args.errorStatusCode === 502) {
    error.value = 'The PDF viewer service is unavailable. Try again in a moment.'
  } else {
    error.value = `Could not load "${fileName.value}"${args.errorMessage ? `: ${args.errorMessage}` : '.'}`
  }
}

onMounted(async () => {
  try {
    documentPath.value = (await getFileUrl(fileId.value)).url
  } catch (e) {
    error.value = `Could not open "${fileName.value}": ${apiErrorMessage(e)}`
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <main class="view-file">
    <div class="toolbar">
      <RouterLink :to="{ name: 'document-manager' }" class="back">&larr; Documents</RouterLink>
      <h1 :title="fileName">{{ fileName }}</h1>
    </div>
    <p v-if="loading">Loading…</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <ejs-pdfviewer
      v-if="documentPath"
      id="pdf-viewer"
      ref="viewer"
      class="viewer"
      :service-url="serviceUrl"
      :ajax-request-settings="ajaxRequestSettings"
      :download-file-name="fileName"
      height="100%"
      @created="onViewerCreated"
      @document-load-failed="onDocumentLoadFailed"
      @ajax-request-failed="onAjaxRequestFailed"
    />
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

.viewer {
  flex: 1;
  min-height: 0;
}
</style>
