<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FileIcon from '@/components/FileIcon.vue'

/**
 * Side panel, docked to the right edge of the screen, where a file's owner shares it with other
 * users. For now it only names the file; the sharing form comes with the sharing API.
 */
const props = defineProps<{
  /** The file to share; null keeps the panel closed. */
  file: { name: string; fileType: 'pdf' | 'word' | 'excel' } | null
}>()

const emit = defineEmits<{ close: [] }>()

const closeButton = ref<HTMLButtonElement | null>(null)

/** Moves focus into the panel when it opens, so keyboard users land on it. */
watch(
  () => props.file,
  async (file) => {
    if (!file) return
    await nextTick()
    closeButton.value?.focus()
  },
)

/** Escape closes the panel, like the app's dialogs. */
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.file) emit('close')
}

onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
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
