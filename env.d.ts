/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string
  /** Syncfusion license key; empty or missing shows Syncfusion's license banner on its components. */
  readonly VITE_SYNCFUSION_LICENSE_KEY?: string
  /** Google OAuth web client ID; empty or missing hides the "Sign in with Google" button. */
  readonly VITE_GOOGLE_CLIENT_ID?: string
  /** The API's Reverb app key; empty or missing leaves uploads at "Processing" (no live status). */
  readonly VITE_REVERB_APP_KEY?: string
  /** Reverb's host; the page's host when empty. */
  readonly VITE_REVERB_HOST?: string
  readonly VITE_REVERB_PORT?: string
  /** `https` connects with TLS (wss). */
  readonly VITE_REVERB_SCHEME?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
