<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { isAxiosError } from 'axios'
import { getUploadSignature } from '@/services/files'

// Minimal typing for the Cloudinary Upload Widget global
type UploadResult = { event: string; info: { secure_url: string; original_filename: string } }
type Widget = { open: () => void; destroy: () => Promise<void> }
declare global {
  interface Window {
    cloudinary?: {
      createUploadWidget: (
        options: Record<string, unknown>,
        callback: (error: unknown, result: UploadResult) => void,
      ) => Widget
    }
  }
}

const uploads = ref<{ name: string; url: string }[]>([])
const error = ref('')
const scriptReady = ref(false)
const loading = ref(false)
let widget: Widget | null = null

function loadScript(): Promise<void> {
  if (window.cloudinary) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://upload-widget.cloudinary.com/latest/global/all.js'
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('Failed to load Cloudinary widget'))
    document.head.appendChild(s)
  })
}

function describeError(e: unknown): string {
  if (isAxiosError(e)) {
    if (e.response?.status === 401) return 'You need to be logged in to upload files.'
    if (e.response?.status === 429) return 'Too many upload attempts, try again in a minute.'
    return e.response?.data?.message ?? e.message
  }
  return e instanceof Error ? e.message : String(e)
}

async function openUploader() {
  error.value = ''
  loading.value = true
  try {
    // Fresh signature on every open: it is bound to the server timestamp and expires after 1 hour.
    const sig = await getUploadSignature()

    await widget?.destroy()
    widget = window.cloudinary!.createUploadWidget(
      {
        cloudName: sig.cloud_name,
        apiKey: sig.api_key,
        uploadSignature: sig.signature,
        uploadSignatureTimestamp: sig.timestamp,
        // Must match the signed folder exactly, or Cloudinary rejects the upload.
        folder: sig.folder,
        // Keep the original file name as the public ID. Also signed, so values come from the API.
        useFilename: sig.use_filename,
        uniqueFilename: sig.unique_filename,
      },
      (err, result) => {
        if (err) {
          error.value = describeError(err)
          return
        }
        if (result.event === 'success') {
          uploads.value.push({ name: result.info.original_filename, url: result.info.secure_url })
        }
      },
    )
    widget.open()
  } catch (e) {
    error.value = describeError(e)
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  try {
    await loadScript()
    scriptReady.value = true
  } catch (e) {
    error.value = describeError(e)
  }
})

onBeforeUnmount(() => {
  widget?.destroy()
})
</script>

<template>
  <main class="upload">
    <h1>Upload</h1>
    <button :disabled="!scriptReady || loading" @click="openUploader">
      {{ loading ? 'Preparing…' : 'Upload files' }}
    </button>
    <p v-if="error" class="error">{{ error }}</p>
    <ul>
      <li v-for="u in uploads" :key="u.url">
        <a :href="u.url" target="_blank" rel="noopener">{{ u.name }}</a>
      </li>
    </ul>
  </main>
</template>

<style scoped>
.upload {
  padding: 2rem 0;
}

button {
  padding: 0.6rem 1.2rem;
  font-size: 1rem;
  cursor: pointer;
}

.error {
  color: #c0392b;
  margin-top: 1rem;
}

ul {
  margin-top: 1rem;
}
</style>
