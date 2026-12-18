import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { ImagePart, TextPart } from 'ai'

import { wrapUntrusted } from './context.js'
import { loadIgnoreRules, resolveInRoot, toRelative } from './paths.js'
import { redactSecrets } from './redact.js'

/**
 * Terminal input helpers (UX-2 `/` and `@`, UX-3 image paste — minimal Phase 1).
 *
 * The terminal is a plain text input, so these features are built on small,
 * testable parsers:
 *   - `/` at the start of a line suggests and parses slash commands.
 *   - `@` at the start of a word suggests project files; on submit, `@path`
 *     tokens attach the file's content (wrapped as untrusted data).
 *   - Pasted image paths and `data:image/...;base64,...` URIs are detected and
 *     attached as real image parts for vision-capable models.
 *
 * Image bytes are kept only in memory for the model call; the terminal
 * transcript and session log only ever see a path or `[pasted image]`.
 */

export interface SlashCommandInfo {
  name: string
  description: string
  usage?: string
}

export const SLASH_COMMANDS: readonly SlashCommandInfo[] = [
  { name: 'help', description: 'List available commands' },
  { name: 'clear', description: 'Clear the conversation view' },
  { name: 'mode', description: 'Switch between PLAN and BUILD', usage: '/mode plan|build' },
  {
    name: 'model',
    description: 'List or switch a role model for this session',
    usage: '/model [role provider/model]',
  },
  { name: 'resume', description: 'List or restore a saved session', usage: '/resume [id|last]' },
  { name: 'fork', description: 'Fork the current session', usage: '/fork [title]' },
  { name: 'rename', description: 'Rename the current session', usage: '/rename <title>' },
  { name: 'export', description: 'Export the session as Markdown', usage: '/export [path]' },
  { name: 'context', description: 'Show estimated context-window usage' },
  { name: 'undo', description: 'Restore the last file checkpoint' },
  { name: 'history', description: 'List file checkpoints' },
  {
    name: 'rewind',
    description: 'Rewind code, conversation or both',
    usage: '/rewind code|conversation|both',
  },
  { name: 'compact', description: 'Summarize older conversation turns', usage: '/compact [focus]' },
  { name: 'cost', description: 'Show token usage and estimated cost' },
  { name: 'status', description: 'Show mode, roles, session and usage status' },
  { name: 'doctor', description: 'Check configuration, providers and API keys' },
  { name: 'init', description: 'Create the project IDRIX.md memory file' },
  { name: 'quit', description: 'Exit Idrix' },
]

export interface ParsedSlashCommand {
  name: string
  args: string
}

/** Parse a slash command line. Returns undefined when the text is not a command. */
export function parseSlashCommand(text: string): ParsedSlashCommand | undefined {
  const trimmed = text.trim()
  if (!trimmed.startsWith('/')) return undefined
  const match = /^\/([A-Za-z][\w-]*)(?:\s+([\s\S]*))?$/.exec(trimmed)
  if (!match) return undefined
  return {
    name: match[1]!.toLowerCase(),
    args: (match[2] ?? '').trim(),
  }
}

/** Suggestions shown while the user is typing a slash command. */
export function slashSuggestions(text: string): SlashCommandInfo[] {
  if (!text.startsWith('/') || /\s/.test(text)) return []
  const query = text.slice(1).toLowerCase()
  return SLASH_COMMANDS.filter((c) => c.name.startsWith(query))
}

export interface MentionAtEnd {
  /** Text typed after `@` (may be empty). */
  query: string
  /** Index of the `@` in the input. */
  start: number
}

/** Find an active `@` mention being typed at the end of the input. */
export function activeMention(text: string): MentionAtEnd | undefined {
  const match = /(^|\s)@([^\s@]*)$/.exec(text)
  if (!match) return undefined
  return {
    query: match[2] ?? '',
    start: match.index + match[1]!.length,
  }
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', '.idrix'])

/** List project files matching a `@` mention query (relative, forward slashes). */
export function listMentionSuggestions(root: string, query: string, limit = 8): string[] {
  const results: string[] = []
  const rules = loadIgnoreRules(root)
  const lower = query.toLowerCase()
  let scanned = 0
  const maxScanned = 5000

  function walk(dir: string): void {
    if (results.length >= limit || scanned >= maxScanned) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (results.length >= limit || scanned >= maxScanned) return
      const full = join(dir, entry.name)
      const rel = toRelative(root, full)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        if (rules.matches(rel, true)) continue
        walk(full)
      } else if (entry.isFile()) {
        scanned++
        if (rules.matches(rel, false)) continue
        if (lower === '' || rel.toLowerCase().includes(lower)) results.push(rel)
      }
    }
  }

  walk(root)
  return results.sort((a, b) => a.localeCompare(b))
}

export interface ImageAttachment {
  kind: 'path' | 'data-url'
  /** Relative path for files; `pasted image (<mime>)` for data URLs. */
  value: string
  /** e.g. `image/png`. */
  mediaType: string
  /** Image bytes for the model call only — never logged or stored in sessions. */
  data: Uint8Array
}

export interface PreparedMessage {
  /** Text shown in the transcript (data URLs become `[pasted image]`). */
  displayText: string
  /** Text sent to the model (expanded mentions + attachment notes). */
  modelText: string
  /** Relative paths of files attached via `@`. */
  attachedFiles: string[]
  /** Image attachments detected from pasted paths or data URLs. */
  images: ImageAttachment[]
  /** `@` mentions that did not resolve to a readable project file. */
  missingMentions: string[]
}

/** Content for a user message: plain text, or text + image parts for vision models. */
export type UserMessageContent = string | Array<TextPart | ImagePart>

/** Build the AI SDK user content for a prepared message. */
export function toUserMessageContent(prepared: PreparedMessage): UserMessageContent {
  if (prepared.images.length === 0) return prepared.modelText
  return [
    { type: 'text', text: prepared.modelText },
    ...prepared.images.map((image) => ({
      type: 'image' as const,
      image: image.data,
      mediaType: image.mediaType,
    })),
  ]
}

/**
 * CTX-2 — append dynamic per-turn context (e.g. the current task list) to the
 * newest user message, at the end of the prompt. The system prompt and earlier
 * turns stay byte-identical so providers can reuse their prompt cache.
 */
export function appendTurnContext(
  content: UserMessageContent,
  dynamicContext: string | undefined,
): UserMessageContent {
  if (dynamicContext === undefined || dynamicContext.trim() === '') return content
  if (typeof content === 'string') return `${content}\n\n${dynamicContext}`
  let appended = false
  const parts = content.map((part) => {
    if (!appended && part.type === 'text') {
      appended = true
      return { ...part, text: `${part.text}\n\n${dynamicContext}` }
    }
    return part
  })
  if (!appended) parts.push({ type: 'text', text: dynamicContext })
  return parts
}

const IMAGE_MEDIA_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
}

const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp)$/i
const DATA_URL_RE = /data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)/gi
const MAX_ATTACHMENT_CHARS = 20_000
const MAX_IMAGE_BYTES = 10 * 1024 * 1024

function mediaTypeFor(file: string): string | undefined {
  return IMAGE_MEDIA_TYPES[extname(file).toLowerCase()]
}

/** Read an image inside the project root, or undefined if unavailable. */
function readImageInRoot(root: string, token: string): ImageAttachment | undefined {
  let abs: string
  try {
    abs = resolveInRoot(root, token)
  } catch {
    return undefined
  }
  if (!existsSync(abs)) return undefined
  const mediaType = mediaTypeFor(abs)
  if (!mediaType) return undefined
  try {
    const data = readFileSync(abs)
    if (data.byteLength === 0 || data.byteLength > MAX_IMAGE_BYTES) return undefined
    return {
      kind: 'path',
      value: toRelative(root, abs) || token,
      mediaType,
      data: new Uint8Array(data),
    }
  } catch {
    return undefined
  }
}

/**
 * Turn raw input into the transcript + model message:
 * `@path` mentions are expanded (as untrusted data), image paths / data URLs
 * are attached as image parts, and images are never read from outside root.
 */
export function prepareUserMessage(input: string, root: string): PreparedMessage {
  let text = input
  const images: ImageAttachment[] = []

  // 1. Image paste: data URLs are huge — never send base64 as prompt text.
  text = text.replace(DATA_URL_RE, (_whole, subtype: string, base64: string) => {
    const normalized = subtype.toLowerCase() === 'jpg' ? 'jpeg' : subtype.toLowerCase()
    const mediaType = `image/${normalized}`
    const data = Buffer.from(base64, 'base64')
    if (data.byteLength > 0 && data.byteLength <= MAX_IMAGE_BYTES) {
      images.push({
        kind: 'data-url',
        value: `pasted image (${mediaType})`,
        mediaType,
        data: new Uint8Array(data),
      })
    }
    return '[pasted image]'
  })

  // 2. Image paste: paths to existing image files inside the project root.
  const pathRe = /(?:^|\s)(?:"([^"]+)"|'([^']+)'|([^\s"'<>]+))/g
  let match: RegExpExecArray | null
  while ((match = pathRe.exec(text)) !== null) {
    const token = match[1] ?? match[2] ?? match[3] ?? ''
    if (!token || token.startsWith('@') || !IMAGE_EXT.test(token)) continue
    const attachment = readImageInRoot(root, token)
    if (attachment) images.push(attachment)
  }

  // 3. `@path` mentions: attach file contents as untrusted data, or images.
  const attachedFiles: string[] = []
  const missingMentions: string[] = []
  const attachmentBlocks: string[] = []
  const mentionRe = /(^|\s)@([^\s@]+)/g
  text = text.replace(mentionRe, (whole, _lead: string, rawToken: string) => {
    // Trailing sentence punctuation is not part of the path.
    const token = rawToken.replace(/[.,;:!?)\]]+$/, '')
    if (token === '') return whole
    let abs: string
    try {
      abs = resolveInRoot(root, token)
    } catch {
      missingMentions.push(token)
      return whole
    }
    if (!existsSync(abs)) {
      missingMentions.push(token)
      return whole
    }
    try {
      const rules = loadIgnoreRules(root)
      const rel = toRelative(root, abs)
      if (rel !== '' && rules.matches(rel, false)) {
        missingMentions.push(token)
        return whole
      }
      // An @mention of an image attaches it as an image, never as raw bytes.
      if (IMAGE_EXT.test(rel)) {
        const attachment = readImageInRoot(root, token)
        if (attachment) images.push(attachment)
        else missingMentions.push(token)
        return whole
      }
      const content = readFileSync(abs, 'utf8')
      const truncated =
        content.length > MAX_ATTACHMENT_CHARS
          ? `${content.slice(0, MAX_ATTACHMENT_CHARS)}\n… (truncated)`
          : content
      attachedFiles.push(rel || token)
      attachmentBlocks.push(wrapUntrusted(redactSecrets(truncated), `file ${rel || token}`))
    } catch {
      missingMentions.push(token)
      return whole
    }
    return whole
  })

  const uniqueImages = images.filter(
    (image, i) =>
      images.findIndex((other) => other.kind === image.kind && other.value === image.value) === i,
  )

  let modelText = text
  for (const block of attachmentBlocks) {
    modelText += `\n\n${block}`
  }
  for (const image of uniqueImages) {
    modelText += `\n\n[Image attached: ${image.value}]`
  }

  return {
    displayText: text,
    modelText,
    attachedFiles,
    images: uniqueImages,
    missingMentions,
  }
}
