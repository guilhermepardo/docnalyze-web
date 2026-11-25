<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/document-editor-container/index.css'
import { computed, nextTick, onMounted, provide, ref } from 'vue'
import { isAxiosError } from 'axios'
import { useRoute } from 'vue-router'
import {
  DocumentEditorContainerComponent as EjsDocumenteditorcontainer,
  Toolbar,
  type ServiceFailureArgs,
} from '@syncfusion/ej2-vue-documenteditor'
import { getFileUrl } from '@/services/files'
import http, { tokenStorage } from '@/utils/http'
import { apiErrorMessage } from '@/utils/errors'
import { nameWithExtension, withoutExtension } from '@/utils/fileNames'

provide('DocumentEditorContainer', [Toolbar])

const route = useRoute()
const fileId = computed(() => String(route.params.fileId))
/** Passed by the Document Manager; used for the heading and the download name. */
const fileName = computed(() => (typeof route.query.name === 'string' ? route.query.name : 'Document'))

/**
 * The editor's own requests (paste with formatting, restrict editing, the toolbar's Open) go to the
 * API's authenticated proxy, which forwards them to the Word Processor server. The token is read
 * once here: the editor cannot refresh its headers.
 */
const serviceUrl = `${import.meta.env.VITE_API_BASE_URL}/word-processor/`
const headers = [
  { Authorization: `Bearer ${tokenStorage.get() ?? ''}` },
  // Without it, the API answers a missing or expired token with a redirect error (500) instead of 401.
  { Accept: 'application/json' },
]

const loading = ref(true)
const error = ref('')
/** The document converted to SFDT, the editor's format. */
const sfdt = ref<string | null>(null)

const container = ref<InstanceType<typeof EjsDocumenteditorcontainer> | null>(null)

function describeError(e: unknown): string {
  if (isAxiosError(e)) {
    if (e.response?.status === 401) return 'Your session has expired. Sign in again to view this file.'
    if (e.response?.status === 502) return 'The word processor service is unavailable. Try again in a moment.'
    if (e.response && e.response.status >= 400 && e.response.status < 500) {
      return `Could not open "${fileName.value}". The file may not be a valid Word document.`
    }
  }
  return `Could not open "${fileName.value}": ${apiErrorMessage(e)}`
}

/**
 * Downloads the file from its signed link and has the Word Processor server convert it to SFDT
 * (`Import`), through the proxy and the API client so the request carries the token.
 */
async function loadDocument(): Promise<string> {
  const { url } = await getFileUrl(fileId.value)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`the download failed (${response.status}).`)

  const form = new FormData()
  form.append('files', await response.blob(), nameWithExtension(fileName.value, url, 'docx'))
  // Keep the response as text: the editor opens the SFDT JSON string as is.
  const { data } = await http.post<string>('/word-processor/Import', form, { responseType: 'text', timeout: 60_000 })
  return data
}

function onCreated() {
  const editor = container.value?.ej2Instances.documentEditor
  if (!editor || !sfdt.value) return
  editor.open(sfdt.value)
  editor.documentName = withoutExtension(fileName.value)
  editor.focusIn()
}

function onServiceFailure(args: ServiceFailureArgs) {
  if (args.status === '401') {
    error.value = 'Your session has expired. Sign in again to keep editing.'
  } else if (args.status === '502') {
    error.value = 'The word processor service is unavailable. Try again in a moment.'
  } else {
    error.value = `The word processor request failed${args.statusText ? `: ${args.statusText}` : '.'}`
  }
}

/** Downloads the edited document; converted to .docx in the browser. */
function download() {
  container.value?.ej2Instances.documentEditor.save(withoutExtension(fileName.value), 'Docx')
}

onMounted(async () => {
  try {
    sfdt.value = await loadDocument()
  } catch (e) {
    error.value = describeError(e)
  } finally {
    loading.value = false
  }
  // The container is rendered once `sfdt` is set; resize it to the space it ended up with.
  await nextTick()
  container.value?.ej2Instances.resize()
})
</script>

<template>
  <main class="view-document">
    <div class="toolbar">
      <RouterLink :to="{ name: 'document-manager' }" class="back">&larr; Documents</RouterLink>
      <h1 :title="fileName">{{ fileName }}</h1>
      <button v-if="sfdt" type="button" class="download" @click="download">Download</button>
    </div>
    <p v-if="loading">Loading…</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <ejs-documenteditorcontainer
      v-if="sfdt"
      id="document-editor"
      ref="container"
      class="editor"
      :service-url="serviceUrl"
      :headers="headers"
      :enable-toolbar="true"
      height="100%"
      @created="onCreated"
      @service-failure="onServiceFailure"
    />
  </main>
</template>

<style scoped>
.view-document {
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

.back,
.download {
  flex-shrink: 0;
}

.download {
  margin-left: auto;
}

.error {
  color: #c0392b;
  margin-bottom: 1rem;
}

.editor {
  flex: 1;
  min-height: 0;
}
</style>
