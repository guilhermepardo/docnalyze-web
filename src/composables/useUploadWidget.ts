import { onBeforeUnmount, ref } from 'vue'
import { isAxiosError } from 'axios'
import { getUploadSignature } from '@/services/files'

/** The fields of a Cloudinary upload result this app uses. */
export type UploadedAsset = {
  asset_id: string
  public_id: string
  secure_url: string
  original_filename: string
  /** Missing for `raw` uploads (Word and Excel files). */
  format?: string
  created_at: string
}

type WidgetResult = { event: string; info: UploadedAsset }
type Widget = { open: () => void; close: (options?: { quiet?: boolean }) => void; destroy: () => Promise<void> }

declare global {
  interface Window {
    cloudinary?: {
      createUploadWidget: (
        options: Record<string, unknown>,
        callback: (error: unknown, result: WidgetResult) => void,
      ) => Widget
    }
  }
}

const SCRIPT_URL = 'https://upload-widget.cloudinary.com/latest/global/all.js'

/** File extensions the widget accepts: PDF, Word and spreadsheet documents. */
const ALLOWED_FORMATS = ['pdf', 'doc', 'docx', 'xls', 'xlsx']
let scriptPromise: Promise<void> | null = null

function loadScript(): Promise<void> {
  if (window.cloudinary) return Promise.resolve()
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.onload = () => resolve()
    script.onerror = () => {
      scriptPromise = null
      script.remove()
      reject(new Error('Failed to load the Cloudinary Upload Widget.'))
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

function describeError(e: unknown): string {
  if (isAxiosError<{ message?: string }>(e)) {
    if (e.response?.status === 401) return 'You need to be signed in to upload files.'
    if (e.response?.status === 404) return 'This folder no longer exists.'
    if (e.response?.status === 429) return 'Too many upload attempts, try again in a minute.'
    return e.response?.data?.message ?? e.message
  }
  if (e instanceof Error) return e.message
  if (typeof e === 'object' && e && 'statusText' in e) return String(e.statusText)
  return String(e)
}

export type OpenUploadWidgetOptions = {
  /** Folder to upload into, relative to the user's root folder; omit for the root folder. */
  folder?: string
  /** Called once per file Cloudinary accepted. */
  onUploaded?: (asset: UploadedAsset) => void
  /** Called when the widget closes, by itself after a successful upload or by the user, with the files uploaded (may be empty). */
  onClose?: (uploaded: UploadedAsset[]) => void
}

/**
 * Opens the Cloudinary Upload Widget (it shows as its own modal) with a fresh upload signature from the
 * API: signatures are bound to a server timestamp and a folder, so one is fetched on every open.
 */
export function useUploadWidget() {
  const opening = ref(false)
  const error = ref('')
  let widget: Widget | null = null

  async function open({ folder, onUploaded, onClose }: OpenUploadWidgetOptions = {}) {
    if (opening.value) return
    error.value = ''
    opening.value = true
    try {
      const [signature] = await Promise.all([getUploadSignature(folder), loadScript()])
      const uploaded: UploadedAsset[] = []

      await widget?.destroy()
      widget = window.cloudinary!.createUploadWidget(
        {
          cloudName: signature.cloud_name,
          apiKey: signature.api_key,
          uploadSignature: signature.signature,
          uploadSignatureTimestamp: signature.timestamp,
          // Must match the signed folder exactly, or Cloudinary rejects the upload.
          folder: signature.folder,
          // Keep the original file name as the public ID. Also signed, so values come from the API.
          useFilename: signature.use_filename,
          uniqueFilename: signature.unique_filename,
          // Checked in the browser before uploading; not part of the signature.
          clientAllowedFormats: ALLOWED_FORMATS,
        },
        (err, result) => {
          if (err) {
            error.value = describeError(err)
            return
          }
          if (result.event === 'success') {
            uploaded.push(result.info)
            onUploaded?.(result.info)
          } else if (result.event === 'queues-end' && uploaded.length) {
            // Every selected file is done and at least one succeeded. Failures show through `error`.
            widget?.close({ quiet: true })
            onClose?.(uploaded.splice(0))
          } else if (result.event === 'close') {
            onClose?.(uploaded.splice(0))
          }
        },
      )
      widget.open()
    } catch (e) {
      error.value = describeError(e)
    } finally {
      opening.value = false
    }
  }

  onBeforeUnmount(() => {
    widget?.destroy()
    widget = null
  })

  return { open, opening, error }
}
