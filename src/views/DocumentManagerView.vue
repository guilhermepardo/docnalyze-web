<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/treegrid/index.css'
import { computed, nextTick, onMounted, provide, ref } from 'vue'
import {
  TreeGridComponent as EjsTreegrid,
  ColumnsDirective as EColumns,
  ColumnDirective as EColumn,
  ContextMenu,
  type DataStateChangeEventArgs,
  type ITreeData,
  type RowExpandedEventArgs,
} from '@syncfusion/ej2-vue-treegrid'
import { DialogComponent as EjsDialog } from '@syncfusion/ej2-vue-popups'
import {
  createFolder,
  deleteFolder,
  getFolderContents,
  renameFolder,
  type Folder,
  type FolderContents,
} from '@/services/folders'
import { apiErrorMessage } from '@/utils/errors'

// Turns on the TreeGrid's context menu.
provide('treegrid', [ContextMenu])

/** One TreeGrid row: a folder or a file, linked to its parent folder row by `parentId`. */
type DocumentRow = {
  id: string
  /** Null for items in the user's root folder. */
  parentId: string | null
  kind: 'folder' | 'file'
  name: string
  createdAt: Date
  /** Folders can be expanded; their contents are fetched on first expand. */
  isParent: boolean
  /** Folder path relative to the user's root folder (folders only). */
  path?: string
  /** Read by the TreeGrid (`expand-state-mapping`) when the data is rebound. */
  expanded?: boolean
}

type FolderRow = DocumentRow & { kind: 'folder'; path: string }

/** Custom binding (`{ result, count }`) is what makes the TreeGrid ask for a folder's children on expand. */
const dataSource = ref<{ result: DocumentRow[]; count: number }>({ result: [], count: 0 })
const loading = ref(true)
const error = ref('')

const dateFormat = { type: 'dateTime', format: 'dd/MM/yyyy HH:mm' }

/* ---------- Rows ---------- */

/**
 * Every row loaded so far, in display order: each folder is followed directly by its loaded
 * descendants. The TreeGrid mutates the array it is given, so the grid is rebuilt from this list.
 */
let rows: DocumentRow[] = []
/** Folders currently expanded, restored when the grid is rebound. */
const expandedIds = new Set<string>()
/** Folders whose contents have been fetched. */
const loadedIds = new Set<string>()

function toRows(contents: FolderContents, parentId: string | null): DocumentRow[] {
  return contents.items.map((item) => ({
    id: item.id,
    parentId,
    kind: item.type,
    name: item.name,
    createdAt: new Date(item.created_at),
    isParent: item.type === 'folder',
    path: item.type === 'folder' ? item.path : undefined,
  }))
}

function folderRow(folder: Folder, parentId: string | null): FolderRow {
  return {
    id: folder.id,
    parentId,
    kind: 'folder',
    name: folder.name,
    createdAt: new Date(folder.created_at),
    isParent: true,
    path: folder.path,
  }
}

function findFolder(id: string | undefined): FolderRow | undefined {
  const row = rows.find((candidate) => candidate.id === id)
  return row?.kind === 'folder' ? (row as FolderRow) : undefined
}

/** Ids of a folder's loaded descendants (not the folder itself). */
function descendantIds(folderId: string): Set<string> {
  const ids = new Set<string>()
  let added = true
  while (added) {
    added = false
    for (const row of rows) {
      if (row.parentId !== null && (row.parentId === folderId || ids.has(row.parentId)) && !ids.has(row.id)) {
        ids.add(row.id)
        added = true
      }
    }
  }
  return ids
}

function removeRows(ids: Set<string>) {
  ids.forEach((id) => {
    expandedIds.delete(id)
    loadedIds.delete(id)
  })
  rows = rows.filter((row) => !ids.has(row.id))
}

/** Replace a folder's loaded contents with freshly fetched children, placed right after it. */
function setChildren(folderId: string, children: DocumentRow[]) {
  removeRows(descendantIds(folderId))
  rows.splice(rows.findIndex((row) => row.id === folderId) + 1, 0, ...children)
  loadedIds.add(folderId)
}

/**
 * Insert a folder (followed by its loaded descendants) among its siblings: folders come first,
 * sorted by name, then files — the same order the API returns.
 */
function insertFolderBlock(block: DocumentRow[]) {
  const [folder] = block as [DocumentRow]
  const nextSibling = rows.find(
    (row) =>
      row.parentId === folder.parentId &&
      (row.kind === 'file' || row.name.localeCompare(folder.name, undefined, { sensitivity: 'base' }) > 0),
  )
  let index: number
  if (nextSibling) {
    index = rows.indexOf(nextSibling)
  } else if (folder.parentId === null) {
    index = rows.length
  } else {
    // After the parent's last loaded descendant.
    index = rows.findIndex((row) => row.id === folder.parentId) + 1 + descendantIds(folder.parentId).size
  }
  rows.splice(index, 0, ...block)
}

function bindRows() {
  const result = rows.map((row) => ({ ...row, expanded: expandedIds.has(row.id) }))
  dataSource.value = { result, count: result.length }
}

/* ---------- TreeGrid events ---------- */

/** Fires when a folder row is expanded: fetch its contents and hand them to the TreeGrid. */
async function onDataStateChange(state: DataStateChangeEventArgs) {
  // With a `query` set, the expand details move to `state.action`.
  const expand = ((state.action as DataStateChangeEventArgs | undefined) ?? state) as DataStateChangeEventArgs
  if (expand.requestType !== 'expand' || !expand.childDataBind) return

  const folder = expand.data as DocumentRow
  let children: DocumentRow[] = []
  try {
    error.value = ''
    children = toRows(await getFolderContents(folder.path), folder.id)
  } catch (e) {
    error.value = `Could not open "${folder.name}": ${apiErrorMessage(e)}`
  }
  setChildren(folder.id, children)
  // The TreeGrid adds its own tree fields (level, parentItem, …) to each row, so it gets copies.
  expand.childData = children.map((row) => ({ ...row })) as ITreeData[]
  expand.childDataBind()
}

function onExpanded(args: RowExpandedEventArgs) {
  expandedIds.add((args.data as DocumentRow).id)
}

function onCollapsed(args: RowExpandedEventArgs) {
  expandedIds.delete((args.data as DocumentRow).id)
}

/* ---------- Context menu (folder rows only) ---------- */

type MenuAction = 'create' | 'rename' | 'delete'

const contextMenuItems = [
  { text: 'Create Folder', target: '.e-content', id: 'create' },
  { text: 'Rename Folder', target: '.e-content', id: 'rename' },
  { text: 'Delete Folder', target: '.e-content', id: 'delete' },
]

/** The folder row the context menu was opened on. */
let menuFolder: FolderRow | undefined

function onContextMenuOpen(args: { rowInfo?: { rowData?: object }; cancel?: boolean }) {
  menuFolder = findFolder((args.rowInfo?.rowData as DocumentRow | undefined)?.id)
  // No menu for files or the empty area below the rows.
  if (!menuFolder) args.cancel = true
}

function onContextMenuClick(args: { item: { id?: string } }) {
  if (menuFolder) openDialog(args.item.id as MenuAction, menuFolder)
}

/* ---------- Create / rename / delete dialog ---------- */

const dialog = ref<InstanceType<typeof EjsDialog> | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const dialogAction = ref<MenuAction>('create')
/** Create: the parent folder (null for the root folder). Rename / delete: the folder itself. */
const dialogFolder = ref<FolderRow | null>(null)
const folderName = ref('')
const dialogError = ref('')
const saving = ref(false)

const dialogHeader = computed(() => {
  const folder = dialogFolder.value
  if (dialogAction.value === 'rename') return 'Rename folder'
  if (dialogAction.value === 'delete') return 'Delete folder'
  return folder ? `Create folder in "${folder.name}"` : 'Create folder'
})

const dialogButtons = computed(() => [
  { click: () => dialog.value?.hide(), buttonModel: { content: 'Cancel' } },
  {
    click: submitDialog,
    buttonModel: { content: dialogAction.value === 'delete' ? 'Delete' : 'OK', isPrimary: true },
  },
])

function openDialog(action: MenuAction, folder: FolderRow | null) {
  dialogAction.value = action
  dialogFolder.value = folder
  folderName.value = action === 'rename' && folder ? folder.name : ''
  dialogError.value = ''
  dialog.value?.show()
}

function onDialogOpen() {
  nextTick(() => nameInput.value?.select())
}

function validName(): string | null {
  const name = folderName.value.trim()
  if (!name) {
    dialogError.value = 'Enter a folder name.'
    return null
  }
  if (name.includes('/')) {
    dialogError.value = 'A folder name cannot contain "/".'
    return null
  }
  return name
}

function parentPathOf(path: string): string | null {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null
}

/** Show a folder created inside `parent` (null for the root folder) and expand the parent. */
async function showCreatedFolder(folder: Folder, parent: FolderRow | null) {
  if (parent && !loadedIds.has(parent.id)) {
    // Never opened: load its contents (which include the new folder) instead of showing it alone.
    try {
      setChildren(parent.id, toRows(await getFolderContents(parent.path), parent.id))
    } catch {
      setChildren(parent.id, [folderRow(folder, parent.id)])
    }
  } else {
    insertFolderBlock([folderRow(folder, parent?.id ?? null)])
  }
  if (parent) expandedIds.add(parent.id)
  bindRows()
}

function showRenamedFolder(row: FolderRow, folder: Folder) {
  const oldPath = row.path
  const descendants = descendantIds(row.id)
  const block = rows.filter((candidate) => candidate.id === row.id || descendants.has(candidate.id))

  row.name = folder.name
  row.path = folder.path
  for (const descendant of block) {
    if (descendant !== row && descendant.path) {
      descendant.path = folder.path + descendant.path.slice(oldPath.length)
    }
  }

  // Re-sort it among its siblings under the new name.
  rows = rows.filter((candidate) => !block.includes(candidate))
  insertFolderBlock(block)
  bindRows()
}

function showDeletedFolder(row: FolderRow) {
  removeRows(new Set([row.id, ...descendantIds(row.id)]))
  bindRows()
}

async function submitDialog() {
  if (saving.value) return
  const action = dialogAction.value
  const folder = dialogFolder.value
  const name = action === 'delete' ? '' : validName()
  if (name === null) return

  saving.value = true
  dialogError.value = ''
  try {
    if (action === 'create') {
      await showCreatedFolder(await createFolder(folder ? `${folder.path}/${name}` : name), folder)
    } else if (action === 'rename' && folder) {
      if (name !== folder.name) {
        const parentPath = parentPathOf(folder.path)
        showRenamedFolder(folder, await renameFolder(folder.path, parentPath ? `${parentPath}/${name}` : name))
      }
    } else if (action === 'delete' && folder) {
      await deleteFolder(folder.path)
      showDeletedFolder(folder)
    }
    dialog.value?.hide()
  } catch (e) {
    dialogError.value = apiErrorMessage(e)
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  try {
    rows = toRows(await getFolderContents(), null)
    bindRows()
  } catch (e) {
    error.value = apiErrorMessage(e)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <main class="document-manager">
    <div class="toolbar">
      <h1>Document Manager</h1>
      <button type="button" class="e-btn e-primary" :disabled="loading" @click="openDialog('create', null)">
        Create Folder
      </button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="loading">Loading…</p>
    <ejs-treegrid
      v-else
      :data-source="dataSource"
      id-mapping="id"
      parent-id-mapping="parentId"
      has-child-mapping="isParent"
      expand-state-mapping="expanded"
      :tree-column-index="0"
      :context-menu-items="contextMenuItems"
      height="100%"
      @data-state-change="onDataStateChange"
      @expanded="onExpanded"
      @collapsed="onCollapsed"
      @context-menu-open="onContextMenuOpen"
      @context-menu-click="onContextMenuClick"
    >
      <e-columns>
        <e-column field="name" header-text="Name" width="300"></e-column>
        <e-column field="createdAt" header-text="Created" type="dateTime" :format="dateFormat" width="160"></e-column>
      </e-columns>
    </ejs-treegrid>
    <p v-if="!loading && !error && dataSource.count === 0" class="empty">No folders or files yet.</p>

    <ejs-dialog
      ref="dialog"
      :header="dialogHeader"
      width="320px"
      :visible="false"
      :is-modal="true"
      :show-close-icon="true"
      :close-on-escape="true"
      :buttons="dialogButtons"
      @open="onDialogOpen"
    >
      <form class="folder-form" @submit.prevent="submitDialog">
        <p v-if="dialogAction === 'delete'">
          Delete "{{ dialogFolder?.name }}"? Only empty folders can be deleted.
        </p>
        <template v-else>
          <label for="folder-name">Folder name</label>
          <input
            id="folder-name"
            ref="nameInput"
            v-model="folderName"
            class="e-input"
            type="text"
            maxlength="255"
            autocomplete="off"
            :disabled="saving"
          />
        </template>
        <p v-if="dialogError" class="error" role="alert">{{ dialogError }}</p>
      </form>
    </ejs-dialog>
  </main>
</template>

<style scoped>
.document-manager {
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

.error {
  color: #c0392b;
  margin-bottom: 1rem;
}

.empty {
  margin-top: 1rem;
}

.folder-form {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.folder-form .error {
  margin: 0.4rem 0 0;
}
</style>
