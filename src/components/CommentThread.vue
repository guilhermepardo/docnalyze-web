<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import CommentAction from '@/components/CommentAction.vue'
import CommentForm from '@/components/CommentForm.vue'
import type { AnnotationDraft, ReplyList } from '@/composables/useFileComments'
import { updateComment, type FileComment } from '@/services/comments'
import { apiErrorMessage } from '@/utils/errors'
import { fullName } from '@/utils/userNames'

/**
 * A comment, with what it is about when it has an annotation, and the replies to it, loaded when asked for. Text
 * marked in the document while the reply form is open goes with the reply.
 */
const props = defineProps<{
  fileId: string
  comment: FileComment
  /** Undefined until they are first shown. */
  replies: ReplyList | undefined
  /** The mark made in the document for the reply being written. */
  replyDraft: AnnotationDraft | undefined
  /** The ID of the selected comment or reply, here or in another thread. */
  selectedId: string | null
  /** The ID of the comment or reply to ask for confirmation to delete. */
  deletingId: string | null
  /** Throws when the reply cannot be saved. */
  saveReply: (commentId: string, body: string) => Promise<void>
}>()

const emit = defineEmits<{
  /** Show its annotation in the document. */
  select: [comment: FileComment]
  update: [comment: FileComment]
  askDelete: [commentId: string]
  cancelDelete: []
  confirmDelete: [commentId: string]
  showReplies: []
  hideReplies: []
  /** The reply form was opened, or is being used. */
  startReply: []
  endReply: []
  discardDraft: [viewerId: string]
}>()

/** Which form is open: the reply form, or the one changing the comment or reply with this ID. */
const openForm = ref<'reply' | string | null>(null)
const saving = ref(false)
const formError = ref('')

const repliesLabel = computed(() => {
  const count = props.comment.reply_count
  if (props.replies?.loading && !props.replies.shown) return 'Loading replies…'
  return props.replies?.shown ? 'Hide replies' : `Show replies (${count})`
})

/** Names everything that goes with the comment. */
const deleteQuestion = computed(() => {
  const { annotation, reply_count } = props.comment
  const parts = ['this comment']
  if (annotation) parts.push('its mark in the document')
  if (reply_count > 0) parts.push(reply_count === 1 ? 'its reply' : `its ${reply_count} replies`)
  const last = parts.pop()
  return `Delete ${parts.length > 0 ? `${parts.join(', ')} and ${last}` : last}?`
})

const formatDate = (date: string) =>
  new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function openFormFor(id: string) {
  formError.value = ''
  openForm.value = id
}

watch(openForm, (form, before) => {
  if (before === 'reply') emit('endReply')
  if (form === 'reply') emit('startReply')
})

function toggleReplies() {
  if (props.replies?.shown) emit('hideReplies')
  else if (!props.replies?.loading) emit('showReplies')
}

/** Runs a form's request, showing its error in the form, which closes when it succeeds. */
async function submit(request: () => Promise<void>) {
  saving.value = true
  formError.value = ''
  try {
    await request()
    openForm.value = null
  } catch (e) {
    formError.value = `Could not save: ${apiErrorMessage(e)}`
  } finally {
    saving.value = false
  }
}

const addReply = (body: string) => submit(() => props.saveReply(props.comment.id, body))

const edit = (comment: FileComment, body: string) =>
  submit(async () => {
    emit('update', await updateComment(props.fileId, comment.id, { body }))
  })
</script>

<template>
  <article
    class="thread"
    :class="{ selected: comment.id === selectedId }"
    @click="emit('select', comment)"
  >
    <button
      v-if="comment.annotation"
      type="button"
      class="subject"
      :title="`Show in document, page ${comment.annotation.page_index + 1}`"
      @click.stop="emit('select', comment)"
    >
      <span class="quote">{{ comment.annotation.text.trim() || 'No text' }}</span>
      <span class="page">Page {{ comment.annotation.page_index + 1 }}</span>
    </button>

    <p class="meta">
      <strong>{{ fullName(comment.author) }}</strong>
      <time :datetime="comment.created_at">{{ formatDate(comment.created_at) }}</time>
      <span v-if="comment.edited_at">(edited)</span>
    </p>
    <CommentForm
      v-if="openForm === comment.id"
      label="Edit comment"
      submit-label="Save"
      :initial="comment.body"
      :saving="saving"
      :error="formError"
      focus
      @submit="(body) => edit(comment, body)"
      @cancel="openForm = null"
    />
    <p v-else class="body">{{ comment.body }}</p>

    <div
      v-if="comment.id === deletingId"
      class="confirm"
      role="alertdialog"
      aria-label="Delete comment"
      @click.stop
    >
      <p>{{ deleteQuestion }}</p>
      <div class="actions">
        <button type="button" class="link danger" @click="emit('confirmDelete', comment.id)">
          Delete
        </button>
        <button type="button" class="link" @click="emit('cancelDelete')">Cancel</button>
      </div>
    </div>
    <div v-else class="actions icons" @click.stop>
      <CommentAction action="reply" label="Reply" @click="openFormFor('reply')" />
      <CommentAction
        v-if="comment.can_edit"
        action="edit"
        label="Edit comment"
        @click="openFormFor(comment.id)"
      />
      <CommentAction
        v-if="comment.can_delete"
        action="delete"
        label="Delete comment"
        @click="emit('askDelete', comment.id)"
      />
    </div>

    <div
      v-if="openForm === 'reply'"
      class="reply-form"
      :data-comment-id="replyDraft?.viewerId"
      @click.stop
      @focusin="emit('startReply')"
    >
      <div v-if="replyDraft" class="reply-mark">
        <span class="quote">{{ replyDraft.subject.trim() || 'No text' }}</span>
        <button
          type="button"
          class="link"
          :disabled="saving"
          @click="emit('discardDraft', replyDraft.viewerId)"
        >
          Remove mark
        </button>
      </div>
      <p v-else class="hint">
        To reply about a part of the document, mark it or add a text box there now.
      </p>
      <CommentForm
        label="Reply"
        submit-label="Reply"
        :saving="saving"
        :error="formError"
        focus
        @submit="addReply"
        @cancel="openForm = null"
      />
    </div>

    <button
      v-if="comment.reply_count > 0"
      type="button"
      class="link replies-toggle"
      :aria-expanded="replies?.shown ?? false"
      @click.stop="toggleReplies"
    >
      {{ repliesLabel }}
    </button>
    <p v-if="replies?.error" class="error" role="alert">{{ replies.error }}</p>

    <ul v-if="replies?.shown" class="replies" aria-label="Replies" @click.stop>
      <li
        v-for="reply in replies.items"
        :key="reply.id"
        :data-comment-id="reply.id"
        :class="{ selected: reply.id === selectedId }"
      >
        <button
          v-if="reply.annotation"
          type="button"
          class="subject"
          :title="`Show in document, page ${reply.annotation.page_index + 1}`"
          @click="emit('select', reply)"
        >
          <span class="quote">{{ reply.annotation.text.trim() || 'No text' }}</span>
          <span class="page">Page {{ reply.annotation.page_index + 1 }}</span>
        </button>
        <p class="meta">
          <strong>{{ fullName(reply.author) }}</strong>
          <time :datetime="reply.created_at">{{ formatDate(reply.created_at) }}</time>
          <span v-if="reply.edited_at">(edited)</span>
        </p>
        <CommentForm
          v-if="openForm === reply.id"
          label="Edit reply"
          submit-label="Save"
          :initial="reply.body"
          :saving="saving"
          :error="formError"
          focus
          @submit="(body) => edit(reply, body)"
          @cancel="openForm = null"
        />
        <template v-else>
          <p class="body">{{ reply.body }}</p>
          <div
            v-if="reply.id === deletingId"
            class="actions"
            role="alertdialog"
            aria-label="Delete reply"
          >
            <span>
              Delete this reply{{ reply.annotation ? ' and its mark in the document' : '' }}?
            </span>
            <button type="button" class="link danger" @click="emit('confirmDelete', reply.id)">
              Delete
            </button>
            <button type="button" class="link" @click="emit('cancelDelete')">Cancel</button>
          </div>
          <div v-else-if="reply.can_edit || reply.can_delete" class="actions icons">
            <CommentAction
              v-if="reply.can_edit"
              action="edit"
              label="Edit reply"
              @click="openFormFor(reply.id)"
            />
            <CommentAction
              v-if="reply.can_delete"
              action="delete"
              label="Delete reply"
              @click="emit('askDelete', reply.id)"
            />
          </div>
        </template>
      </li>
    </ul>
  </article>
</template>

<style scoped>
.thread {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.75rem;
  background: var(--color-background);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  cursor: pointer;
}

.thread.selected {
  border-color: var(--color-button-primary);
  box-shadow: 0 0 0 3px var(--color-button-primary-ring);
}

.subject {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
  padding: 0;
  font: inherit;
  font-size: 0.85rem;
  color: var(--color-text);
  text-align: left;
  background: none;
  border: none;
  cursor: pointer;
}

.quote {
  flex: 1;
  min-width: 0;
  padding-left: 0.5rem;
  display: -webkit-box;
  overflow: hidden;
  overflow-wrap: anywhere;
  border-left: 3px solid var(--color-button-primary);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
}

.page {
  flex-shrink: 0;
  color: var(--color-text-muted);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 0.5rem;
  font-size: 0.85rem;
  color: var(--color-text-muted);
}

.meta strong {
  font-size: 15px; /* the app's body size, like names in the share panel */
  font-weight: 600;
  color: var(--color-heading);
}

.body {
  color: var(--color-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  font-size: 0.85rem;
}

/* Lines the first icon, not its button's edge, up with the text above. */
.actions.icons {
  gap: 0.25rem;
  margin-left: -7px;
}

.confirm {
  font-size: 0.9rem;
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

.link.danger {
  color: var(--color-danger);
}

.link:hover {
  text-decoration: underline;
}

.replies-toggle {
  align-self: flex-start;
}

.reply-form {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  cursor: default;
}

.reply-mark {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
  font-size: 0.85rem;
}

.reply-mark .link {
  flex-shrink: 0;
}

.hint {
  font-size: 0.85rem;
  color: var(--color-text-muted);
}

.replies .subject {
  width: 100%;
}

.replies > li.selected {
  border-radius: 2px;
  outline: 2px solid var(--color-button-primary);
  outline-offset: 4px;
}

.replies {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0 0 0 0.75rem;
  border-left: 1px solid var(--color-border);
  list-style: none;
  cursor: default;
}

.error {
  font-size: 0.85rem;
  color: var(--color-danger);
  overflow-wrap: anywhere;
}
</style>
