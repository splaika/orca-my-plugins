/**
 * What a note is read into: the segments the panel draws, and the pieces they are made of.
 *
 * No imports but the files beside it: the panel loads it, and panels cannot reach Node.
 *
 * @module
 */

export type CalloutTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

export type HeadingLevel = 1 | 2 | 3 | 4

/** How an HTML block (`<div align="center">`) lines up what it holds; left when unset. */
export type Align = 'center' | 'right'

export type Segment =
  /** `images`: the vault images it shows, which the panel points at their copies in the plugin. */
  | { kind: 'markdown'; text: string; images?: InlineImage[]; align?: Align }
  /** `icon`: a vault image before the text, as READMEs open (`# <img src="icon.png"> Name`). */
  | { kind: 'heading'; level: HeadingLevel; text: string; markdown: string; icon?: string; align?: Align }
  | { kind: 'callout'; tone: CalloutTone; title: string; text: string }
  /** An image on a line of its own: `target` is a file name or a vault path, for the worker. */
  | { kind: 'image'; target: string; alt: string; width?: number; align?: Align }
  /** Links to files on lines of their own, which the panel draws as rows that open them. */
  | { kind: 'files'; items: NoteLink[] }
  /**
   * A paragraph that links to notes or files, as runs the panel draws itself: Orca's Markdown
   * opens web addresses only, so a link to a note in it would be text that does nothing.
   */
  | { kind: 'rich'; runs: Inline[] }
  /** A list with such links in it, each item as runs; `marker` is its bullet or its number. */
  | { kind: 'list'; items: ListLine[] }
  /** README badges on lines of their own, web images the worker draws from their addresses. */
  | { kind: 'badges'; items: BadgeImage[]; align?: Align }
  /** A ```mermaid block: `code` for the worker to draw, `markdown` the block as written, shown when it cannot. */
  | { kind: 'diagram'; code: string; markdown: string }
  /** Task lines in a row, which the panel draws itself: Orca's Markdown adds a bullet to each. */
  | { kind: 'tasks'; items: Task[] }

/** Obsidian's task statuses: `[ ]`, `[x]`, `[-]` and `[/]`; any other mark is still to do. */
export type TaskStatus = 'todo' | 'done' | 'cancelled' | 'doing'

/**
 * An image inside Markdown text, as written in `src`: a vault image (`target` its vault path),
 * or a web image (the panel leaves it out: Orca shows none).
 */
export type InlineImage = { src: string; alt: string; target?: string }

/** A badge: a web image on a line of badges. */
export type BadgeImage = { alt: string; url: string }

/** A piece of a line of text: plain, bold or code text, or a link to the web, a note or a file. */
export type Inline =
  | { kind: 'text'; text: string; bold?: boolean; code?: boolean }
  | { kind: 'link'; text: string; href: string }
  /** `target`: what the worker resolves, a wikilink's target or a vault path. */
  | { kind: 'note'; text: string; target: string }
  | { kind: 'file'; text: string; target: string }

/** A list item: how deep it is nested (0 at the left), its bullet or number, and its text. */
export type ListLine = { level: number; marker: string; runs: Inline[] }

/** A task line: how deep it is nested (0 at the left), its status and its text as Markdown. */
export type Task = { level: number; status: TaskStatus; text: string }

/** A note the text links to: what the button reads and the target the worker resolves. */
export type NoteLink = { label: string; target: string }

/** A front matter property: `value` as the panel lists it, lists joined with commas; `values` one by one. */
export type Property = {
  label: string
  value: string
  values: string[]
  /** Set when every value links to a file other than a note (`attachments: "[[plan.docx]]"`): the panel draws them as rows that open them. */
  files?: NoteLink[]
}

/** A folder on the way to a note: its name and its vault path. */
export type Crumb = { label: string; path: string }
