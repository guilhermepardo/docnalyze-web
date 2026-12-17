<script setup lang="ts">
type Action = 'reply' | 'edit' | 'delete'

/** An icon button for something to do with a comment or reply. The label is its tooltip and accessible name. */
defineProps<{ action: Action; label: string }>()

/** Outlines on a 24 x 24 grid. */
const ICON_PATHS: Record<Action, string> = {
  reply: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 6 6v5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM12.5 7.5l4 4',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
}
</script>

<template>
  <button
    type="button"
    class="comment-action"
    :class="{ danger: action === 'delete' }"
    :title="label"
    :aria-label="label"
  >
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path :d="ICON_PATHS[action]" />
    </svg>
  </button>
</template>

<style scoped>
.comment-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  color: var(--color-text);
  background: none;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}

.comment-action.danger {
  color: var(--color-danger);
}

@media (hover: hover) {
  .comment-action:hover {
    background: var(--color-background-mute);
  }

  .comment-action.danger:hover {
    background: var(--color-sidebar-hover);
  }
}

.comment-action:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px var(--color-button-primary-ring);
}
</style>
