<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/spreadsheet/index.css'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { isAxiosError } from 'axios'
import {
  SpreadsheetComponent as EjsSpreadsheet,
  type BeforeOpenEventArgs,
  type BeforeSaveEventArgs,
  type OpenFailureArgs,
} from '@syncfusion/ej2-vue-spreadsheet'
import http, { tokenStorage } from '@/utils/http'
import { apiErrorMessage } from '@/utils/errors'
import { withoutExtension } from '@/utils/fileNames'

const route = useRoute()
const fileId = computed(() => String(route.params.fileId))
/** Passed by the Document Manager; used for the heading and as the default save name. */
const fileName = computed(() =>
  typeof route.query.name === 'string' ? route.query.name : 'Workbook',
)

/**
 * Both go to the API's authenticated proxy, which forwards them to the Spreadsheet server. The
 * Spreadsheet's own open requests (the File menu's Open) get the token in `beforeOpen`; save requests
 * are sent by `onBeforeSave` instead.
 */
const openUrl = `${import.meta.env.VITE_API_BASE_URL}/spreadsheet/open`
const saveUrl = `${import.meta.env.VITE_API_BASE_URL}/spreadsheet/save`

const loading = ref(true)
const saving = ref(false)
const error = ref('')

const spreadsheet = ref<InstanceType<typeof EjsSpreadsheet> | null>(null)
/** The workbook converted by the Spreadsheet server (`{"Workbook": ...}`), opened once the Spreadsheet is created. */
let workbook: string | null = null

/** The file name without its extension, used when saving a copy. */
const baseName = computed(() => withoutExtension(fileName.value))

function onCreated() {
  if (workbook) spreadsheet.value?.ej2Instances.openFromJson({ file: workbook })
}

function authHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${tokenStorage.get() ?? ''}`,
    // Without it, the API answers a missing or expired token with a redirect error (500) instead of 401.
    Accept: 'application/json',
  }
}

/** The Spreadsheet sends open requests with `fetch(openUrl, requestData)`, so the token goes in here. */
function onBeforeOpen(args: BeforeOpenEventArgs) {
  const requestData = args.requestData as RequestInit
  requestData.headers = {
    ...(requestData.headers as Record<string, string> | undefined),
    ...authHeaders(),
  }
}

function onOpenFailure(args: OpenFailureArgs) {
  const status = Number(args.status)
  if (status === 401) {
    error.value = 'Your session has expired. Sign in again to view this file.'
  } else if (status === 502) {
    error.value = 'The spreadsheet service is unavailable. Try again in a moment.'
  } else {
    error.value = `Could not open "${fileName.value}". The file may not be a valid spreadsheet.`
  }
}

/** Set while `saveAsJson()` runs: it goes through `save()`, so `beforeSave` fires for it too. */
let collectingJson = false

/**
 * The Spreadsheet's own save request (a form post or a `fetch` from a worker) cannot carry the
 * token, so it is cancelled and the same form is posted through the API client instead.
 */
function onBeforeSave(args: BeforeSaveEventArgs) {
  if (collectingJson) return
  args.cancel = true
  void saveCopy(args)
}

async function saveCopy(args: BeforeSaveEventArgs) {
  const instance = spreadsheet.value?.ej2Instances
  if (!instance || saving.value) return
  error.value = ''
  saving.value = true
  try {
    collectingJson = true
    const pending = instance.saveAsJson() as Promise<{ jsonObject: { Workbook: object } }>
    collectingJson = false
    const { jsonObject } = await pending

    const name = !args.fileName || args.fileName === 'Sample' ? baseName.value : args.fileName
    const saveType = args.saveType ?? 'Xlsx'
    const form = new FormData()
    form.append('JSONData', JSON.stringify(jsonObject.Workbook))
    form.append('fileName', name)
    form.append('saveType', saveType)
    // The API forwards only these fields and refuses file names with paths.
    form.append('pdfLayoutSettings', JSON.stringify(args.pdfLayoutSettings ?? {}))

    const { data } = await http.post<Blob>('/spreadsheet/save', form, {
      responseType: 'blob',
      timeout: 60_000,
    })
    download(data, `${name}.${saveType.toLowerCase()}`)
  } catch (e) {
    error.value = describeSaveError(e)
  } finally {
    collectingJson = false
    saving.value = false
  }
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function describeSaveError(e: unknown): string {
  if (isAxiosError(e)) {
    if (e.response?.status === 401)
      return 'Your session has expired. Sign in again to save this file.'
    if (e.response?.status === 502)
      return 'The spreadsheet service is unavailable. Try again in a moment.'
    if (e.response?.status === 422) {
      return `Could not save "${fileName.value}": use a file name without slashes, colons or "..".`
    }
    // Blob responses hide the API's JSON message.
    return `Could not save "${fileName.value}": ${e.message}`
  }
  return `Could not save "${fileName.value}": ${apiErrorMessage(e)}`
}

function describeOpenError(e: unknown): string {
  if (isAxiosError(e)) {
    const status = e.response?.status
    if (status === 401) return 'Your session has expired. Sign in again to view this file.'
    if (status === 404) {
      return `Could not open "${fileName.value}": it no longer exists or is no longer shared with you.`
    }
    if (status === 502)
      return 'The spreadsheet service or file storage is unavailable. Try again in a moment.'
    if (status && status >= 400 && status < 500) {
      return `Could not open "${fileName.value}". The file may not be a valid spreadsheet.`
    }
  }
  return `Could not open "${fileName.value}": ${apiErrorMessage(e)}`
}

/**
 * Has the Spreadsheet server convert the file (`open`) through the API's proxy, which checks the user
 * can open the file and fetches it from storage itself: the browser only sends its ID.
 */
onMounted(async () => {
  try {
    const { data } = await http.post<string>(
      '/spreadsheet/open',
      { fileId: fileId.value },
      { responseType: 'text', timeout: 60_000 },
    )
    workbook = data
  } catch (e) {
    error.value = describeOpenError(e)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <main class="view-spreadsheet">
    <div class="toolbar">
      <RouterLink :to="{ name: 'document-manager' }" class="back">&larr; Documents</RouterLink>
      <h1 :title="fileName">{{ fileName }}</h1>
      <span v-if="saving" class="saving">Saving…</span>
    </div>
    <p v-if="loading">Loading…</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <ejs-spreadsheet
      v-if="!loading && workbook"
      id="spreadsheet"
      ref="spreadsheet"
      class="sheet"
      :open-url="openUrl"
      :save-url="saveUrl"
      height="100%"
      @created="onCreated"
      @before-open="onBeforeOpen"
      @open-failure="onOpenFailure"
      @before-save="onBeforeSave"
    />
  </main>
</template>

<style scoped>
.view-spreadsheet {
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
.saving {
  flex-shrink: 0;
}

.saving {
  color: #666;
}

.error {
  color: #c0392b;
  margin-bottom: 1rem;
}

.sheet {
  flex: 1;
  min-height: 0;
}
</style>
