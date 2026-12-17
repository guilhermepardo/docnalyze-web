<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import CommentForm from '@/components/CommentForm.vue'
import CommentThread from '@/components/CommentThread.vue'
import type { AnnotationDraft, ReplyList } from '@/composables/useFileComments'
import { createComment, type FileComment } from '@/services/comments'
import { apiErrorMessage } from '@/utils/errors'

/**
 * The comments on a file, beside the viewer: first the annotations just made, which need a comment to be saved,
 * then the saved comments. One made while writing a reply is shown with that reply instead. A comment on the whole file is added here, without an annotation.
 */
const props = defineProps<{
  fileId: string
  comments: FileComment[]
  drafts: AnnotationDraft[]
  loading: boolean
  error: string
  /** A comment's ID, or a draft's viewer ID. */
  selectedId: string | null
  deletingId: string | null
  /** By comment ID; a comment's replies are missing until first shown. */
  replyLists: Record<string, ReplyList>
  saveReply: (commentId: string, body: string) => Promise<void>
}>()

const emit = defineEmits<{
  add: [comment: FileComment]
  select: [comment: FileComment]
  update: [comment: FileComment]
  saveDraft: [viewerId: string, body: string]
  discardDraft: [viewerId: string]
  askDelete: [commentId: string]
  cancelDelete: []
  confirmDelete: [commentId: string]
  showReplies: [commentId: string]
  hideReplies: [commentId: string]
  startReply: [commentId: string]
  endReply: [commentId: string]
}>()

const commentDrafts = computed(() => props.drafts.filter((draft) => !draft.parentId))

const list = ref<HTMLElement | null>(null)
const adding = ref(false)
const saving = ref(false)
const addError = ref('')

function openAddForm() {
  addError.value = ''
  adding.value = true
}

async function addComment(body: string) {
  saving.value = true
  addError.value = ''
  try {
    emit('add', await createComment(props.fileId, { body }))
    adding.value = false
  } catch (e) {
    addError.value = `Could not save the comment: ${apiErrorMessage(e)}`
  } finally {
    saving.value = false
  }
}

/**
 * Brings the comment just added, or whose annotation was clicked in the document, into view: for a reply, once
 * the replies it is among are shown.
 */
watch(
  [
    () => props.selectedId,
    () =>
      Object.values(props.replyLists).some(
        ({ shown, items }) => shown && items.some((reply) => reply.id === props.selectedId),
      ),
  ],
  async ([id]) => {
    await nextTick()
    const items = list.value?.querySelectorAll<HTMLElement>('[data-comment-id]') ?? []
    const item = [...items].find((element) => element.dataset.commentId === id)
    item?.scrollIntoView({ block: 'nearest' })
  },
)
</script>

<template>
  <aside ref="list" class="comments" aria-label="Comments">
    <header>
      <h2>Comments</h2>
      <button v-if="!adding" type="button" class="add" @click="openAddForm">Add comment</button>
    </header>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <div v-if="adding" class="draft">
      <CommentForm
        label="Comment on the whole file"
        submit-label="Save comment"
        :saving="saving"
        :error="addError"
        focus
        @submit="addComment"
        @cancel="adding = false"
      />
    </div>

    <div
      v-for="draft in commentDrafts"
      :key="draft.viewerId"
      class="draft"
      :data-comment-id="draft.viewerId"
    >
      <p class="quote">{{ draft.subject.trim() || 'No text' }}</p>
      <CommentForm
        label="Comment"
        submit-label="Save comment"
        :saving="draft.saving"
        :error="draft.error"
        @submit="(body) => emit('saveDraft', draft.viewerId, body)"
        @cancel="emit('discardDraft', draft.viewerId)"
      />
    </div>

    <p v-if="loading" class="hint" role="status">Loading…</p>
    <p
      v-else-if="!error && comments.length === 0 && commentDrafts.length === 0 && !adding"
      class="hint"
    >
      No comments yet. Add one on the whole file, or mark text or add a text box in the document to
      comment on that part.
    </p>

    <CommentThread
      v-for="comment in comments"
      :key="comment.id"
      :data-comment-id="comment.id"
      :file-id="fileId"
      :comment="comment"
      :replies="replyLists[comment.id]"
      :reply-draft="drafts.find((draft) => draft.parentId === comment.id)"
      :selected-id="selectedId"
      :deleting-id="deletingId"
      :save-reply="saveReply"
      @select="(selected) => emit('select', selected)"
      @update="(changed) => emit('update', changed)"
      @ask-delete="(id) => emit('askDelete', id)"
      @cancel-delete="emit('cancelDelete')"
      @confirm-delete="(id) => emit('confirmDelete', id)"
      @show-replies="emit('showReplies', comment.id)"
      @hide-replies="emit('hideReplies', comment.id)"
      @start-reply="emit('startReply', comment.id)"
      @end-reply="emit('endReply', comment.id)"
      @discard-draft="(viewerId) => emit('discardDraft', viewerId)"
    />
  </aside>
</template>

<style scoped>
.comments {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem;
  overflow-y: auto;
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

/* Keep each comment's height: the panel scrolls instead. */
.comments > * {
  flex-shrink: 0;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

/* The same compact red button as in the share panel. */
.add {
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
  white-space: nowrap;
}

@media (hover: hover) {
  .add:hover {
    background: var(--color-button-primary-hover);
  }
}

.add:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px var(--color-button-primary-ring);
}

h2 {
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--color-heading);
}

.draft {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.75rem;
  background: var(--color-background);
  border: 1px solid var(--color-button-primary);
  border-radius: 6px;
}

.quote {
  padding-left: 0.5rem;
  display: -webkit-box;
  overflow: hidden;
  font-size: 0.85rem;
  overflow-wrap: anywhere;
  border-left: 3px solid var(--color-button-primary);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
}

.hint {
  font-size: 0.9rem;
  color: var(--color-text-muted);
}

.error {
  font-size: 0.9rem;
  color: var(--color-danger);
  overflow-wrap: anywhere;
}
</style>
