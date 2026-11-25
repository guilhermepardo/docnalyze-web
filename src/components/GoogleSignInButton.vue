<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { usePostSignInRedirect } from '@/composables/usePostSignInRedirect'
import { apiErrorMessage } from '@/utils/errors'
import { loadGoogleIdentity, type GoogleButtonOptions } from '@/utils/googleIdentity'

const props = withDefaults(defineProps<{ text?: GoogleButtonOptions['text'] }>(), {
  text: 'continue_with',
})

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
const auth = useAuthStore()
const goToNextPage = usePostSignInRedirect()

const container = ref<HTMLElement>()
const error = ref('')
const loading = ref(false)

async function handleCredential(credential: string) {
  error.value = ''
  loading.value = true
  try {
    await auth.signInWithGoogle(credential)
    // Navigate here rather than emitting: storing the token has already unmounted this component
    // (App.vue swaps to the signed-in layout), and Vue drops events emitted after unmount.
    await goToNextPage()
  } catch (e) {
    error.value = apiErrorMessage(e)
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  if (!clientId) return

  try {
    const googleId = await loadGoogleIdentity()
    // The view may have been left while the script loaded.
    if (!container.value) return

    googleId.initialize({
      client_id: clientId,
      callback: ({ credential }) => handleCredential(credential),
      ux_mode: 'popup',
    })
    googleId.renderButton(container.value, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      shape: 'rectangular',
      logo_alignment: 'center',
      text: props.text,
      width: 352,
    })
  } catch (e) {
    error.value = apiErrorMessage(e)
  }
})
</script>

<template>
  <div v-if="clientId" class="google-sign-in">
    <div class="divider" aria-hidden="true"><span>or</span></div>
    <div ref="container" class="button" :class="{ busy: loading }" :aria-busy="loading"></div>
    <p v-if="loading" role="status">Signing in with Google…</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.google-sign-in {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  margin: 1.5rem 0;
}

.divider {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  opacity: 0.7;
}

.divider::before,
.divider::after {
  content: '';
  flex: 1;
  border-top: 1px solid currentColor;
  opacity: 0.4;
}

/* Google renders a fixed-height iframe; reserve its space so the page does not jump when it loads. */
.button {
  min-height: 44px;
}

.button.busy {
  pointer-events: none;
  opacity: 0.6;
}

.error {
  color: #c0392b;
}
</style>
