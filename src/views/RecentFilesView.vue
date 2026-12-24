<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/treegrid/index.css'
import '@syncfusion/ej2-material3-theme/styles/multi-select/index.css'
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  TreeGridComponent as EjsTreegrid,
  ColumnsDirective as EColumns,
  ColumnDirective as EColumn,
  ContextMenu,
} from '@syncfusion/ej2-vue-treegrid'
import {
  MultiSelectComponent as EjsMultiselect,
  CheckBoxSelection,
} from '@syncfusion/ej2-vue-dropdowns'
import { Internationalization } from '@syncfusion/ej2-base'
import { getRecentFiles, type RecentFile, type RecentFilesFilters } from '@/services/files'
import { apiErrorMessage } from '@/utils/errors'
import { getEcho } from '@/utils/echo'
import { useAuthStore } from '@/stores/auth'
import { extensionOf } from '@/utils/fileNames'
import { fullName } from '@/utils/userNames'
import FileIcon from '@/components/FileIcon.vue'

// Turns on the grid's context menu. The TreeGrid is used as a flat table: recent files have no hierarchy.
provide('treegrid', [ContextMenu])
// A checkbox beside each option in the "File formats" dropdown.
provide('multiselect', [CheckBoxSelection])

/* ---------- Rows ---------- */

/** Which icon a file shows and which page opens it; Excel files cannot be opened. */
type FileType = 'pdf' | 'word' | 'excel'

/** One grid row: a file the user recently acted on. */
type RecentRow = {
  id: string
  name: string
  fileType: FileType
  /** "You" for the user's own files, otherwise the owner's name. */
  owner: string
  /** When the user last opened, shared or unshared the file, or was given it. */
  lastActivityAt: Date
  /** What that was, e.g. "Opened", "You shared it with Bob Smith", "Shared with you by Jane Doe". */
  lastActivity: string
}

const FILE_TYPES: Record<string, FileType> = {
  pdf: 'pdf',
  doc: 'word',
  docx: 'word',
  xls: 'excel',
  xlsx: 'excel',
}

/**
 * Same rule as the Document Manager: PDFs carry a `format`, Word / Excel (`raw`) files keep the
 * extension in the public ID, and the name is the last resort. Unknown types count as PDF.
 */
function fileTypeOf(file: RecentFile): FileType {
  const extension =
    file.format ?? extensionOf(file.public_id) ?? extensionOf(file.original_filename)
  return FILE_TYPES[extension?.toLowerCase() ?? ''] ?? 'pdf'
}

/** Describes the latest action from the user's side: they only see their own actions and shares made with them. */
function describeActivity(file: RecentFile, isOwn: boolean): string {
  const activity = file.last_activity
  if (!activity || activity.type === 'opened') return 'Opened'
  if (activity.type === 'unshared') {
    return activity.shared_with
      ? `You removed ${fullName(activity.shared_with)}'s access`
      : 'You removed access'
  }
  if (isOwn) return activity.shared_with ? `You shared it with ${fullName(activity.shared_with)}` : 'You shared it'
  return `Shared with you by ${fullName(activity.user)}`
}

function toRow(file: RecentFile): RecentRow {
  // The API only sends `folder_id` for the user's own files.
  const isOwn = 'folder_id' in file
  return {
    id: file.id,
    name: file.original_filename,
    fileType: fileTypeOf(file),
    owner: isOwn ? 'You' : fullName(file.owner),
    lastActivityAt: new Date(file.last_activity?.at ?? file.last_accessed_at),
    lastActivity: describeActivity(file, isOwn),
  }
}

const rows = ref<RecentRow[]>([])
const loading = ref(true)
const error = ref('')

/** Same format as the Document Manager's dates. */
const dateFormat = { type: 'dateTime', format: 'dd/MM/yyyy HH:mm' }
const intl = new Internationalization()

/** For the Last activity column's template, which shows the date above what happened. */
function formatDateTime(date: Date): string {
  return intl.formatDate(date, { format: dateFormat.format })
}

/* ---------- View file ---------- */

const router = useRouter()

/** Opens a file in the page for its type; opening it again moves it to the top of this list. Excel files cannot be opened. */
function viewFile(row: RecentRow) {
  if (row.fileType === 'excel') {
    error.value = `"${row.name}" cannot be opened: Excel files are not supported.`
    return
  }
  router.push({
    name: row.fileType === 'word' ? 'view-document' : 'view-file',
    params: { fileId: row.id },
    query: { name: row.name },
  })
}

function onRecordDoubleClick(args: { rowData?: object }) {
  if (args.rowData) viewFile(args.rowData as RecentRow)
}

/* ---------- Context menu ---------- */

const contextMenuItems = [{ text: 'View File', id: 'view' }]

/** The row the context menu was opened on. */
let menuRow: RecentRow | undefined

function onContextMenuOpen(args: { rowInfo?: { rowData?: object }; cancel?: boolean }) {
  menuRow = args.rowInfo?.rowData as RecentRow | undefined
  // No menu for the empty area below the rows.
  if (!menuRow) args.cancel = true
}

function onContextMenuClick(args: { item: { id?: string } }) {
  if (menuRow && args.item.id === 'view') viewFile(menuRow)
}

/* ---------- Filters ---------- */

/** The formats stored files can have: uploads are PDF only now, but older Word and Excel files remain. The API matches them against each file's format. */
const FORMAT_OPTIONS = [
  { value: 'pdf', text: 'PDF (.pdf)' },
  { value: 'doc', text: 'Word (.doc)' },
  { value: 'docx', text: 'Word (.docx)' },
  { value: 'xls', text: 'Excel (.xls)' },
  { value: 'xlsx', text: 'Excel (.xlsx)' },
]

/** Formats to list; none selected means every format. */
const formats = ref<string[]>([])
const myFiles = ref(true)
const sharedWithMe = ref(true)

/** The API lists both kinds when `ownership` is left out, so only one box ticked narrows it. */
const ownership = computed<RecentFilesFilters['ownership']>(() => {
  if (myFiles.value && !sharedWithMe.value) return 'own'
  if (sharedWithMe.value && !myFiles.value) return 'shared'
  return undefined
})

/** Both boxes cleared: the API has no "neither" filter, so nothing is fetched and the list is empty. */
const noOwnershipChosen = computed(() => !myFiles.value && !sharedWithMe.value)

const isFiltered = computed(() => formats.value.length > 0 || !myFiles.value || !sharedWithMe.value)

/* ---------- Load ---------- */

/**
 * Bumped on every fetch, so a slow response for filters the user has since changed is dropped
 * instead of overwriting the newer one.
 */
let latestRequest = 0

/**
 * @param quiet Keep the current rows on screen (no "Loading…") while reloading, for updates the
 * user did not ask for, such as a file being shared with them.
 */
async function loadFiles({ quiet = false }: { quiet?: boolean } = {}) {
  const request = ++latestRequest
  if (!quiet) error.value = ''

  if (noOwnershipChosen.value) {
    rows.value = []
    loading.value = false
    return
  }

  if (!quiet) loading.value = true
  try {
    const files = await getRecentFiles({ formats: formats.value, ownership: ownership.value })
    if (request === latestRequest) {
      rows.value = files.map(toRow)
      error.value = ''
    }
  } catch (e) {
    if (request === latestRequest) {
      rows.value = []
      error.value = `Could not load your recent files: ${apiErrorMessage(e)}`
    }
  } finally {
    if (request === latestRequest) loading.value = false
  }
}

// Every filter change asks the API again. The dropdown reports its value when its popup closes,
// so ticking several formats in one go is one fetch.
watch([formats, myFiles, sharedWithMe], () => loadFiles(), { deep: true })

onMounted(() => loadFiles())

/* ---------- Live updates ---------- */

/**
 * Broadcast by the API on `private-users.{id}` when a file's owner shares it with this user or
 * removes their access. Its payload (`{ file_id, action }`) is not needed: the list is reloaded.
 */
const SHARE_EVENT = '.file.share'
const auth = useAuthStore()
/** The private channel listened on while this page is open; the uploads store keeps it subscribed. */
let shareChannel: string | null = null

/** Reloads the list in place, so a newly shared file appears and an unshared one disappears. */
function onShareChanged() {
  loadFiles({ quiet: true })
}

// Only while this page is open: other pages have no recent-files list to update.
onMounted(() => {
  const echo = getEcho()
  if (!echo || !auth.userId) return
  shareChannel = `users.${auth.userId}`
  echo.private(shareChannel).listen(SHARE_EVENT, onShareChanged)
})

onBeforeUnmount(() => {
  // Stops only this page's listener; leaving the channel would also cut off upload results.
  if (shareChannel) getEcho()?.private(shareChannel).stopListening(SHARE_EVENT, onShareChanged)
  shareChannel = null
})
</script>

<template>
  <main class="recent-files">
    <div class="toolbar">
      <h1>Recent Files</h1>
    </div>
    <form class="filters" aria-label="Filter recent files" @submit.prevent>
      <div class="filter-formats">
        <label id="formats-label" for="formats">File formats</label>
        <ejs-multiselect
          id="formats"
          v-model="formats"
          :data-source="FORMAT_OPTIONS"
          :fields="{ value: 'value', text: 'text' }"
          mode="CheckBox"
          placeholder="All formats"
          :show-select-all="true"
          select-all-text="Select all"
          unselect-all-text="Clear all"
          :show-drop-down-icon="true"
          :html-attributes="{ 'aria-labelledby': 'formats-label' }"
        ></ejs-multiselect>
      </div>
      <label class="filter-check">
        <input v-model="myFiles" type="checkbox" />
        My Files
      </label>
      <label class="filter-check">
        <input v-model="sharedWithMe" type="checkbox" />
        Shared with me
      </label>
    </form>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="loading" role="status">Loading…</p>
    <template v-if="!loading && !error && rows.length === 0">
      <p v-if="noOwnershipChosen" class="empty">
        Tick "My Files", "Shared with me", or both to see files.
      </p>
      <p v-else-if="isFiltered" class="empty">No recent files match these filters.</p>
      <p v-else class="empty">
        No recent files yet. Files you open or share, and files shared with you, show up here.
      </p>
    </template>
    <ejs-treegrid
      v-if="rows.length > 0"
      :data-source="rows"
      id-mapping="id"
      :context-menu-items="contextMenuItems"
      grid-lines="Horizontal"
      height="auto"
      @record-double-click="onRecordDoubleClick"
      @context-menu-open="onContextMenuOpen"
      @context-menu-click="onContextMenuClick"
    >
      <e-columns>
        <!-- Percent widths share the available space, so the grid never needs a sideways scroll. -->
        <e-column field="name" header-text="Name" width="50%" template="nameTemplate"></e-column>
        <e-column field="owner" header-text="Owner" width="20%" template="ownerTemplate"></e-column>
        <e-column
          field="lastActivityAt"
          header-text="Last activity"
          type="dateTime"
          width="30%"
          template="lastActivityTemplate"
        ></e-column>
      </e-columns>
      <!-- The name is a button, so files open from the keyboard too (Enter / Space), not only by double-click. -->
      <template #nameTemplate="{ data }">
        <button type="button" class="item-name" :title="data.name" @click="viewFile(data)">
          <FileIcon class="file-icon" :type="data.fileType" />
          <span class="item-name-text">{{ data.name }}</span>
        </button>
      </template>
      <!-- Same look as the Documents page's Last activity column: the date, then what happened. -->
      <template #lastActivityTemplate="{ data }">
        <span class="last-activity" :title="data.lastActivity">
          <span>{{ formatDateTime(data.lastActivityAt) }}</span>
          <span class="last-activity-detail">{{ data.lastActivity }}</span>
        </span>
      </template>
      <template #ownerTemplate="{ data }">
        <span class="owner" :class="{ shared: data.owner !== 'You' }" :title="data.owner">{{
          data.owner
        }}</span>
      </template>
    </ejs-treegrid>
  </main>
</template>

<style scoped>
.recent-files {
  padding: 2rem 0;
}

/*
 * Same grid look as the Document Manager: gray grid lines (Syncfusion draws every border with
 * --color-sf-outline-variant, an "r, g, b" triplet) and a red selected row instead of purple.
 * Depends on Syncfusion internals: re-check when upgrading @syncfusion packages.
 */
.recent-files :deep(.e-treegrid) {
  --color-sf-outline-variant: var(--color-grid-border-rgb);
}

/* !important because Syncfusion re-colours a selected row on hover with very long selectors. */
.recent-files :deep(.e-treegrid td.e-active) {
  background: var(--color-row-selected) !important;
  color: var(--color-row-selected-text) !important;
}

.recent-files :deep(.e-treegrid td.e-active .shared) {
  color: var(--color-row-selected-text);
  opacity: 0.85;
}

.recent-files :deep(.e-treegrid .e-grid),
.recent-files :deep(.e-treegrid .e-gridheader),
.recent-files :deep(.e-treegrid .e-headercontent),
.recent-files :deep(.e-treegrid .e-headercell),
.recent-files :deep(.e-treegrid .e-gridcontent) {
  border-color: rgba(var(--color-grid-border-rgb));
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1rem;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.5rem 1.5rem;
  margin-bottom: 1rem;
}

.filter-formats {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  /* Wide enough for a couple of chips; shrinks to the page width on phones. */
  width: min(100%, 20rem);
}

/*
 * A gray border all around the dropdown instead of Material 3's underline: the theme draws a
 * bottom border (black on hover and focus) and animates a red bar in through ::before / ::after.
 * !important because the theme's selectors (.e-input-group.e-control-wrapper.e-input-focus:not(...)
 * x4) outrank anything scoped here. Depends on Syncfusion internals: re-check when upgrading.
 */
.recent-files :deep(.e-multiselect.e-input-group) {
  border: 1px solid var(--color-border-hover) !important;
  border-radius: 4px !important;
  padding: 0 0.25rem 0 0.5rem !important;
}

/* Still a visible focus state, just a darker gray rather than black. */
.recent-files :deep(.e-multiselect.e-input-group.e-input-focus) {
  border-color: #6b6b6b !important;
}

.recent-files :deep(.e-multiselect.e-input-group::before),
.recent-files :deep(.e-multiselect.e-input-group::after) {
  display: none !important;
}

.filter-check {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  /* Lines the boxes up with the dropdown's text rather than its label. */
  min-height: 2.5rem;
  cursor: pointer;
}

.filter-check input {
  width: 1rem;
  height: 1rem;
  margin: 0;
  accent-color: var(--color-button-primary);
  cursor: pointer;
}

.error {
  color: #c0392b;
  margin-bottom: 1rem;
}

.empty {
  margin-top: 1rem;
}

/* Looks like plain cell text; the button is only there for click and keyboard access. */
.item-name {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 0;
  font: inherit;
  color: inherit;
  text-align: left;
  vertical-align: middle;
  background: none;
  border: none;
  cursor: pointer;
}

@media (hover: hover) {
  .item-name:hover .item-name-text {
    text-decoration: underline;
  }
}

.item-name:focus-visible {
  outline: 2px solid var(--color-button-primary);
  outline-offset: 2px;
}

.item-name-text,
.owner {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.owner {
  display: block;
}

/* The date, then what happened in the muted tone: same as the Documents page's Last activity column. */
.last-activity {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.last-activity-detail {
  margin-left: 0.5rem;
  color: #6b6b6b;
}

.recent-files :deep(.e-treegrid td.e-active .last-activity-detail) {
  color: var(--color-row-selected-text);
  opacity: 0.85;
}

/* Files shared by someone else: the owner's name in the muted tone. */
.owner.shared {
  color: #6b6b6b;
}

.file-icon {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}
</style>
