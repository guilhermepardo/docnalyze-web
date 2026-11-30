import './assets/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { registerLicense } from '@syncfusion/ej2-base'

import App from './App.vue'
import router from './router'
import { useAuthStore } from './stores/auth'
import { useUploadsStore } from './stores/uploads'
import { UNAUTHORIZED_EVENT } from './utils/http'

// Must run before any Syncfusion component renders.
const syncfusionLicenseKey = import.meta.env.VITE_SYNCFUSION_LICENSE_KEY
if (syncfusionLicenseKey) {
  registerLicense(syncfusionLicenseKey)
} else if (import.meta.env.DEV) {
  console.warn('VITE_SYNCFUSION_LICENSE_KEY is not set: Syncfusion components will show a license banner.')
}

const app = createApp(App)

app.use(createPinia())
app.use(router)

// Listens for upload results (sent by the API over WebSocket) whenever a user is signed in.
useUploadsStore().start()

// When the session expires mid-use, sign out locally and send the user to sign in again.
window.addEventListener(UNAUTHORIZED_EVENT, () => {
  useAuthStore().setToken(null)
  const current = router.currentRoute.value
  if (current.meta.requiresAuth) {
    router.push({ name: 'sign-in', query: { redirect: current.fullPath } })
  }
})

app.mount('#app')
