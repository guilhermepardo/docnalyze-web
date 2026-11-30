<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/dialog/index.css'
import '@syncfusion/ej2-material3-theme/styles/pdfviewer/index.css'
import '@syncfusion/ej2-material3-theme/styles/document-editor/index.css'
import { computed, nextTick, onMounted, provide, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import { DialogComponent as EjsDialog } from '@syncfusion/ej2-vue-popups'
import {
  PdfViewerComponent as EjsPdfviewer,
  Toolbar,
  Magnification,
  Navigation,
  LinkAnnotation,
  TextSelection,
  TextSearch,
  Print,
} from '@syncfusion/ej2-vue-pdfviewer'
import {
  DocumentEditorComponent as EjsDocumenteditor,
  Print as DocumentPrint,
  Search,
  Selection,
} from '@syncfusion/ej2-vue-documenteditor'
import type { StoredFile } from '@/services/folders'
import http, { tokenStorage } from '@/utils/http'
import { apiErrorMessage } from '@/utils/errors'
import { fileTypeOf, withoutExtension } from '@/utils/fileNames'

/**
 * A read-only preview of one file in a modal: PDFs in the PDF viewer, Word documents in the document
 * editor. Spreadsheets cannot be previewed: the API has no spreadsheet service. The viewer is created
 * each time the dialog opens and destroyed when it closes, so it always shows the current file.
 */
const props = defineProps<{
  /** The file to show; null keeps the dialog closed. */
  file: StoredFile | null
  /** Name shown in the header (the upload's file name). */
  name: string
}>()

const emit = defineEmits<{ close: [] }>()

provide('PdfViewer', [
  Toolbar,
  Magnification,
  Navigation,
  LinkAnnotation,
  TextSelection,
  TextSearch,
  Print,
])
provide('DocumentEditor', [DocumentPrint, Search, Selection])

/* ---------- Dialog ---------- */

const dialog = ref<InstanceType<typeof EjsDialog> | null>(null)
/** Set once the dialog is open and sized, so the viewer is created with its real dimensions. */
const ready = ref(false)
const error = ref('')

const fileType = computed(() => (props.file ? fileTypeOf(props.file) : null))

/** Opens the dialog for a new file, closes it when the file is cleared. */
async function syncVisibility(file: StoredFile | null) {
  error.value = ''
  ready.value = false
  sfdt.value = null
  await nextTick()
  if (file) dialog.value?.show()
  else dialog.value?.hide()
}

watch(() => props.file, syncVisibility)
// The parent loads this component on first use, so the first file is already set when it mounts.
onMounted(() => syncVisibility(props.file))

function onOpen() {
  ready.value = true
  if (fileType.value === 'word') loadDocument()
  else if (fileType.value === 'excel') {
    error.value = `"${props.name}" cannot be previewed: spreadsheets are not supported yet.`
  }
}

/** Closed by the close icon, Escape or the Close button: let the parent clear the file. */
function onClose() {
  ready.value = false
  emit('close')
}

const buttons = [
  { click: () => dialog.value?.hide(), buttonModel: { content: 'Close', isPrimary: true } },
]

/** Message for a failed request, by status, naming the file. */
function describeError(status: number | undefined, fallback: string): string {
  if (status === 401) return 'Your session has expired. Sign in again to view this file.'
  if (status === 404) {
    return `Could not open "${props.name}": it no longer exists or is no longer shared with you.`
  }
  if (status === 502) return 'The preview service is unavailable. Try again in a moment.'
  return fallback
}

/* ---------- PDF ---------- */

/**
 * The viewer's requests go to the API's authenticated proxy, which checks the user can open the file
 * and hands the PDF Viewer server a short-lived link to it: the browser only sends the file's ID.
 */
const pdfServiceUrl = `${import.meta.env.VITE_API_BASE_URL}/pdfviewer`
const pdfAjaxSettings = computed(() => ({
  ajaxHeaders: [
    { headerName: 'Authorization', headerValue: `Bearer ${tokenStorage.get() ?? ''}` },
    // Without it, the API answers a missing or expired token with a redirect error (500) instead of 401.
    { headerName: 'Accept', headerValue: 'application/json' },
  ],
  withCredentials: false,
}))

/** Viewing only: no annotation, form or page-organizing tools. */
const pdfToolbar = {
  showTooltip: true,
  toolbarItems: [
    'PageNavigationTool',
    'MagnificationTool',
    'SelectionTool',
    'SearchOption',
    'PrintOption',
    'DownloadOption',
  ],
}

const pdfViewer = ref<InstanceType<typeof EjsPdfviewer> | null>(null)

/** Loaded with `load()` instead of the `document-path` prop, which runs its value through a sanitizer. */
function onPdfCreated() {
  if (props.file) pdfViewer.value?.ej2Instances.load(props.file.id, '')
}

function onPdfLoadFailed() {
  error.value = `Could not open "${props.name}". The file may not be a valid PDF.`
}

function onPdfRequestFailed(args: { errorStatusCode?: number; errorMessage?: string }) {
  error.value = describeError(
    args.errorStatusCode,
    `Could not load "${props.name}"${args.errorMessage ? `: ${args.errorMessage}` : '.'}`,
  )
}

/* ---------- Word ---------- */

const documentEditor = ref<InstanceType<typeof EjsDocumenteditor> | null>(null)
/** The document converted to SFDT, the editor's format; the editor is created once it is set. */
const sfdt = ref<string | null>(null)
const loadingDocument = ref(false)

/**
 * Has the Word Processor server convert the file to SFDT (`Import`) through the API's proxy, which
 * checks the user can open the file and fetches it from storage itself.
 */
async function loadDocument() {
  const file = props.file
  if (!file || loadingDocument.value) return
  loadingDocument.value = true
  try {
    const { data } = await http.post<string>(
      '/word-processor/Import',
      { fileId: file.id },
      { responseType: 'text', timeout: 60_000 },
    )
    if (props.file?.id === file.id) sfdt.value = data
  } catch (e) {
    const status = isAxiosError(e) ? e.response?.status : undefined
    error.value = describeError(
      status,
      status && status >= 400 && status < 500
        ? `Could not open "${props.name}". The file may not be a valid Word document.`
        : `Could not open "${props.name}": ${apiErrorMessage(e)}`,
    )
  } finally {
    loadingDocument.value = false
  }
}

function onDocumentCreated() {
  const editor = documentEditor.value?.ej2Instances
  if (!editor || !sfdt.value) return
  editor.open(sfdt.value)
  editor.documentName = withoutExtension(props.name)
}
</script>

<template>
  <ejs-dialog
    ref="dialog"
    class="file-preview"
    header="previewHeader"
    width="min(960px, 95vw)"
    height="85vh"
    :visible="false"
    :is-modal="true"
    :show-close-icon="true"
    :close-on-escape="true"
    :buttons="buttons"
    @open="onOpen"
    @close="onClose"
  >
    <!-- A template, not a string header: the file name is shown as text, never parsed as HTML. -->
    <template #previewHeader>
      <span class="preview-title" :title="name">{{ name }}</span>
    </template>
    <div class="preview-body">
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="loadingDocument">Loading…</p>
      <template v-if="ready && file">
        <ejs-pdfviewer
          v-if="fileType === 'pdf'"
          id="file-preview-pdf"
          ref="pdfViewer"
          class="viewer"
          :service-url="pdfServiceUrl"
          :ajax-request-settings="pdfAjaxSettings"
          :toolbar-settings="pdfToolbar"
          :enable-annotation="false"
          :enable-form-fields="false"
          :download-file-name="name"
          height="100%"
          @created="onPdfCreated"
          @document-load-failed="onPdfLoadFailed"
          @ajax-request-failed="onPdfRequestFailed"
        />
        <ejs-documenteditor
          v-else-if="fileType === 'word' && sfdt"
          id="file-preview-document"
          ref="documentEditor"
          class="viewer"
          :is-read-only="true"
          :enable-print="true"
          :enable-search="true"
          :enable-selection="true"
          height="100%"
          @created="onDocumentCreated"
        />
      </template>
    </div>
  </ejs-dialog>
</template>

<style scoped>
.preview-body {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.viewer {
  flex: 1;
  min-height: 0;
}

.error {
  color: var(--color-danger);
  margin-bottom: 1rem;
}
</style>

<style>
/*
 * The dialog's content area must give the viewer its full height. Not scoped: Syncfusion moves the
 * dialog to <body>, outside this component's root. Depends on Syncfusion internals: re-check when
 * upgrading @syncfusion packages.
 */
.e-dialog.file-preview .e-dlg-content {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.e-dialog.file-preview .e-dlg-header {
  min-width: 0;
}

.e-dialog.file-preview .preview-title {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
