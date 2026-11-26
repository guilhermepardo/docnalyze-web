<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/drop-down-list/index.css'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { DropDownListComponent as EjsDropdownlist } from '@syncfusion/ej2-vue-dropdowns'
import { useUploadWidget } from '@/composables/useUploadWidget'
import { getFolderContents } from '@/services/folders'
import { apiErrorMessage } from '@/utils/errors'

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

const uploads = ref<{ name: string; url: string; folder: string }[]>([])
const uploader = useUploadWidget()

function openUploader() {
  const folder = destination.value
  uploader.open({
    folder: folder?.path,
    onUploaded: (asset) =>
      uploads.value.push({
        name: asset.original_filename,
        url: asset.secure_url,
        folder: folder?.path ?? ROOT_NAME,
      }),
  })
}
</script>

<template>
  <main class="upload">
    <div class="toolbar">
      <h1>Upload</h1>
    </div>
    <form class="upload-form" @submit.prevent="openUploader">
      <div
        v-for="(level, index) in levels"
        :key="level.parent?.path ?? HERE_VALUE"
        class="folder-field"
      >
        <label :id="`folder-label-${index}`" :for="`folder-${index}`">
          {{ level.parent ? `Subfolder of "${level.parent.name}"` : 'Upload to' }}
        </label>
        <ejs-dropdownlist
          :id="`folder-${index}`"
          :value="level.selected"
          :data-source="level.options"
          :fields="{ value: 'value', text: 'text' }"
          :allow-filtering="level.options.length > 10"
          filter-bar-placeholder="Search folders"
          :enabled="!uploader.opening.value"
          :html-attributes="{ 'aria-labelledby': `folder-label-${index}` }"
          @change="(e: { value: string }) => onFolderChange(index, e.value)"
        ></ejs-dropdownlist>
      </div>
      <button type="submit" class="e-btn e-primary" :disabled="uploader.opening.value">
        {{ uploader.opening.value ? 'Opening the uploader…' : 'Upload files' }}
      </button>
    </form>
    <p v-if="foldersError" class="error" role="alert">
      {{ foldersError }}
      <button
        v-if="retryFolders"
        type="button"
        class="e-btn e-flat"
        :disabled="loadingFolders"
        @click="retryFolders()"
      >
        Try again
      </button>
    </p>
    <p v-if="uploader.error.value" class="error" role="alert">{{ uploader.error.value }}</p>
    <p v-if="loadingFolders" class="muted" role="status">Loading folders…</p>
    <ul v-if="uploads.length" class="uploads">
      <li v-for="u in uploads" :key="u.url">
        <a :href="u.url" target="_blank" rel="noopener">{{ u.name }}</a>
        <span class="muted"> in {{ u.folder }}</span>
      </li>
    </ul>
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
}
</style>
