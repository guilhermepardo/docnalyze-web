<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue'

/** A text field with Save and Cancel, for a new comment, a reply, or changing either. */
const props = defineProps<{
  label: string
  submitLabel: string
  initial?: string
  saving?: boolean
  error?: string
  /** Puts the cursor in the field when the form appears. */
  focus?: boolean
}>()

const emit = defineEmits<{ submit: [body: string]; cancel: [] }>()

const id = useId()
const body = ref(props.initial ?? '')
const trimmedBody = computed(() => body.value.trim())
const field = ref<HTMLTextAreaElement | null>(null)

function submit() {
  if (trimmedBody.value && !props.saving) emit('submit', trimmedBody.value)
}

onMounted(() => {
  if (props.focus) field.value?.focus()
})
</script>

<template>
  <form class="comment-form" @submit.prevent="submit" @click.stop>
    <label :for="id">{{ label }}</label>
    <textarea
      :id="id"
      ref="field"
      v-model="body"
      rows="3"
      maxlength="5000"
      @keydown.stop
      @keydown.ctrl.enter.exact="submit"
      @keydown.meta.enter.exact="submit"
    />
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div class="actions">
      <button type="submit" class="submit" :disabled="!trimmedBody || saving">
        {{ saving ? 'Saving…' : submitLabel }}
      </button>
      <button type="button" class="link" :disabled="saving" @click="emit('cancel')">Cancel</button>
    </div>
  </form>
</template>

<style scoped>
.comment-form {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

label {
  font-size: 0.85rem;
  color: var(--color-text-muted);
}

textarea {
  width: 100%;
  padding: 0.5rem 0.75rem;
  font: inherit;
  color: var(--color-text);
  background: var(--color-field-background);
  border: 1px solid var(--color-field-border);
  border-radius: 6px;
  resize: vertical;
}

textarea:hover {
  border-color: var(--color-field-border-hover);
}

textarea:focus {
  outline: none;
  border-color: var(--color-button-primary);
  box-shadow: 0 0 0 3px var(--color-button-primary-ring);
}

.error {
  font-size: 0.85rem;
  color: var(--color-danger);
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.submit {
  height: 2rem;
  padding: 0 0.75rem;
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--color-button-primary-text);
  background: var(--color-button-primary);
  border: none;
  border-radius: 6px;
  cursor: pointer;
}

@media (hover: hover) {
  .submit:hover:not(:disabled) {
    background: var(--color-button-primary-hover);
  }
}

.submit:disabled {
  cursor: default;
  opacity: 0.6;
}

.submit:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px var(--color-button-primary-ring);
}

.link {
  padding: 0;
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--color-text);
  background: none;
  border: none;
  cursor: pointer;
}

.link:hover {
  text-decoration: underline;
}
</style>
