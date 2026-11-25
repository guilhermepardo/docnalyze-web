<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import GoogleSignInButton from '@/components/GoogleSignInButton.vue'
import { useAuthStore } from '@/stores/auth'
import { useResendVerification } from '@/composables/useResendVerification'
import { apiErrorMessage } from '@/utils/errors'

const auth = useAuthStore()
const router = useRouter()
const { resending, resendMessage, resendError, resend } = useResendVerification()

const firstName = ref('')
const lastName = ref('')
const email = ref('')
const password = ref('')
const error = ref('')
const loading = ref(false)
/** The address the verification link went to, once the account exists. */
const registeredEmail = ref('')

/** The button stays inactive until every field has something in it. */
const canSubmit = computed(
  () =>
    firstName.value.trim() !== '' &&
    lastName.value.trim() !== '' &&
    email.value.trim() !== '' &&
    password.value !== '',
)

/** Google accounts come verified, so there is no email step: go straight in. */
async function onGoogleSignIn() {
  await router.push({ name: 'upload' })
}

async function submit() {
  // Enter in a field submits the form even while the button is disabled.
  if (!canSubmit.value || loading.value) return
  error.value = ''
  loading.value = true
  try {
    // No token yet: the user signs in after opening the link in the verification email.
    await auth.signUp({
      firstName: firstName.value,
      lastName: lastName.value,
      email: email.value,
      password: password.value,
    })
    registeredEmail.value = email.value
  } catch (e) {
    error.value = apiErrorMessage(e)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="auth">
    <template v-if="registeredEmail">
      <h1>Check your email</h1>
      <p class="notice" role="status">
        We sent a verification link to <strong>{{ registeredEmail }}</strong
        >. Open it to activate your account, then sign in.
      </p>
      <p>
        Didn't get it?
        <button
          type="button"
          class="link-button"
          :disabled="resending"
          @click="resend(registeredEmail)"
        >
          {{ resending ? 'Sending…' : 'Send it again' }}
        </button>
      </p>
      <p v-if="resendMessage" role="status">{{ resendMessage }}</p>
      <p v-if="resendError" class="error" role="alert">{{ resendError }}</p>
      <p><RouterLink :to="{ name: 'sign-in' }">Go to sign in</RouterLink></p>
    </template>

    <template v-else>
      <h1>Sign up</h1>
      <form @submit.prevent="submit">
        <label>
          First name
          <input
            v-model="firstName"
            type="text"
            autocomplete="given-name"
            maxlength="255"
            required
          />
        </label>
        <label>
          Last name
          <input
            v-model="lastName"
            type="text"
            autocomplete="family-name"
            maxlength="255"
            required
          />
        </label>
        <label>
          Email
          <input v-model="email" type="email" autocomplete="email" required />
        </label>
        <label>
          Password
          <input
            v-model="password"
            type="password"
            autocomplete="new-password"
            minlength="8"
            required
          />
        </label>
        <button type="submit" class="btn" :disabled="loading || !canSubmit">
          {{ loading ? 'Creating account…' : 'Sign up' }}
        </button>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </form>
      <GoogleSignInButton text="signup_with" @signed-in="onGoogleSignIn" />
      <p>Already have an account? <RouterLink :to="{ name: 'sign-in' }">Sign in</RouterLink></p>
    </template>
  </main>
</template>

<style src="@/assets/auth-form.css" scoped></style>
