<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { apiErrorMessage } from '@/utils/errors'

const auth = useAuthStore()
const router = useRouter()

const name = ref('')
const email = ref('')
const password = ref('')
const error = ref('')
const loading = ref(false)

async function submit() {
  error.value = ''
  loading.value = true
  try {
    // The API signs the new user in, so go straight to the upload page.
    await auth.signUp(name.value, email.value, password.value)
    await router.push({ name: 'upload' })
  } catch (e) {
    error.value = apiErrorMessage(e)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="auth">
    <h1>Sign up</h1>
    <form @submit.prevent="submit">
      <label>
        Name
        <input v-model="name" type="text" autocomplete="name" required />
      </label>
      <label>
        Email
        <input v-model="email" type="email" autocomplete="email" required />
      </label>
      <label>
        Password
        <input v-model="password" type="password" autocomplete="new-password" minlength="8" required />
      </label>
      <button type="submit" :disabled="loading">{{ loading ? 'Creating account…' : 'Sign up' }}</button>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </form>
    <p>Already have an account? <RouterLink :to="{ name: 'sign-in' }">Sign in</RouterLink></p>
  </main>
</template>

<style src="@/assets/auth-form.css" scoped></style>
