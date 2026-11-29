<script setup lang="ts">
import { computed } from 'vue'
import type { TrackedUpload, UploadStatus } from '@/stores/uploads'

const props = defineProps<{ upload: TrackedUpload }>()

const LABELS: Record<UploadStatus, string> = {
  uploading: 'Uploading',
  processing: 'Processing',
  processed: 'Processed',
  rejected: 'Rejected',
  failed: 'Failed',
}

const label = computed(() => LABELS[props.upload.status])

/** Hover text: why it was rejected or failed, or that a stalled upload may already be done. */
const title = computed(() => {
  const { status, reason, stalled } = props.upload
  if (reason) return reason
  if (status === 'processing' && stalled)
    return 'Taking longer than usual. Reload the folder to check whether it is ready.'
  return undefined
})
</script>

<template>
  <span class="upload-status" :class="`is-${upload.status}`" :title="title" role="status">
    <span
      v-if="upload.status === 'uploading' || upload.status === 'processing'"
      class="spinner"
      aria-hidden="true"
    ></span>
    {{ label }}
  </span>
</template>

<style scoped>
.upload-status {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.05rem 0.5rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
  border: 1px solid currentColor;
}

.is-uploading,
.is-processing {
  color: var(--color-accent);
}

.is-processed {
  color: var(--color-success);
}

.is-rejected,
.is-failed {
  color: var(--color-danger);
}

.spinner {
  width: 0.6rem;
  height: 0.6rem;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spinner {
    animation: none;
  }
}
</style>
