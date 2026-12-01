<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FileIcon from '@/components/FileIcon.vue'
import type { ShareUser } from '@/services/files'
import { MIN_USER_SEARCH_LENGTH, getSharedWithUsers, searchUsers } from '@/services/users'
import { apiErrorMessage } from '@/utils/errors'
import { fullName } from '@/utils/userNames'

/**
 * Side panel, docked to the right edge of the screen, where a file's owner shares it with other
 * users. With an empty input it lists the people the owner already shares files with; typing
 * searches them by name or part of their email, and finds anyone else by their exact email.
 */
const props = defineProps<{
  /** The file to share; null keeps the panel closed. */
  file: { name: string; fileType: 'pdf' | 'word' | 'excel' } | null
}>()

const emit = defineEmits<{ close: [] }>()

const closeButton = ref<HTMLButtonElement | null>(null)

/**
 * Each file starts with an empty input and no list: the list is fetched when the input is first
 * focused. Focus moves to the close button (not the input, which would fetch straight away), so
 * keyboard users land in the panel.
 */
watch(
  () => props.file,
  async (file) => {
    query.value = ''
    latestRecipientsLoad++
    recipients.value = []
    loadingRecipients.value = false
    recipientsRequested.value = false
    recipientsError.value = ''
    if (!file) return
    await nextTick()
    closeButton.value?.focus()
  },
)

/* ---------- People already shared with ---------- */

const recipients = ref<ShareUser[]>([])
const loadingRecipients = ref(false)
const recipientsError = ref('')
/** Set once the list has been asked for since the panel opened, so focusing again does not refetch. */
const recipientsRequested = ref(false)

/** Fetches the list on the input's first focus (click or Tab) after the panel opens. */
function onInputFocus() {
  if (recipientsRequested.value) return
  recipientsRequested.value = true
  loadRecipients()
}

/** Ids of `recipients`, to tag them in search results. */
const recipientIds = computed(() => new Set(recipients.value.map((user) => user.id)))

/** Bumped on every load and when the panel switches file, so a late response is dropped. */
let latestRecipientsLoad = 0

async function loadRecipients() {
  const id = ++latestRecipientsLoad
  loadingRecipients.value = true
  recipientsError.value = ''
  try {
    const users = await getSharedWithUsers()
    if (id === latestRecipientsLoad) recipients.value = users
  } catch (e) {
    if (id !== latestRecipientsLoad) return
    recipients.value = []
    recipientsError.value = `Could not load the people you share files with: ${apiErrorMessage(e)}`
  } finally {
    if (id === latestRecipientsLoad) loadingRecipients.value = false
  }
}

/* ---------- Search ---------- */

/** Wait this long after the last keystroke before asking the API, so typing a name sends one request. */
const SEARCH_DELAY_MS = 300

const query = ref('')
const trimmedQuery = computed(() => query.value.trim())
/** Long enough for the API to search; shorter text only filters the recipients in the browser. */
const searchesEveryone = computed(() => trimmedQuery.value.length >= MIN_USER_SEARCH_LENGTH)

/** Recipients whose full name or email contains the typed text, matched instantly in the browser. */
const matchingRecipients = computed(() => {
  const text = trimmedQuery.value.toLowerCase()
  if (!text) return recipients.value
  return recipients.value.filter(
    (user) => fullName(user).toLowerCase().includes(text) || user.email.toLowerCase().includes(text),
  )
})

/** The API's results for the current text; null until they arrive. */
const searchResults = ref<ShareUser[] | null>(null)
const searching = ref(false)
const searchError = ref('')

/**
 * What the list shows: the recipients while the input is empty or too short, then the matching
 * recipients straight away while the search runs, replaced by the API's results when they arrive.
 */
const shownUsers = computed(() => (searchesEveryone.value && searchResults.value) || matchingRecipients.value)

let searchTimer: ReturnType<typeof setTimeout> | undefined
/** Bumped on every search, so a slow response for older text never replaces newer results. */
let latestSearch = 0

watch(trimmedQuery, (text) => {
  clearTimeout(searchTimer)
  latestSearch++
  searchResults.value = null
  searchError.value = ''
  searching.value = text.length >= MIN_USER_SEARCH_LENGTH
  if (searching.value) searchTimer = setTimeout(() => runSearch(text), SEARCH_DELAY_MS)
})

async function runSearch(text: string) {
  const id = ++latestSearch
  try {
    const found = await searchUsers(text)
    if (id === latestSearch) searchResults.value = found
  } catch (e) {
    if (id === latestSearch) searchError.value = `Could not search users: ${apiErrorMessage(e)}`
  } finally {
    if (id === latestSearch) searching.value = false
  }
}

/** Escape closes the panel, like the app's dialogs. */
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.file) emit('close')
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  clearTimeout(searchTimer)
})
</script>

<template>
  <Transition name="share-panel">
    <aside
      v-if="file"
      class="share-panel"
      role="dialog"
      aria-labelledby="share-panel-title"
    >
      <header class="share-panel-header">
        <h2 id="share-panel-title">Share File</h2>
        <button
          ref="closeButton"
          type="button"
          class="close-button"
          aria-label="Close"
          @click="emit('close')"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <div class="share-panel-body">
        <p class="label">File</p>
        <p class="file-name" :title="file.name">
          <FileIcon class="file-icon" :type="file.fileType" />
          <span>{{ file.name }}</span>
        </p>

        <form class="user-search" role="search" @submit.prevent>
          <label for="share-user-search">Share with</label>
          <input
            id="share-user-search"
            v-model="query"
            class="e-input"
            type="search"
            maxlength="255"
            autocomplete="off"
            placeholder="Name, or the full email of someone new"
            @focus="onInputFocus"
          />
        </form>

        <p v-if="recipientsError" class="error" role="alert">{{ recipientsError }}</p>
        <p v-if="searchError" class="error" role="alert">{{ searchError }}</p>

        <template v-if="!trimmedQuery">
          <p v-if="loadingRecipients" class="hint" role="status">Loading…</p>
          <p v-else-if="recipientsRequested && !recipientsError && recipients.length === 0" class="hint">
            You have not shared files with anyone yet. Enter someone's full email address to find
            them.
          </p>
          <p v-else-if="recipients.length" class="section-label">People you share files with</p>
        </template>
        <template v-else>
          <p class="section-label" role="status">
            <template v-if="searching">Searching…</template>
            <template v-else-if="!searchesEveryone">
              Type at least {{ MIN_USER_SEARCH_LENGTH }} characters to search.
            </template>
            <template v-else-if="shownUsers.length === 0">No users found.</template>
            <template v-else>Users matching "{{ trimmedQuery }}"</template>
          </p>
        </template>

        <ul v-if="shownUsers.length" class="user-results" aria-label="Users">
          <li v-for="user in shownUsers" :key="user.id" class="user-result">
            <span class="avatar" aria-hidden="true">{{ user.first_name.charAt(0).toUpperCase() }}</span>
            <span class="user-text">
              <span class="user-name" :title="fullName(user)">{{ fullName(user) }}</span>
              <span class="user-email" :title="user.email">{{ user.email }}</span>
            </span>
            <span v-if="trimmedQuery && recipientIds.has(user.id)" class="tag">Shared before</span>
          </li>
        </ul>
      </div>
    </aside>
  </Transition>
</template>

<style scoped>
/* Fixed to the right edge, full height, above the page (Syncfusion popups sit at z-index 1000+). */
.share-panel {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 900;
  display: flex;
  flex-direction: column;
  width: 360px;
  max-width: 100%;
  background: var(--color-background-soft);
  border-left: 1px solid var(--color-border);
  box-shadow: -4px 0 16px rgba(0, 0, 0, 0.12);
}

.share-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 1.5rem;
  border-bottom: 1px solid var(--color-border);
}

h2 {
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--color-heading);
}

.close-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  padding: 0;
  color: var(--color-text);
  background: none;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}

.close-button:hover {
  background: var(--color-background-mute);
}

.close-button:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px var(--color-button-primary-ring);
}

.share-panel-body {
  padding: 1.5rem;
  overflow-y: auto;
}

.label {
  margin-bottom: 0.4rem;
  font-size: 0.85rem;
  color: #6b6b6b;
}

.file-name {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  color: var(--color-heading);
  font-weight: 600;
}

.file-name span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-search {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin-top: 1.5rem;
}

.user-search label,
.section-label {
  font-size: 0.85rem;
  color: #6b6b6b;
}

.section-label {
  margin-top: 1rem;
}

/* The panel loads no Syncfusion input CSS, so the field takes the app's form tokens directly. */
.user-search input {
  width: 100%;
  height: 2.5rem;
  padding: 0 0.75rem;
  font: inherit;
  color: var(--color-text);
  background: var(--color-field-background);
  border: 1px solid var(--color-field-border);
  border-radius: 6px;
}

.user-search input::placeholder {
  color: var(--color-field-placeholder);
}

.user-search input:hover {
  border-color: var(--color-field-border-hover);
}

.user-search input:focus {
  outline: none;
  border-color: var(--color-accent);
  box-shadow: 0 0 0 3px var(--color-accent-ring);
}

.hint,
.error {
  margin-top: 0.75rem;
  font-size: 0.9rem;
  overflow-wrap: anywhere;
}

.hint {
  color: #6b6b6b;
}

.error {
  color: var(--color-danger);
}

.user-results {
  margin-top: 0.5rem;
  padding: 0;
  list-style: none;
}

.user-result {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem;
  border-radius: 6px;
}

.user-result:hover {
  background: var(--color-background-mute);
}

.avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--color-button-primary-text);
  background: var(--color-button-primary);
  border-radius: 50%;
}

.user-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}

.user-name,
.user-email {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag {
  flex-shrink: 0;
  margin-left: auto;
  padding: 0.1rem 0.5rem;
  font-size: 0.75rem;
  color: var(--color-sidebar-hover-text);
  background: var(--color-sidebar-hover);
  border-radius: 999px;
  white-space: nowrap;
}

.user-name {
  color: var(--color-heading);
  font-weight: 600;
}

.user-email {
  font-size: 0.85rem;
  color: #6b6b6b;
}

.file-icon {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
}

/* Slides in from the right edge. */
.share-panel-enter-active,
.share-panel-leave-active {
  transition: transform 0.2s ease;
}

.share-panel-enter-from,
.share-panel-leave-to {
  transform: translateX(100%);
}

@media (prefers-reduced-motion: reduce) {
  .share-panel-enter-active,
  .share-panel-leave-active {
    transition: none;
  }
}
</style>
