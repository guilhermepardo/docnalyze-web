import { ref } from 'vue'
import { resendVerificationEmail } from '@/services/auth'
import { apiErrorMessage } from '@/utils/errors'

/** State for a "resend the verification email" button. The API allows 3 resends a minute. */
export function useResendVerification() {
  const resending = ref(false)
  const resendMessage = ref('')
  const resendError = ref('')

  async function resend(email: string) {
    resending.value = true
    resendMessage.value = ''
    resendError.value = ''
    try {
      await resendVerificationEmail(email)
      resendMessage.value = `We sent a new verification link to ${email}.`
    } catch (e) {
      resendError.value = apiErrorMessage(e)
    } finally {
      resending.value = false
    }
  }

  return { resending, resendMessage, resendError, resend }
}
