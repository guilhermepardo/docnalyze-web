import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as authApi from '@/services/auth'
import { tokenStorage } from '@/utils/http'

export const useAuthStore = defineStore('auth', () => {
  const token = ref(tokenStorage.get())
  const isAuthenticated = computed(() => token.value !== null)

  function setToken(value: string | null) {
    token.value = value
    if (value) tokenStorage.set(value)
    else tokenStorage.clear()
  }

  async function signIn(email: string, password: string) {
    setToken((await authApi.login(email, password)).access_token)
  }

  async function signUp(name: string, email: string, password: string) {
    setToken((await authApi.register(name, email, password)).access_token)
  }

  async function signOut() {
    try {
      await authApi.logout()
    } catch {
      /* the token is dropped locally either way */
    }
    setToken(null)
  }

  return { token, isAuthenticated, setToken, signIn, signUp, signOut }
})
