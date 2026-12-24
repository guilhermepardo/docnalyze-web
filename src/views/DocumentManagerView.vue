<script setup lang="ts">
import '@syncfusion/ej2-material3-theme/styles/treegrid/index.css'
import { computed, nextTick, onMounted, provide, ref, watch } from 'vue'
import {
  TreeGridComponent as EjsTreegrid,
  ColumnsDirective as EColumns,
  ColumnDirective as EColumn,
  ContextMenu,
  RowDD,
  type DataStateChangeEventArgs,
  type ITreeData,
  type RowDragEventArgs,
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
  type LastInteraction,
} from '@/services/folders'
import { Internationalization } from '@syncfusion/ej2-base'
import { useRouter } from 'vue-router'
import { moveFile } from '@/services/files'
import { apiErrorMessage } from '@/utils/errors'
import { fullName } from '@/utils/userNames'
import { useFileUpload, type UploadedAsset } from '@/composables/useFileUpload'
import UploadStatusBadge from '@/components/UploadStatusBadge.vue'
import ShareFilePanel from '@/components/ShareFilePanel.vue'
import { useUploadsStore, type TrackedUpload } from '@/stores/uploads'

// Turns on the TreeGrid's context menu and row drag and drop.
provide('treegrid', [ContextMenu, RowDD])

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
  /** When the item was last opened or moved (for folders: also anything inside them); null if never. */
  lastActivityAt: Date | null
  /** What that last interaction was, e.g. "Opened by Jane" or "Jane opened contract.pdf". */
  lastActivity: string
  /** Read by the TreeGrid (`expand-state-mapping`) when the data is rebound. */
  expanded?: boolean
  /** Files only. */
  fileType?: FileType
  /** Files uploaded from this page: the upload's ID in the uploads store, whose status the row shows. */
  uploadId?: string
  /** A copy of that upload's status, refreshed by {@link syncUploadStatuses} (the grid only sees new rows when rebound). */
  upload?: TrackedUpload
}

type FolderRow = DocumentRow & { kind: 'folder'; path: string }

/** Which icon a file row shows. */
type FileType = 'pdf' | 'word' | 'excel'

const FILE_TYPES: Record<string, FileType> = { pdf: 'pdf', doc: 'word', docx: 'word', xls: 'excel', xlsx: 'excel' }

function extensionOf(name: string | undefined): string | undefined {
  return name?.match(/\.([a-z0-9]+)$/i)?.[1]
}

/**
 * Cloudinary stores PDFs as images, with a `format` and no extension in the public ID, and Word /
 * Excel files as `raw`, with no `format` and the extension kept in the public ID. The file name
 * is the last resort. Unknown types get the PDF icon, the only type uploads allow.
 */
/** File icons: a page in the type's colour with its label. */
const FILE_ICONS: Record<FileType, { color: string; fold: string; label: string; fontSize: number }> = {
  pdf: { color: '#d93025', fold: '#f6aea9', label: 'PDF', fontSize: 6.5 },
  word: { color: '#185abd', fold: '#a3bdf0', label: 'W', fontSize: 9 },
  excel: { color: '#107c41', fold: '#9fd5b5', label: 'X', fontSize: 9 },
}

function fileTypeOf(format: string | null | undefined, publicId: string, name: string): FileType {
  const extension = format ?? extensionOf(publicId) ?? extensionOf(name)
  return FILE_TYPES[extension?.toLowerCase() ?? ''] ?? 'pdf'
}

/** Custom binding (`{ result, count }`) is what makes the TreeGrid ask for a folder's children on expand. */
const dataSource = ref<{ result: DocumentRow[]; count: number }>({ result: [], count: 0 })
const loading = ref(true)
const error = ref('')

const dateFormat = { type: 'dateTime', format: 'dd/MM/yyyy HH:mm' }
const intl = new Internationalization()

/** Same format as the Created column, for the Last activity column's template. */
function formatDateTime(date: Date): string {
  return intl.formatDate(date, { format: dateFormat.format })
}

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

/**
 * "Opened by Jane" / "Moved by Jane" when the interaction is about the row itself; "Jane opened
 * contract.pdf" / "Jane moved invoices in" when it is about something inside a folder row.
 */
function describeActivity(aboutRow: boolean, type: LastInteraction['type'], userName: string, itemName: string): string {
  const opened = type === 'file_accessed'
  if (aboutRow) return `${opened ? 'Opened' : 'Moved'} by ${userName}`
  return opened ? `${userName} opened ${itemName}` : `${userName} moved ${itemName} in`
}

type LastActivity = Pick<DocumentRow, 'lastActivityAt' | 'lastActivity'>

function lastActivityOf(rowId: string, interaction: LastInteraction | null): LastActivity {
  if (!interaction) return { lastActivityAt: null, lastActivity: '' }
  const { type, at, user, item } = interaction
  return {
    lastActivityAt: new Date(at),
    lastActivity: describeActivity(item.id === rowId, type, fullName(user), item.name),
  }
}

function toRows(contents: FolderContents, parentId: string | null): DocumentRow[] {
  return contents.items.map((item) => ({
    id: item.id,
    parentId,
    kind: item.type,
    name: item.name,
    createdAt: new Date(item.created_at),
    isParent: item.type === 'folder',
    path: item.type === 'folder' ? item.path : undefined,
    fileType: item.type === 'file' ? fileTypeOf(item.format, item.public_id, item.name) : undefined,
    ...lastActivityOf(item.id, item.last_interaction),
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
    lastActivityAt: null,
    lastActivity: '',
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

/** A row followed by its loaded descendants. */
function blockOf(row: DocumentRow): DocumentRow[] {
  const descendants = descendantIds(row.id)
  return rows.filter((candidate) => candidate === row || descendants.has(candidate.id))
}

/** Folders come first, then files, each sorted by name — the same order the API returns. */
function sortsBefore(a: DocumentRow, b: DocumentRow): boolean {
  if (a.kind !== b.kind) return a.kind === 'folder'
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) < 0
}

/** Insert a row (followed by its loaded descendants) among its siblings. */
function insertBlock(block: DocumentRow[]) {
  const [first] = block as [DocumentRow]
  const nextSibling = rows.find((row) => row.parentId === first.parentId && sortsBefore(first, row))
  let index: number
  if (nextSibling) {
    index = rows.indexOf(nextSibling)
  } else if (first.parentId === null) {
    index = rows.length
  } else {
    // After the parent's last loaded descendant.
    index = rows.findIndex((row) => row.id === first.parentId) + 1 + descendantIds(first.parentId).size
  }
  rows.splice(index, 0, ...block)
}

/** Give a folder row, and its loaded subfolders, the name and path the API returned. */
function applyFolderPath(row: FolderRow, folder: Folder) {
  const oldPath = row.path
  for (const descendant of blockOf(row)) {
    if (descendant !== row && descendant.path) {
      descendant.path = folder.path + descendant.path.slice(oldPath.length)
    }
  }
  row.name = folder.name
  row.path = folder.path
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

/* ---------- Drag and drop ---------- */

const grid = ref<InstanceType<typeof EjsTreegrid> | null>(null)
const moving = ref(false)

/** The parts of the grid's internal row dragger used by {@link enableDragFromWholeRow}. */
type RowDragger = { currentStateTarget?: Element; helper: (event: unknown) => unknown }
let wholeRowDragger: RowDragger | undefined

/**
 * The grid only starts a row drag from its drag icon cell (hidden in the styles), so a press anywhere
 * on a row is redirected to that row's cell just before the drag begins. This relies on grid
 * internals: re-check it when upgrading Syncfusion.
 */
function enableDragFromWholeRow() {
  const rowDragModule = grid.value?.ej2Instances.grid.rowDragAndDropModule as unknown as
    | { draggable?: RowDragger }
    | undefined
  const dragger = rowDragModule?.draggable
  if (!dragger || dragger === wholeRowDragger) return

  wholeRowDragger = dragger
  const startDrag = dragger.helper
  dragger.helper = (event) => {
    const dragCell = dragger.currentStateTarget?.closest('tr')?.querySelector('.e-rowdragdrop')
    if (dragCell) dragger.currentStateTarget = dragCell
    return startDrag(event)
  }
}

function onRowDrop(args: RowDragEventArgs) {
  // Must be set before any await: the rows are rebuilt from the API's result, never reordered by the grid.
  args.cancel = true
  if (moving.value || args.dropPosition === 'Invalid' || !args.target) return

  const dragged = rows.find((row) => row.id === (args.data as DocumentRow[])[0]?.id)
  const target = grid.value?.ej2Instances.getRowInfo(args.target).rowData as DocumentRow | undefined
  if (!dragged || !target) return

  // On a folder: into it. Between rows or on a file: next to that row, which is how items reach the root folder.
  const destination =
    args.dropPosition === 'middleSegment' && target.kind === 'folder'
      ? findFolder(target.id)
      : findFolder(target.parentId ?? undefined)
  moveRow(dragged, destination ?? null)
}

async function moveRow(row: DocumentRow, destination: FolderRow | null) {
  if (row.parentId === (destination?.id ?? null)) return

  if (row.id.startsWith('upload:')) {
    error.value = notReadyMessage(row)
    return
  }
  // Collapsed subfolders are not known to the grid's own check.
  if (row.kind === 'folder' && destination && (destination.id === row.id || destination.path.startsWith(`${row.path}/`))) {
    error.value = 'A folder cannot be moved into one of its own subfolders.'
    return
  }

  moving.value = true
  error.value = ''
  try {
    if (row.kind === 'folder') {
      const movedFolder = row as FolderRow
      const newPath = destination ? `${destination.path}/${row.name}` : row.name
      applyFolderPath(movedFolder, await renameFolder(movedFolder.path, newPath))
    } else {
      await moveFile(row.id, destination?.path ?? null)
    }
    if (destination) noteMove(row, destination)
    await showMovedRow(row, destination)
  } catch (e) {
    error.value = `Could not move "${row.name}": ${apiErrorMessage(e)}`
  } finally {
    moving.value = false
  }
}

/**
 * Mirror the activity the API records for a move into a folder, so the Last activity column is
 * current without refetching: the moved row, the destination and every folder above it.
 */
function noteMove(row: DocumentRow, destination: FolderRow) {
  const now = new Date()
  const type = row.kind === 'file' ? 'file_moved' : 'folder_moved'
  Object.assign(row, { lastActivityAt: now, lastActivity: describeActivity(true, type, 'you', row.name) })

  let folder: FolderRow | undefined = destination
  while (folder) {
    Object.assign(folder, { lastActivityAt: now, lastActivity: describeActivity(false, type, 'You', row.name) })
    folder = findFolder(folder.parentId ?? undefined)
  }
}

/** Show a moved row, with its loaded descendants, inside `destination` (null for the root folder). */
async function showMovedRow(row: DocumentRow, destination: FolderRow | null) {
  const block = blockOf(row)

  if (destination && !loadedIds.has(destination.id)) {
    // Never opened: load its contents (which include the moved row) so it does not show that row alone.
    removeRows(new Set(block.map((moved) => moved.id)))
    try {
      setChildren(destination.id, toRows(await getFolderContents(destination.path), destination.id))
      expandedIds.add(destination.id)
    } catch (e) {
      error.value = `Moved, but could not open "${destination.name}": ${apiErrorMessage(e)}`
    }
  } else {
    rows = rows.filter((candidate) => !block.includes(candidate))
    row.parentId = destination?.id ?? null
    insertBlock(block)
    if (destination) expandedIds.add(destination.id)
  }
  bindRows()
}

/* ---------- Context menu ---------- */

type DialogAction = 'create' | 'rename' | 'delete'
type MenuAction = DialogAction | 'upload' | 'view' | 'share'

/** Each item shows only on rows with its `target` class (see `onRowDataBound`). */
const contextMenuItems = [
  { text: 'View File', target: '.file-row', id: 'view' },
  // Every file listed here is in the signed-in user's own folders, so they own it and can share it.
  { text: 'Share File', target: '.file-row', id: 'share' },
  { text: 'Upload File', target: '.folder-row', id: 'upload' },
  { text: 'Create Folder', target: '.folder-row', id: 'create' },
  { text: 'Rename Folder', target: '.folder-row', id: 'rename' },
  { text: 'Delete Folder', target: '.folder-row', id: 'delete' },
]

function onRowDataBound(args: { row?: Element; data?: object }) {
  args.row?.classList.add((args.data as DocumentRow).kind === 'file' ? 'file-row' : 'folder-row')
}

/** The row the context menu was opened on. */
let menuRow: DocumentRow | undefined

function onContextMenuOpen(args: { rowInfo?: { rowData?: object }; cancel?: boolean }) {
  const id = (args.rowInfo?.rowData as DocumentRow | undefined)?.id
  menuRow = rows.find((row) => row.id === id)
  // No menu for the empty area below the rows.
  if (!menuRow) args.cancel = true
}

function onContextMenuClick(args: { item: { id?: string } }) {
  if (!menuRow) return
  const action = args.item.id as MenuAction
  if (action === 'view') {
    viewFile(menuRow)
    return
  }
  if (action === 'share') {
    shareFile(menuRow)
    return
  }
  const folder = findFolder(menuRow.id)
  if (!folder) return
  if (action === 'upload') uploadInto(folder)
  else openDialog(action, folder)
}

/* ---------- View file ---------- */

const router = useRouter()

/** Opens a file in the page for its type: PDF viewer or Document Editor. Excel files cannot be opened. */
function viewFile(row: DocumentRow) {
  if (row.id.startsWith('upload:')) {
    error.value = notReadyMessage(row)
    return
  }
  if (row.fileType === 'excel') {
    error.value = `"${row.name}" cannot be opened: Excel files are not supported.`
    return
  }
  const name = row.fileType === 'word' ? 'view-document' : 'view-file'
  router.push({ name, params: { fileId: row.id }, query: { name: row.name } })
}

/* ---------- Share file ---------- */

/** The file shown in the share side panel; null when the panel is closed. */
const sharing = ref<{ id: string; name: string; fileType: FileType } | null>(null)

/** Opens the share side panel for a file. Files still uploading are not recorded yet, so they cannot be shared. */
function shareFile(row: DocumentRow) {
  if (row.id.startsWith('upload:')) {
    error.value = notReadyMessage(row)
    return
  }
  error.value = ''
  sharing.value = { id: row.id, name: row.name, fileType: row.fileType ?? 'pdf' }
}

/* ---------- Upload ---------- */

const uploader = useFileUpload()

/** Picks files and uploads them into a folder; null uploads to the user's root folder. */
function uploadInto(folder: FolderRow | null) {
  error.value = ''
  uploader.open({
    folder: folder?.path,
    onClose: (uploaded) => {
      if (uploaded.length) showUploadedFiles(folder?.id ?? null, uploaded)
    },
  })
}

/** Why a file row that is not recorded yet cannot be opened or moved. */
function notReadyMessage(row: DocumentRow): string {
  const upload = row.upload
  if (upload?.status === 'rejected' || upload?.status === 'failed') {
    return `"${row.name}" was not uploaded${upload.reason ? `: ${upload.reason}` : '.'}`
  }
  return `"${row.name}" is still being processed. Try again in a moment.`
}

/**
 * Reload the folder so the new files show, then expand it. Files are recorded by the API when
 * Cloudinary's upload webhook arrives, which can lag behind the upload: those not listed yet are
 * shown from the upload result until the folder is next loaded.
 */
async function showUploadedFiles(folderId: string | null, uploaded: UploadedAsset[]) {
  const folder = folderId === null ? null : findFolder(folderId)
  if (folder === undefined) return

  let children: DocumentRow[]
  try {
    const contents = await getFolderContents(folder?.path)
    const listedFileIds = new Map<string, string>()
    for (const item of contents.items) if (item.type === 'file') listedFileIds.set(item.asset_id, item.id)
    const uploadIdsByFileId = new Map(
      uploaded.flatMap((asset) => {
        const fileId = listedFileIds.get(asset.asset_id)
        return fileId ? [[fileId, asset.upload_id] as const] : []
      }),
    )
    children = [
      ...toRows(contents, folderId).map((row) => ({ ...row, uploadId: uploadIdsByFileId.get(row.id) })),
      ...uploaded
        .filter((asset) => !listedFileIds.has(asset.asset_id))
        .map((asset) => ({
          id: `upload:${asset.upload_id}`,
          uploadId: asset.upload_id,
          parentId: folderId,
          kind: 'file' as const,
          name: asset.original_filename,
          createdAt: new Date(asset.created_at),
          fileType: fileTypeOf(asset.format, asset.public_id, asset.original_filename),
          isParent: false,
          lastActivityAt: null,
          lastActivity: '',
        })),
    ]
  } catch (e) {
    error.value = `Uploaded, but could not refresh ${folder ? `"${folder.name}"` : 'the list'}: ${apiErrorMessage(e)}`
    return
  }

  if (folder) {
    setChildren(folder.id, children)
    expandedIds.add(folder.id)
  } else {
    // Only the root's files are replaced, so opened folders stay as they are. Root files come last.
    rows = [
      ...rows.filter((row) => row.parentId !== null || row.kind !== 'file'),
      ...children.filter((row) => row.kind === 'file'),
    ]
  }
  if (!syncUploadStatuses()) bindRows()
}

/* ---------- Upload status ---------- */

const uploadsStore = useUploadsStore()

/**
 * Copies each uploaded file's status onto its row, and gives a file the API has just recorded its real
 * ID, so it can be opened and moved. Rebinds the grid when anything changed; returns whether it did.
 */
function syncUploadStatuses(): boolean {
  let changed = false
  for (const row of rows) {
    const upload = row.uploadId ? uploadsStore.items[row.uploadId] : undefined
    if (!upload) continue
    if (row.upload?.status !== upload.status || row.upload.stalled !== upload.stalled) {
      row.upload = { ...upload }
      changed = true
    }
    if (upload.file && row.id.startsWith('upload:')) {
      row.id = upload.file.id
      changed = true
    }
  }
  if (changed) bindRows()
  return changed
}

watch(() => uploadsStore.items, syncUploadStatuses, { deep: true })

/* ---------- Create / rename / delete dialog ---------- */

const dialog = ref<InstanceType<typeof EjsDialog> | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const dialogAction = ref<DialogAction>('create')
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

function openDialog(action: DialogAction, folder: FolderRow | null) {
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
    insertBlock([folderRow(folder, parent?.id ?? null)])
  }
  if (parent) expandedIds.add(parent.id)
  bindRows()
}

function showRenamedFolder(row: FolderRow, folder: Folder) {
  applyFolderPath(row, folder)

  // Re-sort it among its siblings under the new name.
  const block = blockOf(row)
  rows = rows.filter((candidate) => !block.includes(candidate))
  insertBlock(block)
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
      <div class="toolbar-actions">
        <button type="button" class="btn" :disabled="loading" @click="openDialog('create', null)">
          <!-- Folder with a plus: makes a new folder. -->
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <path d="M12 10v6M9 13h6" />
          </svg>
          Create Folder
        </button>
        <button
          type="button"
          class="btn"
          :disabled="loading || uploader.uploading.value"
          @click="uploadInto(null)"
        >
          <!-- Arrow into a tray: same upload icon as the sidebar. -->
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
          </svg>
          Upload File
        </button>
      </div>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="uploader.error.value" class="error" role="alert">{{ uploader.error.value }}</p>
    <p v-if="uploader.uploading.value">Uploading…</p>
    <p v-if="loading">Loading…</p>
    <p v-if="moving">Moving…</p>
    <ejs-treegrid
      v-if="!loading"
      ref="grid"
      :data-source="dataSource"
      id-mapping="id"
      parent-id-mapping="parentId"
      has-child-mapping="isParent"
      expand-state-mapping="expanded"
      :tree-column-index="0"
      :context-menu-items="contextMenuItems"
      :allow-row-drag-and-drop="true"
      grid-lines="Horizontal"
      height="auto"
      @data-state-change="onDataStateChange"
      @expanded="onExpanded"
      @collapsed="onCollapsed"
      @context-menu-open="onContextMenuOpen"
      @context-menu-click="onContextMenuClick"
      @row-data-bound="onRowDataBound"
      @row-drop="onRowDrop"
      @data-bound="enableDragFromWholeRow"
    >
      <e-columns>
        <!-- Percent widths share the available space, so the grid never needs a sideways scroll. -->
        <e-column field="name" header-text="Name" width="40%" template="nameTemplate"></e-column>
        <e-column field="createdAt" header-text="Created" type="dateTime" :format="dateFormat" width="20%"></e-column>
        <e-column field="lastActivityAt" header-text="Last activity" type="dateTime" width="40%" template="lastActivityTemplate"></e-column>
      </e-columns>
      <template #lastActivityTemplate="{ data }">
        <span v-if="data.lastActivityAt" class="last-activity" :title="data.lastActivity">
          <span>{{ formatDateTime(data.lastActivityAt) }}</span>
          <span class="last-activity-detail">{{ data.lastActivity }}</span>
        </span>
        <span v-else class="last-activity-detail">—</span>
      </template>
      <!-- Folders get their icon from the expander (see styles); files get a PDF, Word or Excel icon here. -->
      <template #nameTemplate="{ data }">
        <span class="item-name">
          <svg v-if="data.kind === 'file'" class="file-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path :fill="FILE_ICONS[data.fileType as FileType].color" d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
            <path :fill="FILE_ICONS[data.fileType as FileType].fold" d="M14 2v6h6z" />
            <text
              x="12"
              y="18.5"
              text-anchor="middle"
              :font-size="FILE_ICONS[data.fileType as FileType].fontSize"
              font-weight="700"
              fill="#fff"
              font-family="Arial, sans-serif"
            >{{ FILE_ICONS[data.fileType as FileType].label }}</text>
          </svg>
          <span>{{ data.name }}</span>
          <UploadStatusBadge v-if="data.upload" :upload="data.upload" />
        </span>
      </template>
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

    <ShareFilePanel :file="sharing" @close="sharing = null" />
  </main>
</template>

<style scoped>
.document-manager {
  padding: 2rem 0;
}

/*
 * Gray grid lines. Syncfusion draws every TreeGrid border with --color-sf-outline-variant
 * (an "r, g, b" triplet), so overriding it on the grid recolours them all at once.
 * Depends on Syncfusion internals: re-check when upgrading @syncfusion packages.
 */
.document-manager :deep(.e-treegrid) {
  --color-sf-outline-variant: var(--color-grid-border-rgb);
}

/*
 * Selected row: a light red with dark red text, instead of Syncfusion's purple.
 * !important because Syncfusion re-colours a selected row on hover with very long selectors.
 */
.document-manager :deep(.e-treegrid td.e-active) {
  background: var(--color-row-selected) !important;
  color: var(--color-row-selected-text) !important;
}

/* The muted grey activity detail takes the selected text colour, slightly faded, to stay readable. */
.document-manager :deep(.e-treegrid td.e-active .last-activity-detail) {
  color: var(--color-row-selected-text);
  opacity: 0.85;
}

/*
 * A few outer borders (grid frame, header edges) use other colours, so they are set directly to
 * match the row lines. Drop indicators while dragging keep their own colour: their selectors outrank these.
 */
.document-manager :deep(.e-treegrid .e-grid),
.document-manager :deep(.e-treegrid .e-gridheader),
.document-manager :deep(.e-treegrid .e-headercontent),
.document-manager :deep(.e-treegrid .e-headercell),
.document-manager :deep(.e-treegrid .e-gridcontent) {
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

.toolbar-actions {
  display: flex;
  gap: 0.5rem;
}

.error {
  color: #c0392b;
  margin-bottom: 1rem;
}

.empty {
  margin-top: 1rem;
}

/* The extra class is needed to outrank the TreeGrid's `.e-treecolumn-container span { display: inline-block }`. */
.document-manager .item-name {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  vertical-align: middle;
}

/*
 * The TreeGrid puts 20px of empty space before a row with no expander, then this icon. Folder icons
 * start 1px into that space, so the file icon is pulled back 19px to sit in the same column;
 * the 5px gap above lines the file name up with the folder names too.
 */
.file-icon {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  margin-left: -19px;
}

/*
 * Folder icons in place of the expand / collapse arrows: the TreeGrid draws one arrow glyph and
 * rotates it when expanded, so the rotation is undone and the glyph swapped for a folder shape.
 */
.document-manager :deep(.e-treegrid .e-treegridexpand),
.document-manager :deep(.e-treegrid .e-treegridcollapse) {
  transform: none;
  width: 20px;
  height: 18px;
}

.document-manager :deep(.e-treegrid .e-treegridexpand::before),
.document-manager :deep(.e-treegrid .e-treegridcollapse::before) {
  content: '';
  display: inline-block;
  width: 18px;
  height: 18px;
  background-color: #e8a317;
  -webkit-mask: var(--folder-icon) center / contain no-repeat;
  mask: var(--folder-icon) center / contain no-repeat;
}

/* Collapsed: closed folder. */
.document-manager :deep(.e-treegrid .e-treegridcollapse::before) {
  --folder-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z'/%3E%3C/svg%3E");
}

/* Expanded: open folder. */
.document-manager :deep(.e-treegrid .e-treegridexpand::before) {
  --folder-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M2 6a2 2 0 0 1 2-2h6l2 2h8a2 2 0 0 1 2 2v1H6.5a2 2 0 0 0-1.9 1.4L2 18.5V6z'/%3E%3Cpath d='M5.6 11.4A2 2 0 0 1 7.5 10H22.6a1 1 0 0 1 .95 1.3l-2.6 7.3A2 2 0 0 1 19.1 20H3.4a1 1 0 0 1-.95-1.3l3.15-7.3z'/%3E%3C/svg%3E");
}

/* Rows are dragged from anywhere, so the drag column is collapsed (1px: browsers ignore a 0 width here). */
.document-manager :deep(.e-treegrid .e-gridheader colgroup col:first-child),
.document-manager :deep(.e-treegrid .e-gridcontent colgroup col:first-child) {
  width: 1px !important;
}

.document-manager :deep(.e-treegrid .e-rowdragheader),
.document-manager :deep(.e-treegrid .e-rowdragdrop) {
  width: 1px !important;
  padding: 0 !important;
  border: 0 !important;
}

.document-manager :deep(.e-icon-rowdragicon) {
  display: none;
}

.document-manager :deep(.e-treegrid .e-rowcell) {
  cursor: move;
  user-select: none;
}

/* One line: the date, then what happened in a muted tone, cut with an ellipsis (full text in the tooltip). */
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

.folder-form {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.folder-form .error {
  margin: 0.4rem 0 0;
}
</style>
