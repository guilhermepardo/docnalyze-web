/** Lower-cased extension of a file name or path, without the dot. */
export function extensionOf(name: string | null | undefined): string | undefined {
  return name?.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()
}

/** The name without its extension. */
export function withoutExtension(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, '')
}

/** What kind of document a file is, which decides how it is shown. */
export type FileType = 'pdf' | 'word' | 'excel'

const FILE_TYPES: Record<string, FileType> = {
  pdf: 'pdf',
  doc: 'word',
  docx: 'word',
  xls: 'excel',
  xlsx: 'excel',
}

/**
 * Cloudinary stores PDFs as images, with a `format` and no extension in the public ID, and Word /
 * Excel files as `raw`, with no `format` and the extension kept in the public ID. The file name is
 * the last resort. Unknown types count as PDF, the only other type uploads allow.
 */
export function fileTypeOf(file: {
  format: string | null
  public_id: string
  original_filename: string
}): FileType {
  const extension =
    file.format ?? extensionOf(file.public_id) ?? extensionOf(file.original_filename)
  return FILE_TYPES[extension ?? ''] ?? 'pdf'
}
