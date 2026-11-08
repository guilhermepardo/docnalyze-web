import './assets/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
import { useAuthStore } from './stores/auth'
import { UNAUTHORIZED_EVENT } from './utils/http'

const app = createApp(App)

app.use(createPinia())
app.use(router)

// When the session expires mid-use, sign out locally and send the user to sign in again.
window.addEventListener(UNAUTHORIZED_EVENT, () => {
  useAuthStore().setToken(null)
  const current = router.currentRoute.value
  if (current.meta.requiresAuth) {
    router.push({ name: 'sign-in', query: { redirect: current.fullPath } })
  }
})

app.mount('#app')
