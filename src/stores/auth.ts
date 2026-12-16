import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as authApi from '@/services/auth'
import { tokenStorage } from '@/utils/http'

/** The user ID in a JWT (its `sub` claim), or null when it cannot be read. */
function userIdFromToken(token: string): string | null {
  try {
    const payload = token.split('.')[1] ?? ''
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
    const sub = (JSON.parse(json) as { sub?: unknown }).sub
    return typeof sub === 'string' ? sub : null
  } catch {
    return null
  }
}

export const useAuthStore = defineStore('auth', () => {
  const token = ref(tokenStorage.get())
  const isAuthenticated = computed(() => token.value !== null)
  /** The signed-in user's ID, read from the token (e.g. for their private channel `users.{id}`). */
  const userId = computed(() => (token.value ? userIdFromToken(token.value) : null))

  function setToken(value: string | null) {
    token.value = value
    if (value) tokenStorage.set(value)
    else tokenStorage.clear()
  }

  async function signIn(email: string, password: string) {
    setToken((await authApi.login(email, password)).access_token)
  }

  /** Signs in, or signs up on first use, with a Google ID token. */
  async function signInWithGoogle(idToken: string) {
    setToken((await authApi.loginWithGoogle(idToken)).access_token)
  }

  /** Creates the account; the user signs in after verifying their email. */
  async function signUp(account: authApi.NewAccount) {
    await authApi.register(account)
  }

  async function signOut() {
    try {
      await authApi.logout()
    } catch {
      /* the token is dropped locally either way */
    }
    setToken(null)
  }

  return { token, isAuthenticated, userId, setToken, signIn, signInWithGoogle, signUp, signOut }
})
