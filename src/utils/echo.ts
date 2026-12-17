import Echo from 'laravel-echo'
import Pusher from 'pusher-js'
import http from '@/utils/http'

type ReverbEcho = Echo<'reverb'>

/** What `POST /broadcasting/auth` answers for a private channel: the subscription signature. */
type ChannelAuthorization = { auth: string; channel_data?: string }

let echo: ReverbEcho | null = null

/** Names this tab's connection on API requests, so the API can leave it out when it broadcasts their changes. */
http.interceptors.request.use((config) => {
  const socketId = echo?.socketId()
  if (socketId) config.headers.set('X-Socket-ID', socketId)
  return config
})

/**
 * The WebSocket connection to the API's Reverb server, opened on first use.
 * Null when the app is not configured for it (no `VITE_REVERB_APP_KEY`): uploads then never leave "Processing".
 */
export function getEcho(): ReverbEcho | null {
  if (echo) return echo
  const key = import.meta.env.VITE_REVERB_APP_KEY
  if (!key) {
    if (import.meta.env.DEV)
      console.warn('VITE_REVERB_APP_KEY is not set: upload statuses will not update.')
    return null
  }

  const tls = import.meta.env.VITE_REVERB_SCHEME === 'https'
  const port = Number(import.meta.env.VITE_REVERB_PORT) || (tls ? 443 : 80)
  echo = new Echo({
    broadcaster: 'reverb',
    Pusher,
    key,
    wsHost: import.meta.env.VITE_REVERB_HOST || window.location.hostname,
    wsPort: port,
    wssPort: port,
    forceTLS: tls,
    enabledTransports: ['ws', 'wss'],
    /**
     * Private channels are authorized by the API (`POST /broadcasting/auth`) through the API client,
     * so the current JWT is sent: it is read on every subscription, so a refreshed token is used.
     */
    authorizer: (channel: { name: string }) => ({
      authorize: (
        socketId: string,
        callback: (error: Error | null, data: ChannelAuthorization | null) => void,
      ) => {
        http
          .post<ChannelAuthorization>('/broadcasting/auth', {
            socket_id: socketId,
            channel_name: channel.name,
          })
          .then(({ data }) => callback(null, data))
          .catch((e: unknown) => callback(e instanceof Error ? e : new Error(String(e)), null))
      },
    }),
  })
  return echo
}

/** Closes the connection (on sign-out); the next {@link getEcho} opens a new one. */
export function disconnectEcho() {
  echo?.disconnect()
  echo = null
}
