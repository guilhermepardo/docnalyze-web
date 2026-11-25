/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string
  /** Syncfusion license key; empty or missing shows Syncfusion's license banner on its components. */
  readonly VITE_SYNCFUSION_LICENSE_KEY?: string
  /** Google OAuth web client ID; empty or missing hides the "Sign in with Google" button. */
  readonly VITE_GOOGLE_CLIENT_ID?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
