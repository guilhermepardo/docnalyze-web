<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/drop-down-list/index.css'
import '@syncfusion/ej2-material3-theme/styles/dialog/index.css'
import { computed, defineAsyncComponent, onMounted, ref, shallowRef } from 'vue'
import { DropDownListComponent as EjsDropdownlist } from '@syncfusion/ej2-vue-dropdowns'
import { DialogComponent as EjsDialog } from '@syncfusion/ej2-vue-popups'
import UploadStatusBadge from '@/components/UploadStatusBadge.vue'
import { useFileUpload } from '@/composables/useFileUpload'
import { useUploadsStore, type TrackedUpload } from '@/stores/uploads'
import { deleteFile } from '@/services/files'
import { getFolderContents, type StoredFile } from '@/services/folders'
import { apiErrorMessage } from '@/utils/errors'

/** Loaded on first use: it brings the PDF viewer and document editor along. */
const FilePreviewDialog = defineAsyncComponent(() => import('@/components/FilePreviewDialog.vue'))

/* ---------- Destination folder ---------- */

/** One dropdown option: `value` is the folder path relative to the user's root folder. */
type FolderOption = { value: string; text: string }

/**
 * One dropdown in the chain: the subfolders of `parent` (null for the root folder). Choosing a
 * folder that has subfolders adds the next level below it.
 */
type FolderLevel = {
  parent: { path: string; name: string } | null
  options: FolderOption[]
  /** A subfolder's path, or {@link HERE_VALUE}. */
  selected: string
}

/**
 * The first option of every level: upload straight into the level's parent folder. A real path
 * never starts with "/", and an empty string would read as "nothing selected" to the dropdown.
 */
const HERE_VALUE = '/'

const ROOT_NAME = 'My files (root folder)'

const levels = ref<FolderLevel[]>([])
const loadingFolders = ref(false)
/** Kept apart from the upload error: the folders already chosen still work when a list fails. */
const foldersError = ref('')
/** Re-runs the folder request that failed, for the "Try again" button. */
const retryFolders = shallowRef<(() => void) | null>(null)
/**
 * Bumped on every folder request, so a slow response for a folder the user has since moved away
 * from does not add a level under the wrong dropdown.
 */
let folderRequest = 0

/** Where the upload goes: the deepest folder chosen; null for the root folder. */
const destination = computed<FolderLevel['parent']>(() => {
  const last = levels.value.at(-1)
  if (!last) return null
  if (last.selected === HERE_VALUE) return last.parent
  const option = last.options.find((o) => o.value === last.selected)
  return { path: last.selected, name: option?.text ?? last.selected }
})

/** A level for `parent`'s subfolders, starting on "upload straight into `parent`". */
function levelFor(parent: FolderLevel['parent'], folders: FolderOption[]): FolderLevel {
  const here = parent ? `Directly in "${parent.name}"` : ROOT_NAME
  return { parent, options: [{ value: HERE_VALUE, text: here }, ...folders], selected: HERE_VALUE }
}

/** The subfolders of a folder (the root folder when omitted); the API sends no files. */
async function fetchSubfolders(path?: string): Promise<FolderOption[]> {
  const { items } = await getFolderContents(path, { foldersOnly: true })
  return items
    .filter((item) => item.type === 'folder')
    .map((folder) => ({ value: folder.path, text: folder.name }))
}

/** Starts the chain over with the folders directly inside the user's root folder. */
async function loadRootFolders() {
  const request = ++folderRequest
  foldersError.value = ''
  retryFolders.value = null
  loadingFolders.value = true
  // The root folder is a valid destination even before (or without) its folders.
  levels.value = [levelFor(null, [])]
  try {
    const folders = await fetchSubfolders()
    if (request !== folderRequest) return
    levels.value = [levelFor(null, folders)]
  } catch (e) {
    if (request !== folderRequest) return
    foldersError.value = `Could not load your folders: ${apiErrorMessage(e)}`
    retryFolders.value = loadRootFolders
  } finally {
    if (request === folderRequest) loadingFolders.value = false
  }
}

/**
 * Drops the levels below the changed dropdown, then shows the chosen folder's subfolders in a new
 * dropdown when it has any.
 */
async function onFolderChange(index: number, value: string) {
  const level = levels.value[index]
  if (!level || level.selected === value) return
  level.selected = value
  levels.value = levels.value.slice(0, index + 1)

  const request = ++folderRequest
  foldersError.value = ''
  retryFolders.value = null
  loadingFolders.value = false
  if (value === HERE_VALUE) return

  const name = level.options.find((o) => o.value === value)?.text ?? value
  loadingFolders.value = true
  try {
    const subfolders = await fetchSubfolders(value)
    if (request !== folderRequest) return
    if (subfolders.length) levels.value.push(levelFor({ path: value, name }, subfolders))
  } catch (e) {
    if (request !== folderRequest) return
    foldersError.value = `Could not load the subfolders of "${name}": ${apiErrorMessage(e)}`
    retryFolders.value = () => {
      level.selected = HERE_VALUE
      onFolderChange(index, value)
    }
  } finally {
    if (request === folderRequest) loadingFolders.value = false
  }
}

onMounted(loadRootFolders)

/* ---------- Upload ---------- */

const uploader = useFileUpload()
const uploadsStore = useUploadsStore()

/** Files uploaded since sign-in (also from other pages), newest first, each with its live status. */
const uploads = computed(() => Object.values(uploadsStore.items).reverse())

function openUploader() {
  notice.value = ''
  uploader.open({ folder: destination.value?.path })
}

/* ---------- Processed file actions ---------- */

/** A processed upload, whose file the API recorded, so it can be opened or deleted. */
type ProcessedUpload = TrackedUpload & { file: StoredFile }

function isProcessed(upload: TrackedUpload): upload is ProcessedUpload {
  return upload.status === 'processed' && upload.file !== undefined
}

/** Shown after a delete, naming the file that is gone from the list. */
const notice = ref('')

/** The upload whose file the preview dialog shows; null while it is closed. */
const previewing = ref<ProcessedUpload | null>(null)

function viewFile(upload: ProcessedUpload) {
  notice.value = ''
  previewing.value = upload
}

const deleteDialog = ref<InstanceType<typeof EjsDialog> | null>(null)
/** The upload whose file the confirmation dialog is about. */
const deleting = ref<ProcessedUpload | null>(null)
const deleteError = ref('')
const deleteSaving = ref(false)

const deleteButtons = computed(() => [
  { click: () => deleteDialog.value?.hide(), buttonModel: { content: 'Cancel' } },
  {
    click: confirmDelete,
    buttonModel: {
      content: deleteSaving.value ? 'Deleting…' : 'Delete',
      isPrimary: true,
      disabled: deleteSaving.value,
    },
  },
])

function askDelete(upload: ProcessedUpload) {
  notice.value = ''
  deleting.value = upload
  deleteError.value = ''
  deleteDialog.value?.show()
}

async function confirmDelete() {
  const upload = deleting.value
  if (!upload || deleteSaving.value) return
  deleteSaving.value = true
  deleteError.value = ''
  try {
    await deleteFile(upload.file.id)
    uploadsStore.forget(upload.uploadId)
    notice.value = `"${upload.name}" was deleted.`
    deleteDialog.value?.hide()
  } catch (e) {
    deleteError.value = `Could not delete "${upload.name}": ${apiErrorMessage(e)}`
  } finally {
    deleteSaving.value = false
  }
}
</script>

<template>
  <main class="upload">
    <div class="toolbar">
      <h1>Upload</h1>
    </div>
    <form class="upload-form" @submit.prevent="openUploader">
      <div v-for="(level, index) in levels" :key="level.parent?.path ?? HERE_VALUE" class="folder-field">
        <label :id="`folder-label-${index}`" :for="`folder-${index}`">
          {{ level.parent ? `Subfolder of "${level.parent.name}"` : 'Upload to' }}
        </label>
        <ejs-dropdownlist :id="`folder-${index}`" :value="level.selected" :data-source="level.options"
          :fields="{ value: 'value', text: 'text' }" :allow-filtering="level.options.length > 10"
          filter-bar-placeholder="Search folders" :enabled="!uploader.uploading.value"
          :html-attributes="{ 'aria-labelledby': `folder-label-${index}` }"
          @change="(e: { value: string }) => onFolderChange(index, e.value)"></ejs-dropdownlist>
      </div>
      <button type="submit" class="e-btn e-primary" :disabled="uploader.uploading.value">
        {{ uploader.uploading.value ? 'Uploading…' : 'Upload files' }}
      </button>
    </form>
    <p v-if="foldersError" class="error" role="alert">
      {{ foldersError }}
      <button v-if="retryFolders" type="button" class="e-btn e-flat" :disabled="loadingFolders" @click="retryFolders()">
        Try again
      </button>
    </p>
    <p v-if="uploader.error.value" class="error" role="alert">{{ uploader.error.value }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <p v-if="loadingFolders" class="muted" role="status">Loading folders…</p>
    <ul v-if="uploads.length" class="uploads">
      <li v-for="u in uploads" :key="u.uploadId">
        <span class="upload-name">{{ u.name }}</span>
        <span class="muted"> in {{ u.folder ?? ROOT_NAME }}</span>
        <UploadStatusBadge :upload="u" />
        <span v-if="u.status === 'rejected' || u.status === 'failed'" class="error-detail">{{ u.reason }}</span>
        <span v-else-if="u.status === 'processing' && u.stalled" class="muted">
          Taking longer than usual: it will show in the folder once ready.
        </span>
        <span v-if="isProcessed(u)" class="upload-actions">
          <button type="button" class="e-btn e-small" @click="viewFile(u)">
            View File
          </button>
          <button type="button" class="e-btn e-small e-danger" @click="askDelete(u)">Delete File</button>
        </span>
      </li>
    </ul>
    <FilePreviewDialog
      :file="previewing?.file ?? null"
      :name="previewing?.name ?? ''"
      @close="previewing = null"
    />
    <ejs-dialog
      ref="deleteDialog"
      header="Delete file"
      width="320px"
      :visible="false"
      :is-modal="true"
      :show-close-icon="true"
      :close-on-escape="true"
      :buttons="deleteButtons"
    >
      <p>Delete "{{ deleting?.name }}"? It is removed for everyone it is shared with, and cannot be undone.</p>
      <p v-if="deleteError" class="error" role="alert">{{ deleteError }}</p>
    </ejs-dialog>
  </main>
</template>

<style scoped>
.upload {
  padding: 2rem 0;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1rem;
}

.upload-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.5rem 1rem;
  margin-bottom: 1rem;
}

.folder-field {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  /* Room for long folder names; shrinks to the page width on phones. */
  width: min(100%, 20rem);
}

/*
 * Same bordered look as the Recent Files dropdowns instead of Material 3's underline and animated
 * bar. !important because the theme's selectors outrank anything scoped here.
 * Depends on Syncfusion internals: re-check when upgrading @syncfusion packages.
 */
.upload :deep(.e-ddl.e-input-group) {
  border: 1px solid var(--color-border-hover) !important;
  border-radius: 4px !important;
  padding: 0 0.25rem 0 0.5rem !important;
}

.upload :deep(.e-ddl.e-input-group.e-input-focus) {
  border-color: #6b6b6b !important;
}

.upload :deep(.e-ddl.e-input-group::before),
.upload :deep(.e-ddl.e-input-group::after) {
  display: none !important;
}

.error {
  color: #c0392b;
  margin-bottom: 1rem;
}

.muted {
  color: #6b6b6b;
}

.uploads {
  margin-top: 1rem;
  padding-left: 0;
  list-style: none;
}

.uploads li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.5rem;
  padding: 0.4rem 0;
  border-bottom: 1px solid var(--color-border);
}

.upload-name {
  overflow-wrap: anywhere;
}

.upload-actions {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-left: auto;
}

.notice {
  color: var(--color-success);
  margin-bottom: 1rem;
}

.error-detail {
  color: var(--color-danger);
  font-size: 0.875rem;
}
</style>
