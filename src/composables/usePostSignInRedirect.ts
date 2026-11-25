import { useRoute, useRouter } from 'vue-router'

/**
 * Navigation after a successful sign-in: back to the page that asked for it (?redirect=),
 * else the upload page. Only same-app paths are followed.
 *
 * Call the returned function from code that may outlive its component: setting the token swaps
 * App.vue to the signed-in layout, which unmounts the guest views before the sign-in call returns.
 */
export function usePostSignInRedirect() {
  const router = useRouter()
  const route = useRoute()

  return async function goToNextPage() {
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : ''
    await router.push(
      redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : { name: 'upload' },
    )
  }
}
