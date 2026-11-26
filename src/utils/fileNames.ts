/** Lower-cased extension of a file name or path, without the dot. */
export function extensionOf(name: string | null | undefined): string | undefined {
  return name?.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()
}

/** The name without its extension. */
export function withoutExtension(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, '')
}
