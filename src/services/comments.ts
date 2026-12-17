import http from '@/utils/http'
import type { PersonName } from '@/utils/userNames'

export type AnnotationType = 'highlight' | 'underline' | 'strikethrough' | 'text_box'

/** In pixels at 100% zoom, from the top left of the page as shown. Text marks have about one per word. */
export type AnnotationBounds = { x: number; y: number; width: number; height: number }

export type AnnotationStyle = {
  color?: string
  opacity?: number
  rotation?: number
  font_size?: number
  font_family?: string
  font_color?: string
  fill_color?: string
  border_color?: string
  border_width?: number
  text_align?: string
}

/** Where an annotation is and what it looks like. */
export type AnnotationPlacement = {
  /** Starts at 0. */
  page_index: number
  bounds: AnnotationBounds[]
  /** The marked text, or the text box's content: the subject of its comment. */
  text: string
  style: AnnotationStyle
}

export type CapturedAnnotation = AnnotationPlacement & {
  /** The ID the PDF viewer knows the annotation by. */
  viewer_id: string
  type: AnnotationType
}

export type FileAnnotation = CapturedAnnotation & { id: string }

export type CommentAuthor = PersonName & { id: string }

/** A reply's annotation, listed with the comment so that it is in the document before the replies are loaded. */
export type ReplyAnnotation = {
  reply_id: string
  can_edit: boolean
  can_delete: boolean
  annotation: FileAnnotation
}

export type FileComment = {
  id: string
  file_id: string
  /** The comment it replies to; null for a main comment. */
  parent_id: string | null
  author: CommentAuthor
  body: string
  created_at: string
  edited_at: string | null
  /** Only the author changes a comment and its annotation. */
  can_edit: boolean
  can_delete: boolean
  /** The part of the file it is about; null when it has no mark in the document. */
  annotation: FileAnnotation | null
  reply_count: number
  reply_annotations: ReplyAnnotation[]
}

/** Orders comments or replies as the API does: last written or edited first. */
export function byLastChange(a: FileComment, b: FileComment): number {
  const changedAt = (comment: FileComment) => comment.edited_at ?? comment.created_at
  return changedAt(b).localeCompare(changedAt(a)) || b.id.localeCompare(a.id)
}

/** The file's main comments, with every annotation but no replies, last written or edited first, for anyone who can open it. */
export async function getComments(fileId: string): Promise<FileComment[]> {
  const { data } = await http.get<{ comments: FileComment[] }>(`/files/${fileId}/comments`)
  return data.comments
}

/** The replies to a main comment, last written or edited first. */
export async function getReplies(fileId: string, commentId: string): Promise<FileComment[]> {
  const { data } = await http.get<{ comments: FileComment[] }>(`/files/${fileId}/comments`, {
    params: { parent_id: commentId },
  })
  return data.comments
}

/** Adds a comment, or a reply when it has a `parent_id`, on the part of the file its annotation marks, if any. */
export async function createComment(
  fileId: string,
  comment: { body: string; annotation?: CapturedAnnotation; parent_id?: string },
): Promise<FileComment> {
  const { data } = await http.post<{ comment: FileComment }>(`/files/${fileId}/comments`, comment)
  return data.comment
}

/** Changes what one of the user's comments or replies says, or its annotation. */
export async function updateComment(
  fileId: string,
  commentId: string,
  changes: { body?: string; annotation?: AnnotationPlacement },
): Promise<FileComment> {
  const { data } = await http.patch<{ comment: FileComment }>(
    `/files/${fileId}/comments/${commentId}`,
    changes,
  )
  return data.comment
}

/** Deletes a comment with its annotation and everyone's replies, or a single reply. */
export async function deleteComment(fileId: string, commentId: string): Promise<void> {
  await http.delete(`/files/${fileId}/comments/${commentId}`)
}
