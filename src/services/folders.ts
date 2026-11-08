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

export type FolderContents = {
  /** Null for the user's root folder. */
  folder: Folder | null
  folders: Folder[]
  files: StoredFile[]
}

/**
 * Fetches the direct subfolders and files of a folder.
 * @param path Folder path relative to the user's root (e.g. "invoices/2026"); omit for the root folder.
 */
export async function getFolderContents(path?: string): Promise<FolderContents> {
  const segments = (path ?? '').split('/').filter(Boolean).map(encodeURIComponent)
  const url = segments.length ? `/folders/${segments.join('/')}` : '/folders'
  const { data } = await http.get<FolderContents>(url)
  return data
}
