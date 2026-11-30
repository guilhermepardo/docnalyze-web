import { onBeforeUnmount, ref } from 'vue'
import { isAxiosError } from 'axios'
import { getUploadSignature, type UploadSignature } from '@/services/files'
import { useUploadsStore } from '@/stores/uploads'

/** The fields of a Cloudinary upload result this app uses. */
export type UploadedAsset = {
  asset_id: string
  public_id: string
  original_filename: string
  /** Missing for `raw` uploads (Word and Excel files). */
  format?: string
  created_at: string
  /**
   * Not from Cloudinary: the `public_id` the upload was signed with, which names the upload in
   * {@link useUploadsStore} (its status, live from the API).
   */
  upload_id: string
}

/** File extensions that can be uploaded: PDF, Word and spreadsheet documents. The API enforces the same list. */
export const ALLOWED_FORMATS = ['pdf', 'doc', 'docx', 'xls', 'xlsx']

/** Largest file accepted, in bytes. The API deletes larger uploads, so they are refused here first. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024

function describeError(e: unknown): string {
  if (isAxiosError<{ message?: string; errors?: Record<string, string[]> }>(e)) {
    if (e.response?.status === 401) return 'You need to be signed in to upload files.'
    if (e.response?.status === 404) return 'This folder no longer exists.'
    if (e.response?.status === 429) return 'Too many upload attempts, try again in a minute.'
    const data = e.response?.data
    return (
      (data?.errors ? Object.values(data.errors)[0]?.[0] : undefined) ?? data?.message ?? e.message
    )
  }
  return e instanceof Error ? e.message : String(e)
}

/** Lets the user pick files; resolves with none when the picker is dismissed. */
function pickFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = ALLOWED_FORMATS.map((format) => `.${format}`).join(',')
    input.addEventListener('change', () => resolve(Array.from(input.files ?? [])))
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}

/**
 * Posts the file straight to Cloudinary with the signed fields, exactly as the API returned them.
 * Plain `fetch`, not the API client: the user's token must not be sent to Cloudinary.
 */
async function uploadToCloudinary(
  file: File,
  signature: UploadSignature,
  signal: AbortSignal,
): Promise<UploadedAsset> {
  const form = new FormData()
  for (const [name, value] of Object.entries(signature.fields)) form.append(name, String(value))
  form.append('file', file)

  const response = await fetch(signature.upload_url, { method: 'POST', body: form, signal })
  const body = (await response.json().catch(() => ({}))) as Omit<UploadedAsset, 'upload_id'> & {
    error?: { message?: string }
  }
  if (!response.ok)
    throw new Error(body.error?.message ?? `Cloudinary rejected the upload (${response.status}).`)
  return { ...body, upload_id: String(signature.fields.public_id) }
}

export type UploadFilesOptions = {
  /** Folder to upload into, relative to the user's root folder; omit for the root folder. */
  folder?: string
  /** Called once per file Cloudinary accepted. */
  onUploaded?: (asset: UploadedAsset) => void
  /** Called once every picked file is done, with the files uploaded (may be empty). Not called when nothing was picked. */
  onClose?: (uploaded: UploadedAsset[]) => void
}

/**
 * Picks files and uploads each one directly to Cloudinary. Every file gets its own upload signature from
 * the API, which fixes the file's format, folder, a new public ID and authenticated delivery, and expires
 * after a few minutes.
 *
 * Each file's status ("Uploading", "Processing", then "Processed" or "Rejected" once the API ran
 * Cloudinary's webhook for it) is tracked in {@link useUploadsStore} under its `upload_id`.
 */
export function useFileUpload() {
  const uploads = useUploadsStore()
  const uploading = ref(false)
  const error = ref('')
  const controller = new AbortController()

  async function open({ folder, onUploaded, onClose }: UploadFilesOptions = {}) {
    if (uploading.value) return
    error.value = ''
    const files = await pickFiles()
    if (!files.length) return

    uploading.value = true
    const uploaded: UploadedAsset[] = []
    const errors: string[] = []
    try {
      for (const file of files) {
        const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
        if (!file.name.includes('.') || !ALLOWED_FORMATS.includes(extension)) {
          errors.push(`"${file.name}": only ${ALLOWED_FORMATS.join(', ')} files can be uploaded.`)
          continue
        }
        if (file.size > MAX_FILE_BYTES) {
          errors.push(`"${file.name}": files can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB.`)
          continue
        }
        let uploadId: string | null = null
        try {
          const signature = await getUploadSignature(file.name, folder)
          uploadId = String(signature.fields.public_id)
          uploads.track(uploadId, file.name, folder)
          const asset = await uploadToCloudinary(file, signature, controller.signal)
          uploads.markProcessing(uploadId)
          uploaded.push(asset)
          onUploaded?.(asset)
        } catch (e) {
          if (uploadId)
            uploads.markFailed(
              uploadId,
              controller.signal.aborted ? 'Upload cancelled.' : describeError(e),
            )
          if (controller.signal.aborted) return
          errors.push(`"${file.name}": ${describeError(e)}`)
        }
      }
    } finally {
      uploading.value = false
    }
    error.value = errors.join(' ')
    onClose?.(uploaded)
  }

  onBeforeUnmount(() => controller.abort())

  return { open, uploading, error }
}
