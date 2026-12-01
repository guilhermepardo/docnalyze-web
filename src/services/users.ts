import http from '@/utils/http'
import type { ShareUser } from '@/services/files'

/** The fewest characters the API searches with (422 below it). */
export const MIN_USER_SEARCH_LENGTH = 2

/**
 * Users the signed-in user currently shares at least one of their files with, most recently
 * shared with first.
 */
export async function getSharedWithUsers(): Promise<ShareUser[]> {
  const { data } = await http.get<{ users: ShareUser[] }>('/users/shared-with')
  return data.users
}

/**
 * Users to share a file with, 10 at most: people the signed-in user already shares files with whose
 * name or email contains `search`, plus anyone else whose email is exactly `search` (both
 * case-insensitive). People already shared with come first. The signed-in user is never included.
 */
export async function searchUsers(search: string): Promise<ShareUser[]> {
  const { data } = await http.get<{ users: ShareUser[] }>('/users', { params: { search } })
  return data.users
}
