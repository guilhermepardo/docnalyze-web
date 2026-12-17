import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { isAxiosError } from 'axios'
import type { PdfViewer } from '@syncfusion/ej2-vue-pdfviewer'
import {
  byLastChange,
  createComment,
  deleteComment,
  getComments,
  getReplies,
  updateComment,
  type CapturedAnnotation,
  type FileComment,
} from '@/services/comments'
import { useAuthStore } from '@/stores/auth'
import { getEcho } from '@/utils/echo'
import { apiErrorMessage } from '@/utils/errors'
import { captureAnnotation, toViewerImport, type DrawnAnnotation } from '@/utils/pdfAnnotations'

/** An annotation just made in the viewer, saved once the user writes its comment. */
export type AnnotationDraft = {
  viewerId: string
  /** The comment it is for a reply to: the one whose reply form was open; null for a new comment. */
  parentId: string | null
  /** The marked text, or the text box's content so far. */
  subject: string
  saving: boolean
  error: string
}

/** The replies to one comment, loaded when the user first shows them. */
export type ReplyList = {
  items: FileComment[]
  shown: boolean
  loading: boolean
  error: string
}

/** An annotation in the document, and the comment or reply it is of. */
type Mark = DrawnAnnotation & { commentId: string; parentId: string | null; can_delete: boolean }

type ViewerEvent = { annotationId: string }
/** In pixels at 100% zoom, from the top left of the page; pages start at 1. */
type PageClickEvent = { x: number; y: number; pageNumber: number }

/**
 * Broadcast by the API on `private-users.{id}` when someone else (or this user, in another tab) adds, changes
 * or deletes a comment, its annotation or a reply.
 */
const COMMENT_EVENT = '.file.comment'
type CommentChangedEvent = { file_id: string; comment_id: string; parent_id: string | null }

/** Broadcast when a file is shared with this user, or their access to it is removed. */
const SHARE_EVENT = '.file.share'
type ShareChangedEvent = { file_id: string }

/** Dragging and retyping fire several events; the last state is saved once they stop. */
const SAVE_DELAY_MS = 600

/** How long to wait before trying again to draw changes the user was in the way of. */
const DRAW_RETRY_MS = 300

/** The same for two annotations drawn the same way. */
const placementKey = (a: CapturedAnnotation) =>
  JSON.stringify([
    a.page_index,
    a.bounds.map((b) => [b.x, b.y, b.width, b.height]),
    a.text,
    Object.entries(a.style).sort(),
  ])

/**
 * The comments on a file open in the PDF viewer. The annotations some of them have are drawn over the file, which
 * itself never changes, on each load, under the IDs the viewer first gave them; what the user does to them there
 * is saved. Other people's changes are shown as they happen, as the API broadcasts them.
 *
 * @param getViewer The viewer, once created.
 */
export function useFileComments(fileId: string, getViewer: () => PdfViewer | undefined) {
  const comments = ref<FileComment[]>([])
  const drafts = ref<AnnotationDraft[]>([])
  const loading = ref(true)
  const error = ref('')
  /** The comment clicked last, in the panel or through its annotation; for a draft, the annotation's viewer ID. */
  const selectedId = ref<string | null>(null)
  /** The comment the user is asked to confirm deleting. */
  const deletingId = ref<string | null>(null)
  /** By comment ID. */
  const replyLists = ref<Record<string, ReplyList>>({})
  /** The comments whose reply form is open, the one used last at the end: a new mark goes with that reply. */
  const openReplies = ref<string[]>([])

  const sortedComments = computed(() =>
    comments.value
      // Saved, but the answer to its draft's request is still on its way.
      .filter(({ annotation }) => !annotation || !findDraft(annotation.viewer_id))
      .sort(byLastChange),
  )

  const documentLoaded = shallowRef(false)
  /** The annotations in the viewer, by its ID for them, as they were stored when drawn or last saved. */
  const shown = new Map<string, DrawnAnnotation>()
  let drawTimer: ReturnType<typeof setTimeout> | undefined
  let isPointerDown = false
  let isRestoringSelection = false
  /** Annotations this code is removing from the viewer, whose remove event is not the user's doing. */
  const removing = new Set<string>()
  const saveTimers = new Map<string, ReturnType<typeof setTimeout>>()
  /** Annotations whose change is on its way to the API. */
  const savingPlacement = new Set<string>()
  let refreshing: Promise<void> | null = null
  /** The list being loaded may already be out of date: load it again before using it. */
  let isStale = false

  /** Which load of each comment's replies is the last: an earlier one answered late may miss newer replies. */
  const lastReplyLoad = new Map<string, number>()

  /** Every annotation on the file: the comments come with the ones of their replies, loaded or not. */
  const marks = (): Mark[] =>
    comments.value.flatMap(({ id, annotation, can_edit, can_delete, reply_annotations }) => [
      ...(annotation
        ? [{ ...annotation, commentId: id, parentId: null, can_edit, can_delete }]
        : []),
      ...reply_annotations.map((reply) => ({
        ...reply.annotation,
        commentId: reply.reply_id,
        parentId: id,
        can_edit: reply.can_edit,
        can_delete: reply.can_delete,
      })),
    ])
  const findMark = (viewerId: string) => marks().find((mark) => mark.viewer_id === viewerId)
  const findDraft = (viewerId: string) => drafts.value.find((draft) => draft.viewerId === viewerId)

  /* ---------- Viewer ---------- */

  function capture(viewerId: string): CapturedAnnotation | null {
    const item = getViewer()?.annotationCollection?.find((a) => a.annotationId === viewerId)
    return item ? captureAnnotation(item) : null
  }

  function draw(items: DrawnAnnotation[]) {
    const viewer = getViewer()
    if (!viewer || items.length === 0) return
    const pageRotation = (pageIndex: number) =>
      (viewer.viewerBase.pageSize[pageIndex]?.rotation ?? 0) * 90
    viewer.importAnnotation(toViewerImport(items, pageRotation))
    for (const item of items) shown.set(item.viewer_id, item)
  }

  function erase(viewerId: string) {
    removing.add(viewerId)
    getViewer()?.annotation.deleteAnnotationById(viewerId)
    removing.delete(viewerId)
    shown.delete(viewerId)
  }

  /** Whether the viewer shows the annotation as stored, or as the user left it and is about to be stored. */
  function isShown(annotation: DrawnAnnotation): boolean {
    const id = annotation.viewer_id
    const old = shown.get(id)
    if (!old) return false
    if (saveTimers.has(id) || savingPlacement.has(id)) return true
    return old.can_edit === annotation.can_edit && placementKey(old) === placementKey(annotation)
  }

  /**
   * Brings the viewer in line with the stored annotations, once both they and the document are there.
   *
   * Other people's changes come at any time, and the viewer drops what the user has selected when it draws
   * or removes an annotation: changes wait until a drag ends, removals also until no text is selected, and
   * the selected annotation is selected again.
   *
   * @param isOwnAction The user asked for the change, so it doesn't wait.
   */
  function updateViewer(isOwnAction = false) {
    clearTimeout(drawTimer)
    const viewer = getViewer()
    if (!viewer || loading.value || !documentLoaded.value) return

    if (isPointerDown && !isOwnAction) {
      drawTimer = setTimeout(updateViewer, DRAW_RETRY_MS)
      return
    }

    const selected = viewer.selectedItems.annotations?.[0]
    const outdated = [...shown.keys()].filter((viewerId) => {
      const mark = findMark(viewerId)
      return !mark || !isShown(mark)
    })
    if (outdated.length > 0) {
      if (viewer.textSelectionModule?.isTextSelection && !isOwnAction) {
        drawTimer = setTimeout(updateViewer, DRAW_RETRY_MS)
      } else {
        outdated.forEach(erase)
      }
    }
    draw(marks().filter((mark) => !shown.has(mark.viewer_id) && !findDraft(mark.viewer_id)))

    const isStillThere = selected?.annotName && capture(selected.annotName)
    if (selected?.id && isStillThere && viewer.selectedItems.annotations?.length === 0) {
      isRestoringSelection = true
      viewer.select([selected.id], viewer.annotationSelectorSettings)
      isRestoringSelection = false
    }
  }

  /* ---------- API ---------- */

  /**
   * Loads the comments and updates the viewer. Calls made meanwhile share one more load, so a
   * burst of changes takes few requests, and the last one always counts.
   */
  function refresh(): Promise<void> {
    isStale = true
    refreshing ??= loadLatest().finally(() => {
      refreshing = null
      loading.value = false
      updateViewer()
    })
    return refreshing
  }

  async function loadLatest() {
    let latest: FileComment[] = []
    try {
      while (isStale) {
        isStale = false
        latest = await getComments(fileId)
      }
    } catch (e) {
      isStale = false
      error.value =
        isAxiosError(e) && e.response?.status === 404
          ? 'This file no longer exists or is no longer shared with you.'
          : `Could not load the comments: ${apiErrorMessage(e)}`
      return
    }
    error.value = ''
    comments.value = latest

    // What belonged to comments since deleted: a mark made for a reply to one is kept, for a new comment.
    const ids = new Set(latest.map((comment) => comment.id))
    for (const id of Object.keys(replyLists.value)) if (!ids.has(id)) delete replyLists.value[id]
    openReplies.value = openReplies.value.filter((id) => ids.has(id))
    for (const draft of drafts.value) {
      if (draft.parentId && !ids.has(draft.parentId)) draft.parentId = null
    }
  }

  /** A change made here: a list being loaded may not have it yet. */
  function markChanged() {
    if (refreshing) isStale = true
  }

  /** Puts a comment just saved in the list. */
  function add(comment: FileComment) {
    markChanged()
    comments.value = [...comments.value.filter((c) => c.id !== comment.id), comment]
    selectedId.value = comment.id
  }

  async function saveDraft(viewerId: string, body: string) {
    const draft = findDraft(viewerId)
    const annotation = capture(viewerId)
    if (!draft || !annotation || draft.saving) return
    draft.saving = true
    draft.error = ''
    try {
      const saved = await createComment(fileId, { body, annotation })
      add(saved)
      settleDraft(annotation, saved)
    } catch (e) {
      draft.error = `Could not save the comment: ${apiErrorMessage(e)}`
      draft.saving = false
    }
  }

  /** Turns a draft's mark into the one of the comment or reply just saved with it. */
  function settleDraft(annotation: CapturedAnnotation, saved: FileComment) {
    const viewerId = annotation.viewer_id
    // Removed from the document while it was being saved: it is drawn again.
    if (findDraft(viewerId)) {
      shown.set(viewerId, { ...annotation, ...saved.annotation, can_edit: saved.can_edit })
    }
    drafts.value = drafts.value.filter((d) => d.viewerId !== viewerId)
    // Moved or retyped while it was being saved.
    scheduleSave(viewerId)
  }

  function discardDraft(viewerId: string) {
    drafts.value = drafts.value.filter((d) => d.viewerId !== viewerId)
    erase(viewerId)
  }

  /** Saves where the user moved one of their annotations, or what they changed in it. */
  function scheduleSave(viewerId: string) {
    clearTimeout(saveTimers.get(viewerId))
    saveTimers.set(
      viewerId,
      setTimeout(() => savePlacement(viewerId), SAVE_DELAY_MS),
    )
  }

  async function savePlacement(viewerId: string) {
    saveTimers.delete(viewerId)
    const mark = findMark(viewerId)
    const current = capture(viewerId)
    if (!mark?.can_edit || !current) return
    if (placementKey(mark) === placementKey(current)) return
    savingPlacement.add(viewerId)
    try {
      const { page_index, bounds, text, style } = current
      const updated = await updateComment(fileId, mark.commentId, {
        annotation: { page_index, bounds, text, style },
      })
      // Unless it was deleted meanwhile.
      if (shown.has(viewerId) && updated.annotation) {
        shown.set(viewerId, { ...updated.annotation, can_edit: updated.can_edit })
      }
      replace(updated)
      error.value = ''
    } catch (e) {
      error.value = `Could not save the change to the annotation: ${apiErrorMessage(e)}`
    } finally {
      savingPlacement.delete(viewerId)
    }
  }

  /** Deletes a comment with its mark and everyone's replies, or a single reply with its mark. */
  async function confirmDelete(commentId: string) {
    const mark = marks().find((m) => m.commentId === commentId)
    const isComment = comments.value.some((comment) => comment.id === commentId)
    if (mark) clearTimeout(saveTimers.get(mark.viewer_id))
    try {
      await deleteComment(fileId, commentId)
    } catch (e) {
      error.value = `Could not delete the comment: ${apiErrorMessage(e)}`
      return
    } finally {
      deletingId.value = null
    }
    const parentId = Object.keys(replyLists.value).find((id) =>
      replyLists.value[id]?.items.some((reply) => reply.id === commentId),
    )
    await Promise.all([refresh(), !isComment && parentId && loadReplies(parentId)])
    updateViewer(true)
  }

  /** Puts a comment or reply just changed in place of its earlier version. */
  function replace(comment: FileComment) {
    const replaceIn = (list: FileComment[]) =>
      list.map((c) => (c.id === comment.id ? comment : c)).sort(byLastChange)
    if (comment.parent_id) {
      const replies = repliesTo(comment.parent_id)
      replies.items = replaceIn(replies.items)
      putReplyAnnotation(comment)
      // The ones being loaded may not have the change yet.
      if (replies.loading) loadReplies(comment.parent_id)
    } else {
      markChanged()
      comments.value = replaceIn(comments.value)
    }
  }

  /* ---------- Replies ---------- */

  function repliesTo(commentId: string): ReplyList {
    replyLists.value[commentId] ??= { items: [], shown: false, loading: false, error: '' }
    // Read again, for changes to it to be noticed.
    return replyLists.value[commentId]
  }

  const toReplyAnnotation = ({ id, annotation, can_edit, can_delete }: FileComment) =>
    annotation ? [{ reply_id: id, can_edit, can_delete, annotation }] : []

  /** Puts a reply's annotation, just saved, with the ones its comment came with. */
  function putReplyAnnotation(reply: FileComment) {
    markChanged()
    const comment = comments.value.find((c) => c.id === reply.parent_id)
    if (!comment) return
    comment.reply_annotations = [
      ...comment.reply_annotations.filter(({ reply_id }) => reply_id !== reply.id),
      ...toReplyAnnotation(reply),
    ]
  }

  /** Loads and shows the replies to a comment. */
  async function loadReplies(commentId: string) {
    const load = (lastReplyLoad.get(commentId) ?? 0) + 1
    const isLast = () => lastReplyLoad.get(commentId) === load
    lastReplyLoad.set(commentId, load)
    const replies = repliesTo(commentId)
    replies.loading = true
    replies.error = ''
    try {
      const items = await getReplies(fileId, commentId)
      if (!isLast()) return
      replies.items = items
      replies.shown = items.length > 0
      const comment = comments.value.find((c) => c.id === commentId)
      if (comment) {
        comment.reply_count = items.length
        comment.reply_annotations = items.flatMap(toReplyAnnotation)
      }
    } catch (e) {
      if (isLast()) replies.error = `Could not load the replies: ${apiErrorMessage(e)}`
    } finally {
      if (isLast()) {
        replies.loading = false
        updateViewer()
      }
    }
  }

  /** Hides the replies to a comment; their annotations stay in the document. */
  function hideReplies(commentId: string) {
    repliesTo(commentId).shown = false
  }

  /** Reloads the replies to a comment if they are shown; their number comes with the comment. */
  function reloadReplies(commentId: string) {
    const replies = replyLists.value[commentId]
    if (replies?.shown || replies?.loading) loadReplies(commentId)
  }

  /** The reply form of a comment was opened, or is being used. */
  function startReply(commentId: string) {
    openReplies.value = [...openReplies.value.filter((id) => id !== commentId), commentId]
  }

  /** The reply form of a comment was closed: a mark made for it goes too. */
  function endReply(commentId: string) {
    openReplies.value = openReplies.value.filter((id) => id !== commentId)
    const draft = drafts.value.find((d) => d.parentId === commentId)
    if (draft) discardDraft(draft.viewerId)
  }

  /** Saves a reply, with the mark made for it, if any. Throws when it cannot be saved. */
  async function saveReply(commentId: string, body: string) {
    const draft = drafts.value.find((d) => d.parentId === commentId)
    const annotation = (draft && capture(draft.viewerId)) ?? undefined
    if (draft) draft.saving = true
    try {
      const saved = await createComment(fileId, { body, parent_id: commentId, annotation })
      const replies = repliesTo(commentId)
      replies.items = [saved, ...replies.items.filter((reply) => reply.id !== saved.id)]
      replies.shown = true
      putReplyAnnotation(saved)
      selectedId.value = saved.id
      if (annotation) settleDraft(annotation, saved)
    } finally {
      if (draft) draft.saving = false
    }
    // Loaded too, to show the other replies (and any new ones) around it.
    await loadReplies(commentId)
  }

  /** Selects, in the panel, the comment or reply a mark is of, and shows the comment's replies, if any. */
  function reveal({ commentId, parentId }: Mark) {
    selectedId.value = commentId
    const comment = comments.value.find((c) => c.id === (parentId ?? commentId))
    if (!comment || comment.reply_count === 0) return
    const replies = repliesTo(comment.id)
    if (!replies.shown && !replies.loading) loadReplies(comment.id)
  }

  /** Selects a comment from the panel: the viewer scrolls to its annotation, if it has one. */
  function select(comment: FileComment) {
    selectedId.value = comment.id
    if (comment.annotation) {
      getViewer()?.annotation.selectAnnotation(comment.annotation.viewer_id)
    }
  }

  /* ---------- Viewer events ---------- */

  function onDocumentLoad() {
    documentLoaded.value = true
    updateViewer()
  }

  function onAnnotationAdd({ annotationId }: ViewerEvent) {
    if (findMark(annotationId) || findDraft(annotationId)) return
    // The viewer adds it to its collection after this event.
    setTimeout(() => {
      const annotation = capture(annotationId)
      if (!annotation) {
        erase(annotationId)
        return
      }
      let parentId = openReplies.value.at(-1) ?? null
      const earlier = parentId ? drafts.value.find((d) => d.parentId === parentId) : undefined
      // A reply has one mark: a new one takes the place of the one before.
      if (earlier?.saving) parentId = null
      else if (earlier) discardDraft(earlier.viewerId)
      drafts.value.push({
        viewerId: annotationId,
        parentId,
        subject: annotation.text,
        saving: false,
        error: '',
      })
      selectedId.value = annotationId
    })
  }

  function onAnnotationChange({ annotationId }: ViewerEvent) {
    setTimeout(() => {
      const draft = findDraft(annotationId)
      if (draft) draft.subject = capture(annotationId)?.text ?? draft.subject
      else if (findMark(annotationId)) scheduleSave(annotationId)
    })
  }

  /**
   * Removed with the viewer's own Delete: a saved annotation comes back, until the user confirms when it is
   * theirs to delete.
   */
  function onAnnotationRemove({ annotationId }: ViewerEvent) {
    if (removing.has(annotationId)) return
    drafts.value = drafts.value.filter((draft) => draft.viewerId !== annotationId)
    const mark = findMark(annotationId)
    if (!mark) return
    setTimeout(() => draw([mark]))
    reveal(mark)
    if (mark.can_delete) deletingId.value = mark.commentId
  }

  function onAnnotationSelect({ annotationId }: ViewerEvent) {
    // The viewer selects an annotation to remove it.
    if (removing.has(annotationId) || isRestoringSelection) return
    const mark = findMark(annotationId)
    if (mark) selectedId.value = mark.commentId
    else if (findDraft(annotationId)) selectedId.value = annotationId
  }

  /**
   * A click on a mark shows its comment's replies. Selecting one is not enough to go by: the viewer has no event
   * for a click on the selected mark, and marks are also selected from the panel.
   */
  function onPageClick({ x, y, pageNumber }: PageClickEvent) {
    const isClicked = (mark: Mark) =>
      mark.page_index === pageNumber - 1 &&
      mark.bounds.some((b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height)
    // The viewer may only select it after this event.
    setTimeout(() => {
      const clicked = marks().filter(isClicked)
      const mark = clicked.find(({ commentId }) => commentId === selectedId.value) ?? clicked.at(-1)
      if (mark) reveal(mark)
    })
  }

  /** Undo would change the viewer without an event, leaving it out of step with what is saved. */
  function blockUndo(event: KeyboardEvent) {
    const isTyping = (event.target as HTMLElement | null)?.closest('input, textarea')
    if ((event.ctrlKey || event.metaKey) && /^[zy]$/i.test(event.key) && !isTyping) {
      event.stopImmediatePropagation()
      event.preventDefault()
    }
  }

  /* ---------- Live updates ---------- */

  const auth = useAuthStore()
  /** The private channel listened on while the file is open; the uploads store keeps it subscribed. */
  let channelName: string | null = null
  let stopConnectionWatch: (() => void) | null = null

  function onCommentChanged(event: CommentChangedEvent) {
    if (event.file_id !== fileId) return
    if (event.parent_id) reloadReplies(event.parent_id)
    refresh()
  }

  function onShareChanged(event: ShareChangedEvent) {
    if (event.file_id === fileId) refresh()
  }

  function listen() {
    const echo = getEcho()
    if (!echo || !auth.userId) return
    channelName = `users.${auth.userId}`
    echo
      .private(channelName)
      .listen(COMMENT_EVENT, onCommentChanged)
      .listen(SHARE_EVENT, onShareChanged)

    // Changes broadcast while the connection was down are lost: load what they were.
    let wasDisconnected = false
    stopConnectionWatch = echo.connector.onConnectionChange((status) => {
      if (status !== 'connected') {
        wasDisconnected = true
      } else if (wasDisconnected) {
        wasDisconnected = false
        Object.keys(replyLists.value).forEach(reloadReplies)
        refresh()
      }
    })
  }

  function stopListening() {
    stopConnectionWatch?.()
    // Stops only this page's listeners; leaving the channel would also cut off upload results.
    if (channelName) {
      getEcho()
        ?.private(channelName)
        .stopListening(COMMENT_EVENT, onCommentChanged)
        .stopListening(SHARE_EVENT, onShareChanged)
    }
    channelName = null
  }

  const onPointerDown = () => (isPointerDown = true)
  const onPointerUp = () => (isPointerDown = false)

  onMounted(() => {
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerUp, true)
    window.addEventListener('keydown', blockUndo, true)
    listen()
    refresh()
  })
  onBeforeUnmount(() => {
    stopListening()
    clearTimeout(drawTimer)
    window.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('pointerup', onPointerUp, true)
    window.removeEventListener('pointercancel', onPointerUp, true)
    window.removeEventListener('keydown', blockUndo, true)
    // Leaving the page must not lose a change that is still waiting to be saved.
    saveTimers.forEach((timer, viewerId) => {
      clearTimeout(timer)
      savePlacement(viewerId)
    })
  })

  return {
    comments: sortedComments,
    drafts,
    loading,
    error,
    selectedId,
    deletingId,
    replyLists,
    add,
    replace,
    select,
    saveDraft,
    discardDraft,
    confirmDelete,
    loadReplies,
    hideReplies,
    startReply,
    endReply,
    saveReply,
    onDocumentLoad,
    onAnnotationAdd,
    onAnnotationChange,
    onAnnotationRemove,
    onAnnotationSelect,
    onPageClick,
  }
}
