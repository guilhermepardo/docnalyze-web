import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { StoredFile } from '@/services/folders'
import { useAuthStore } from '@/stores/auth'
import { disconnectEcho, getEcho } from '@/utils/echo'

/**
 * Where an upload is:
 * - `uploading`: being sent to Cloudinary;
 * - `processing`: Cloudinary has it, waiting for its webhook to reach the API;
 * - `processed`: the API recorded the file;
 * - `rejected`: the API deleted it for breaking the upload policy (e.g. too large);
 * - `failed`: it never reached Cloudinary.
 */
export type UploadStatus = 'uploading' | 'processing' | 'processed' | 'rejected' | 'failed'

export type TrackedUpload = {
  /** The `public_id` field of the upload's signature, which the API's broadcast names it by. */
  uploadId: string
  name: string
  /** Folder it was uploaded into, relative to the user's root folder; undefined for the root folder. */
  folder?: string
  status: UploadStatus
  /** Why it was rejected or failed. */
  reason?: string
  /** The recorded file, once processed. */
  file?: StoredFile
  /** Still processing after {@link STALLED_AFTER_MS}, or the connection dropped meanwhile, so its result may have been missed. */
  stalled: boolean
}

/** What the API broadcasts on `private-users.{id}` (event `file.upload`) once the upload webhook has run. */
type UploadResultEvent = {
  upload_id: string
  status: 'processed' | 'rejected'
  file: StoredFile | null
  reason: string | null
}

const STALLED_AFTER_MS = 60_000

/** The user ID in a JWT (its `sub` claim), or null when it cannot be read. */
function userIdFromToken(token: string): string | null {
  try {
    const payload = token.split('.')[1] ?? ''
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
    const sub = (JSON.parse(json) as { sub?: unknown }).sub
    return typeof sub === 'string' ? sub : null
  } catch {
    return null
  }
}

/**
 * The status of the files the user uploaded in this tab. Results come from the API over WebSocket: the
 * user's private channel is subscribed while they are signed in, so a result is not missed when the
 * webhook arrives before the browser finished its own upload request.
 */
export const useUploadsStore = defineStore('uploads', () => {
  const items = ref<Record<string, TrackedUpload>>({})
  const stallTimers = new Map<string, ReturnType<typeof setTimeout>>()
  let channelName: string | null = null
  let stopConnectionWatch: (() => void) | null = null

  function update(uploadId: string, changes: Partial<TrackedUpload>) {
    const item = items.value[uploadId]
    if (item) Object.assign(item, changes)
  }

  function clearStallTimer(uploadId: string) {
    clearTimeout(stallTimers.get(uploadId))
    stallTimers.delete(uploadId)
  }

  /** Starts tracking a file as `uploading`, once its signature (and so its upload ID) is known. */
  function track(uploadId: string, name: string, folder?: string) {
    items.value[uploadId] = { uploadId, name, folder, status: 'uploading', stalled: false }
  }

  /** Cloudinary accepted the file. Its result may already be in, so a final status is kept. */
  function markProcessing(uploadId: string) {
    if (items.value[uploadId]?.status !== 'uploading') return
    update(uploadId, { status: 'processing' })
    stallTimers.set(
      uploadId,
      setTimeout(() => update(uploadId, { stalled: true }), STALLED_AFTER_MS),
    )
  }

  function markFailed(uploadId: string, reason: string) {
    update(uploadId, { status: 'failed', reason })
  }

  function onResult(event: UploadResultEvent) {
    clearStallTimer(event.upload_id)
    update(event.upload_id, {
      status: event.status,
      file: event.file ?? undefined,
      reason: event.reason ?? undefined,
      stalled: false,
    })
  }

  function unsubscribe() {
    stopConnectionWatch?.()
    stopConnectionWatch = null
    if (channelName) getEcho()?.leave(channelName)
    channelName = null
    disconnectEcho()
  }

  function subscribe(userId: string) {
    const echo = getEcho()
    if (!echo) return

    channelName = `users.${userId}`
    echo.private(channelName).listen('.file.upload', onResult)

    // Results broadcast while the connection was down are lost: flag what was waiting on one.
    let wasConnected = false
    stopConnectionWatch = echo.connector.onConnectionChange((status) => {
      if (status === 'connected') {
        if (wasConnected) {
          for (const item of Object.values(items.value)) {
            if (item.status === 'processing') item.stalled = true
          }
        }
        wasConnected = true
      }
    })
  }

  /**
   * Follows the session: subscribes to the signed-in user's channel, and on sign-out (or another user
   * signing in) leaves it and forgets every upload. A new token for the same user keeps the connection.
   */
  function start() {
    const auth = useAuthStore()
    const userId = computed(() => (auth.token ? userIdFromToken(auth.token) : null))
    watch(
      userId,
      (id, previous) => {
        if (previous) {
          unsubscribe()
          for (const uploadId of stallTimers.keys()) clearStallTimer(uploadId)
          items.value = {}
        }
        if (id) subscribe(id)
      },
      { immediate: true },
    )
  }

  /** Drops an upload from the list (e.g. once its file was deleted). */
  function forget(uploadId: string) {
    clearStallTimer(uploadId)
    delete items.value[uploadId]
  }

  return { items, track, markProcessing, markFailed, forget, start }
})
