import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelMessage } from 'ai'

import { MockLanguageModel } from './mock-provider.js'
import { runToolAgent } from '../src/agents/toolAgent.js'
import { toolResultToText } from '../src/tools/index.js'

/**
 * Phase 1 acceptance test (IMPLEMENTATION_PLAN.md §4):
 * "Create hello.ts that prints hi and run it" works end to end.
 *
 * Uses the mock provider — no network, no API key, no cost. The permission
 * engine and the tool agent run for real, and the test plays the user
 * approving each prompt.
 */
describe('acceptance: create hello.ts that prints hi and run it', () => {
  it('writes hello.ts, runs it, and reports the output', async () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-p1-'))
    try {
      const model = new MockLanguageModel([
        {
          type: 'tool',
          toolName: 'write_file',
          input: { path: 'hello.ts', content: 'console.log("hi")\n' },
        },
        {
          type: 'tool',
          toolName: 'bash',
          input: { command: 'node hello.ts' },
        },
        { type: 'text', text: 'hello.ts prints hi.' },
      ])

      const messages: ModelMessage[] = [
        { role: 'user', content: 'Create hello.ts that prints hi and run it' },
      ]
      const asked: string[] = []

      const result = await runToolAgent({
        model,
        root,
        mode: 'build',
        messages,
        maxSteps: 8,
        permissionConfig: { rules: { allow: [], ask: [], deny: [] } },
        askPermission: (request) => {
          asked.push(request.tool)
          return 'yes'
        },
      })

      expect(result.text).toBe('hello.ts prints hi.')
      expect(result.steps).toBe(3)
      expect(asked).toEqual(['write_file', 'bash'])
      expect(result.hadDenial).toBe(false)

      // The file was created with the requested content.
      expect(readFileSync(join(root, 'hello.ts'), 'utf8')).toBe('console.log("hi")\n')

      // bash ran it and captured stdout + exit code.
      const bashOutcome = result.outcomes.find((o) => o.toolName === 'bash')
      expect(bashOutcome).toBeDefined()
      const bashText = toolResultToText(bashOutcome!.result)
      expect(bashText).toContain('hi')
      expect(bashText).toContain('exit code 0')

      // Tool results were fed back to the model.
      const fedBack = toolOutputs(messages)
      expect(fedBack.some((t) => t.includes('hi'))).toBe(true)
      expect(fedBack.some((t) => t.includes('Created hello.ts'))).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 30_000)
})

/** Extract the text outputs of tool-result parts from the conversation. */
function toolOutputs(messages: ModelMessage[]): string[] {
  const out: string[] = []
  for (const message of messages) {
    if (message.role !== 'tool' || typeof message.content === 'string') continue
    for (const part of message.content) {
      if (part.type === 'tool-result' && part.output.type === 'text') {
        out.push(part.output.value)
      }
    }
  }
  return out
}
