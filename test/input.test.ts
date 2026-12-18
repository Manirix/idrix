import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  activeMention,
  listMentionSuggestions,
  parseSlashCommand,
  prepareUserMessage,
  slashSuggestions,
  toUserMessageContent,
} from '../src/core/input.js'
import { UNTRUSTED_OPEN } from '../src/core/context.js'
import { runToolAgent } from '../src/agents/toolAgent.js'
import { MockLanguageModel } from './mock-provider.js'

describe('slash commands (UX-2)', () => {
  it('parses /help and /mode plan', () => {
    expect(parseSlashCommand('/help')).toEqual({ name: 'help', args: '' })
    expect(parseSlashCommand('  /mode   plan ')).toEqual({ name: 'mode', args: 'plan' })
    expect(parseSlashCommand('/compact focus on auth')).toEqual({
      name: 'compact',
      args: 'focus on auth',
    })
    expect(parseSlashCommand('/resume last')).toEqual({ name: 'resume', args: 'last' })
    expect(parseSlashCommand('hello /help')).toBeUndefined()
    expect(parseSlashCommand('/')).toBeUndefined()
  })

  it('suggests commands while typing', () => {
    expect(slashSuggestions('/').map((c) => c.name)).toEqual([
      'help',
      'clear',
      'mode',
      'model',
      'resume',
      'fork',
      'rename',
      'export',
      'context',
      'undo',
      'history',
      'rewind',
      'compact',
      'cost',
      'status',
      'doctor',
      'init',
      'quit',
    ])
    expect(slashSuggestions('/mo').map((c) => c.name)).toEqual(['mode', 'model'])
    expect(slashSuggestions('/re').map((c) => c.name)).toEqual(['resume', 'rename', 'rewind'])
    expect(slashSuggestions('/mode plan')).toEqual([])
    expect(slashSuggestions('not a command')).toEqual([])
  })
})

describe('@ file mentions (UX-2)', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'idrix-input-'))
    mkdirSync(join(root, 'src'), { recursive: true })
    mkdirSync(join(root, 'node_modules'), { recursive: true })
    writeFileSync(join(root, 'a.txt'), 'alpha content', 'utf8')
    writeFileSync(join(root, 'src', 'b.ts'), 'export const b = 1', 'utf8')
    writeFileSync(join(root, 'src', 'c.ts'), 'export const c = 2', 'utf8')
    writeFileSync(join(root, 'node_modules', 'dep.js'), 'ignored', 'utf8')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('finds an active mention at the end of the input', () => {
    expect(activeMention('look at @src')).toEqual({ query: 'src', start: 8 })
    expect(activeMention('@')).toEqual({ query: '', start: 0 })
    expect(activeMention('email@example.com')).toBeUndefined()
    expect(activeMention('@a.txt done')).toBeUndefined()
  })

  it('lists project files and ignores node_modules', () => {
    const all = listMentionSuggestions(root, '')
    expect(all).toContain('a.txt')
    expect(all).toContain('src/b.ts')
    expect(all.some((f) => f.includes('node_modules'))).toBe(false)

    const filtered = listMentionSuggestions(root, 'b.ts')
    expect(filtered).toEqual(['src/b.ts'])
  })

  it('expands @mentions as untrusted data', () => {
    const prepared = prepareUserMessage('summarize @a.txt please', root)

    expect(prepared.displayText).toBe('summarize @a.txt please')
    expect(prepared.attachedFiles).toEqual(['a.txt'])
    expect(prepared.missingMentions).toEqual([])
    expect(prepared.modelText).toContain('alpha content')
    expect(prepared.modelText).toContain(UNTRUSTED_OPEN)
    expect(prepared.modelText).toContain('@a.txt')
  })

  it('records missing or escaping mentions without attaching anything', () => {
    const prepared = prepareUserMessage('see @nope.txt and @../secret.txt', root)

    expect(prepared.attachedFiles).toEqual([])
    expect(prepared.missingMentions).toEqual(['nope.txt', '../secret.txt'])
    expect(prepared.modelText).not.toContain(UNTRUSTED_OPEN)
  })

  it('redacts secrets in attached file content', () => {
    writeFileSync(join(root, 'env.txt'), 'secret = "supersecretvalue123"\n', 'utf8')
    const prepared = prepareUserMessage('read @env.txt', root)
    expect(prepared.modelText).not.toContain('supersecretvalue123')
    expect(prepared.modelText).toContain('[REDACTED]')
  })
})

describe('image paste (UX-3 minimal)', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'idrix-img-'))
    writeFileSync(join(root, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    writeFileSync(join(root, 'my image.jpg'), Buffer.from([0xff, 0xd8, 0xff]))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('attaches an existing image path instead of treating it as text', () => {
    const prepared = prepareUserMessage('describe shot.png please', root)
    expect(prepared.images).toHaveLength(1)
    expect(prepared.images[0]).toMatchObject({
      kind: 'path',
      value: 'shot.png',
      mediaType: 'image/png',
    })
    expect(prepared.images[0]?.data.byteLength).toBe(4)
    expect(prepared.modelText).toContain('[Image attached: shot.png]')
    expect(prepared.attachedFiles).toEqual([])
  })

  it('supports quoted image paths with spaces', () => {
    const prepared = prepareUserMessage('look at "my image.jpg"', root)
    expect(prepared.images).toHaveLength(1)
    expect(prepared.images[0]?.value).toBe('my image.jpg')
    expect(prepared.images[0]?.mediaType).toBe('image/jpeg')
  })

  it('attaches images referenced with @', () => {
    const prepared = prepareUserMessage('what is in @shot.png?', root)
    expect(prepared.images).toHaveLength(1)
    expect(prepared.images[0]?.value).toBe('shot.png')
    expect(prepared.attachedFiles).toEqual([])
  })

  it('detects pasted data URLs and never sends base64 as prompt text', () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgo='
    const prepared = prepareUserMessage(`what is this? ${dataUrl}`, root)

    expect(prepared.images).toHaveLength(1)
    expect(prepared.images[0]).toMatchObject({
      kind: 'data-url',
      mediaType: 'image/png',
      value: 'pasted image (image/png)',
    })
    expect(prepared.images[0]?.data.byteLength).toBeGreaterThan(0)
    expect(prepared.displayText).toBe('what is this? [pasted image]')
    expect(prepared.modelText).not.toContain('iVBORw0KGgo=')
    expect(prepared.modelText).toContain('[Image attached: pasted image (image/png)]')
  })

  it('ignores non-image files and missing image paths', () => {
    const prepared = prepareUserMessage('missing.png and note.txt', root)
    expect(prepared.images).toEqual([])
    expect(prepared.displayText).toBe('missing.png and note.txt')
  })

  it('refuses image paths outside the project root', () => {
    const prepared = prepareUserMessage('@../outside.png', root)
    expect(prepared.images).toEqual([])
    expect(prepared.missingMentions).toEqual(['../outside.png'])
  })

  it('forwards image parts to the model as image content', async () => {
    const prepared = prepareUserMessage('describe shot.png', root)
    const model = new MockLanguageModel([{ type: 'text', text: 'A tiny PNG.' }])
    const messages = [{ role: 'user' as const, content: toUserMessageContent(prepared) }]

    const result = await runToolAgent({
      model,
      root,
      mode: 'build',
      messages,
      maxSteps: 2,
      permissionConfig: { rules: { allow: [], ask: [], deny: [] } },
    })

    expect(result.text).toBe('A tiny PNG.')
    const prompt = model.calls[0]?.prompt ?? []
    const userMessage = prompt.find((m) => m.role === 'user')
    expect(userMessage).toBeDefined()
    const parts = Array.isArray(userMessage?.content) ? userMessage.content : []
    const filePart = parts.find((p) => p.type === 'file')
    expect(filePart).toBeDefined()
    expect(filePart).toMatchObject({ type: 'file', mediaType: 'image/png' })
    const textPart = parts.find((p) => p.type === 'text')
    expect(textPart).toMatchObject({
      type: 'text',
      text: expect.stringContaining('[Image attached: shot.png]'),
    })
  })
})
