/**
 * File names and vault paths, as a note writes them.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */

/** The image files the panel shows in a note, by extension. */
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']

export function isImageName(name: string): boolean {
  const extension = (name.split('.').pop() || '').toLowerCase()
  return name.includes('.') && IMAGE_EXTENSIONS.includes(extension)
}

export function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** The vault path a relative Markdown link from `from` leads to; `/` starts at the vault root. */
export function joinNotePath(from: string, address: string): string {
  const parts = address.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const part of address.replace(/^\/+/, '').split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

/** A file name with an extension other than `.md`, such as `hours.json`: a file, not a note. */
export function isAttachmentName(name: string): boolean {
  const extension = /\.([a-z][a-z0-9]{0,4})$/i.exec(name)
  return extension !== null && extension[1].toLowerCase() !== 'md'
}

export function noteTitleOf(path: string): string {
  return (path.split('/').pop() || path).replace(/\.md$/i, '')
}
