<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import GoogleSignInButton from '@/components/GoogleSignInButton.vue'
import { useAuthStore } from '@/stores/auth'
import { useResendVerification } from '@/composables/useResendVerification'
import { apiErrorCode, apiErrorMessage } from '@/utils/errors'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()
const { resending, resendMessage, resendError, resend } = useResendVerification()

const email = ref('')
const password = ref('')
const error = ref('')
const loading = ref(false)
/** Sign-in was refused because the address has not been verified yet. */
const needsVerification = ref(false)

/** The button stays inactive until both fields have something in them. */
const canSubmit = computed(() => email.value.trim() !== '' && password.value !== '')

/** The API's verification link redirects here with ?verification=success|expired|invalid. */
const verificationNotice = computed((): { text: string; isError: boolean } | null => {
  switch (route.query.verification) {
    case 'success':
      return { text: 'Your email is verified. You can sign in now.', isError: false }
    case 'expired':
      return {
        text: 'That verification link has expired. Sign in to get a new one.',
        isError: true,
      }
    case 'invalid':
      return {
        text: 'That verification link is not valid. Sign in to get a new one.',
        isError: true,
      }
    default:
      return null
  }
})

/** Back to the page that asked for a sign-in, else the upload page. Only same-app paths are followed. */
async function goToNextPage() {
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : ''
  await router.push(
    redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : { name: 'upload' },
  )
}

async function submit() {
  // Enter in a field submits the form even while the button is disabled.
  if (!canSubmit.value || loading.value) return
  error.value = ''
  needsVerification.value = false
  loading.value = true
  try {
    await auth.signIn(email.value, password.value)
    await goToNextPage()
  } catch (e) {
    needsVerification.value = apiErrorCode(e) === 'email_not_verified'
    error.value = needsVerification.value
      ? 'Verify your email before signing in. Check your inbox for the link we sent.'
      : apiErrorMessage(e)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="auth">
    <h1>Sign in</h1>
    <p
      v-if="verificationNotice"
      class="notice"
      :class="{ error: verificationNotice.isError }"
      :role="verificationNotice.isError ? 'alert' : 'status'"
    >
      {{ verificationNotice.text }}
    </p>
    <form @submit.prevent="submit">
      <label>
        Email
        <input v-model="email" type="email" autocomplete="email" required />
      </label>
      <label>
        Password
        <input v-model="password" type="password" autocomplete="current-password" required />
      </label>
      <button type="submit" class="btn" :disabled="loading || !canSubmit">
        {{ loading ? 'Signing in…' : 'Sign in' }}
      </button>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="needsVerification">
        <button type="button" class="link-button" :disabled="resending" @click="resend(email)">
          {{ resending ? 'Sending…' : 'Send a new verification link' }}
        </button>
      </p>
      <p v-if="resendMessage" role="status">{{ resendMessage }}</p>
      <p v-if="resendError" class="error" role="alert">{{ resendError }}</p>
    </form>
    <GoogleSignInButton text="signin_with" @signed-in="goToNextPage" />
    <p>No account? <RouterLink :to="{ name: 'sign-up' }">Sign up</RouterLink></p>
  </main>
</template>

<style src="@/assets/auth-form.css" scoped></style>
