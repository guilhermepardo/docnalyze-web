import http from '@/utils/http'
import type { StoredFile } from '@/services/folders'

export type UploadSignature = {
  /** Cloudinary upload endpoint; its resource type (`image` for PDFs, `raw` for Office files) is fixed. */
  upload_url: string
  /** ISO 8601; Cloudinary rejects the signature after this. */
  expires_at: string
  /**
   * Form fields to post with the file, unchanged: they are all signed (folder, new public ID,
   * allowed format, authenticated delivery, no overwrite).
   */
  fields: Record<string, string | number>
}

/**
 * Asks the API for signed params that allow uploading one file directly to Cloudinary (valid for 10 minutes).
 * The signature only covers a new public ID, so it cannot replace any other file.
 * @param filename Name of the file to upload; its extension must be pdf, doc, docx, xls or xlsx (422 otherwise).
 * @param folder Optional sub-folder (folder) to upload into; omitted from the request when not provided.
 */
export async function getUploadSignature(
  filename: string,
  folder?: string,
): Promise<UploadSignature> {
  const { data } = await http.post<UploadSignature>('/files/upload-signature', {
    filename,
    ...(folder ? { folder } : {}),
  })
  return data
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

/** A file another user shared with the current user; the viewers open it by its ID. */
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

/**
 * Deletes one of your files, from Cloudinary and the API, along with its shares (owner only).
 * Rejects with 404 when it does not exist or is not yours, 429 when Cloudinary is rate limited.
 */
export async function deleteFile(fileId: string): Promise<void> {
  await http.delete(`/files/${fileId}`)
}

/** Users one of your files is shared with (owner only). */
export async function getFileShares(fileId: string): Promise<FileShare[]> {
  const { data } = await http.get<{ shares: FileShare[] }>(`/files/${fileId}/shares`)
  return data.shares
}

/**
 * Lets the user registered under `email` open the file (owner only).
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
 * The latest thing the current user did with a recent file: opened it, shared it or removed
 * someone's access (their own file), or had it shared with them (`user` is then the owner).
 */
export type FileActivity = {
  type: 'opened' | 'shared' | 'unshared'
  /** ISO 8601. */
  at: string
  /** Who acted: the current user, or for a file shared with them, its owner. */
  user: ShareUser
  /** Who the file was shared with, or whose access was removed; null when it was opened. */
  shared_with: ShareUser | null
}

/**
 * A file the current user recently acted on (opened, shared, or had shared with them): one of
 * their own, or one still shared with them. The viewers open it by its ID.
 */
export type RecentFile = Omit<SharedFile, 'shared_at'> & {
  /**
   * Present (null for the root folder) only on the user's own files: another user's folder is not
   * exposed, so its absence also marks a file shared with you.
   */
  folder_id?: string | null
  /** ISO 8601; when {@link last_activity} happened. */
  last_accessed_at: string
  last_activity: FileActivity | null
}

/** Filters for {@link getRecentFiles}; every one is optional. */
export type RecentFilesFilters = {
  /** File formats to keep (e.g. `['pdf', 'docx']`); all formats when empty or omitted. */
  formats?: string[]
  /** Only your own files, or only files shared with you; both when omitted. */
  ownership?: 'own' | 'shared'
  /** By your latest action on each file; newest first (`desc`) when omitted. */
  order?: 'asc' | 'desc'
  /** How many to list (1–50); the API lists 20 when omitted. */
  limit?: number
}

/**
 * Files the user recently acted on (opened, shared, or had shared with them), ordered by when.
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
