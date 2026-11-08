import http from '@/utils/http'

export type Folder = {
  id: string
  parent_id: string | null
  name: string
  /** Relative to the user's root folder, e.g. "invoices/2026". */
  path: string
  created_at: string
  updated_at: string
}

export type StoredFile = {
  id: string
  user_id: string
  /** Null when the file is in the user's root folder. */
  folder_id: string | null
  asset_id: string
  public_id: string
  resource_type: string
  original_filename: string
  /** Null for `raw` uploads. */
  format: string | null
  bytes: number
  version: number
  secure_url: string
  created_at: string
  updated_at: string
}

export type FolderItem = (Folder & { type: 'folder' }) | (StoredFile & { type: 'file'; name: string })

export type FolderContents = {
  /** Null for the user's root folder. */
  folder: Folder | null
  /** Direct subfolders, then files, each sorted by name. Files' `name` is their original file name. */
  items: FolderItem[]
}

/**
 * Creates a folder (and any missing parent folders).
 * @param path Relative to the user's root folder; a plain name creates it in the root folder.
 * Rejects with 409 when it already exists and 422 for an invalid name.
 */
export async function createFolder(path: string): Promise<Folder> {
  const { data } = await http.post<{ folder: Folder }>('/folders', { path })
  return data.folder
}

/** `/folders/<path>` with each path segment URL-encoded (slashes kept); `/folders` for the root folder. */
function folderUrl(path?: string): string {
  const segments = (path ?? '').split('/').filter(Boolean).map(encodeURIComponent)
  return segments.length ? `/folders/${segments.join('/')}` : '/folders'
}

/**
 * Renames or moves a folder with everything inside it; returns the folder with its new name and path.
 * Rejects with 409 when `newPath` already exists.
 */
export async function renameFolder(path: string, newPath: string): Promise<Folder> {
  const { data } = await http.patch<{ folder: Folder }>(folderUrl(path), { new_path: newPath })
  return data.folder
}

/** Deletes an empty folder. Rejects with 409 when it still has subfolders or files. */
export async function deleteFolder(path: string): Promise<void> {
  await http.delete(folderUrl(path))
}

/**
 * Fetches the direct subfolders and files of a folder.
 * @param path Folder path relative to the user's root (e.g. "invoices/2026"); omit for the root folder.
 */
export async function getFolderContents(path?: string): Promise<FolderContents> {
  const { data } = await http.get<FolderContents>(folderUrl(path))
  return data
}
