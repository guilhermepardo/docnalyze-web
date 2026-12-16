import http from '@/utils/http'
import type { ShareUser } from '@/services/files'

/** The fewest characters the API searches with (422 below it). */
export const MIN_USER_SEARCH_LENGTH = 2

/**
 * The signed-in user's contacts: users they know (today, everyone they shared a file with or
 * received one from, kept after unsharing). Most recent interaction first.
 */
export async function getContacts(): Promise<ShareUser[]> {
  const { data } = await http.get<{ users: ShareUser[] }>('/users/contacts')
  return data.users
}

/**
 * Users to share a file with, 10 at most: the signed-in user's contacts whose name or email contains
 * `search`, plus anyone else whose email is exactly `search` (both case-insensitive). Contacts come
 * first. The signed-in user is never included.
 */
export async function searchUsers(search: string): Promise<ShareUser[]> {
  const { data } = await http.get<{ users: ShareUser[] }>('/users', { params: { search } })
  return data.users
}
