/** Lower-cased extension of a file name or path, without the dot. */
export function extensionOf(name: string | null | undefined): string | undefined {
  return name?.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()
}

/** The name without its extension. */
export function withoutExtension(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, '')
}

/**
 * The Syncfusion servers pick a parser from the uploaded file name's extension. Cloudinary keeps it
 * in a raw file's public ID, which the signed link carries; the displayed name may not have it.
 */
export function nameWithExtension(name: string, signedUrl: string, fallback: string): string {
  const publicId = new URL(signedUrl).searchParams.get('public_id')
  const extension = extensionOf(publicId) ?? extensionOf(name) ?? fallback
  return extensionOf(name) === extension ? name : `${name}.${extension}`
}
