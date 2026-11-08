/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string
  /** Syncfusion license key; empty or missing shows Syncfusion's license banner on its components. */
  readonly VITE_SYNCFUSION_LICENSE_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
