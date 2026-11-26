import http from '@/utils/http'
import type { StoredFile } from '@/services/folders'

export type UploadSignature = {
  upload_url: string
  cloud_name: string
  api_key: string
  timestamp: number
  folder: string
  /** Signed value the Upload Widget sends automatically ('uw'). */
  source: string
  /** Signed: public ID = original file name (no random suffix). */
  use_filename: boolean
  unique_filename: boolean
  signature: string
}

/**
 * Asks the API for signed params that allow one direct upload to Cloudinary (valid for 1 hour).
 * @param folder Optional sub-folder (folder) to upload into; omitted from the request when not provided.
 */
export async function getUploadSignature(folder?: string): Promise<UploadSignature> {
  const { data } = await http.post<UploadSignature>(
    '/files/upload-signature',
    folder ? { folder } : undefined,
  )
  return data
}

export type SignedFileUrl = {
  url: string
  /** ISO 8601; the link stops working after this. */
  expires_at: string
}

export type ShareUser = {
  id: string
  first_name: string
  last_name: string
  email: string
}

export type FileShare = {
  id: string
  file_id: string
  user: ShareUser
  created_at: string
}

/** A file another user shared with the current user (no permanent `secure_url`: use {@link getFileUrl}). */
export type SharedFile = {
  id: string
  asset_id: string
  public_id: string
  resource_type: string
  original_filename: string
  format: string | null
  bytes: number
  version: number
  created_at: string
  updated_at: string
  owner: ShareUser
  shared_at: string
}

/**
 * Moves a file into another folder.
 * @param folder Existing folder path relative to the user's root folder; null for the root folder.
 * Rejects with 404 when the file or the folder does not exist.
 */
export async function moveFile(fileId: string, folder: string | null): Promise<StoredFile> {
  const { data } = await http.patch<{ file: StoredFile }>(`/files/${fileId}`, { folder })
  return data.file
}

/** Short-lived signed link to view a file; works for the owner and for users the file is shared with. */
export async function getFileUrl(fileId: string): Promise<SignedFileUrl> {
  const { data } = await http.get<SignedFileUrl>(`/files/${fileId}/url`)
  return data
}

/** Users one of your files is shared with (owner only). */
export async function getFileShares(fileId: string): Promise<FileShare[]> {
  const { data } = await http.get<{ shares: FileShare[] }>(`/files/${fileId}/shares`)
  return data.shares
}

/**
 * Lets the user registered under `email` get the file's URL (owner only).
 * Rejects with 422 for an unknown email or your own, and 409 when already shared.
 */
export async function shareFile(fileId: string, email: string): Promise<FileShare> {
  const { data } = await http.post<{ share: FileShare }>(`/files/${fileId}/shares`, { email })
  return data.share
}

/** Revokes a user's access to one of your files (owner only). */
export async function revokeFileShare(fileId: string, userId: string): Promise<void> {
  await http.delete(`/files/${fileId}/shares/${userId}`)
}

/** Files other users shared with you, newest first. */
export async function getSharedFiles(): Promise<SharedFile[]> {
  const { data } = await http.get<{ files: SharedFile[] }>('/files/shared')
  return data.files
}

/**
 * A file the current user recently opened: one of their own, or one still shared with them.
 * No permanent `secure_url` (use {@link getFileUrl}).
 */
export type RecentFile = Omit<SharedFile, 'shared_at'> & {
  /**
   * Present (null for the root folder) only on the user's own files: another user's folder is not
   * exposed, so its absence also marks a file shared with you.
   */
  folder_id?: string | null
  /** ISO 8601; the last time the user opened the file. */
  last_accessed_at: string
}

/** Filters for {@link getRecentFiles}; every one is optional. */
export type RecentFilesFilters = {
  /** File formats to keep (e.g. `['pdf', 'docx']`); all formats when empty or omitted. */
  formats?: string[]
  /** Only your own files, or only files shared with you; both when omitted. */
  ownership?: 'own' | 'shared'
  /** By your last access to each file; newest first (`desc`) when omitted. */
  order?: 'asc' | 'desc'
  /** How many to list (1–50); the API lists 20 when omitted. */
  limit?: number
}

/**
 * Files the user recently opened, ordered by when they last opened them.
 * Rejects with 422 for an invalid filter.
 */
export async function getRecentFiles(filters: RecentFilesFilters = {}): Promise<RecentFile[]> {
  const { formats, ownership, order, limit } = filters
  const { data } = await http.get<{ files: RecentFile[] }>('/files/recent', {
    params: {
      // Sent as one comma-separated value (`format=pdf,docx`), which the API also accepts.
      format: formats?.length ? formats.join(',') : undefined,
      ownership,
      order,
      limit,
    },
  })
  return data.files
}
