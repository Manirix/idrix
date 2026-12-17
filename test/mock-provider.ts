import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3GenerateResult,
  LanguageModelV3Prompt,
  LanguageModelV3StreamPart,
  LanguageModelV3StreamResult,
  LanguageModelV3Usage,
} from '@ai-sdk/provider'

/**
 * A mock language model for agent-loop tests.
 *
 * It replays a scripted list of steps and needs no network, no API key and no
 * cost. Each step is either:
 *   { type: 'text', text }                 → the model answers with text
 *   { type: 'tool', toolName, input }      → the model requests a tool
 *
 * The mock implements the LanguageModelV3 interface (the version AI SDK v6
 * drives natively), so `streamText` consumes the stream as-is.
 */

export interface MockStep {
  type: 'text' | 'tool'
  text?: string
  toolName?: string
  input?: unknown
}

export interface MockModelCall {
  prompt: LanguageModelV3Prompt
  tools: unknown
}

const USAGE: LanguageModelV3Usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
}

export class MockLanguageModel implements LanguageModelV3 {
  readonly specificationVersion = 'v3' as const
  readonly provider = 'mock'
  readonly modelId = 'mock-model'
  readonly supportedUrls: Record<string, RegExp[]> = {}

  /** Every call the model received, in order. */
  readonly calls: MockModelCall[] = []

  private stepIndex = 0

  constructor(private readonly steps: MockStep[]) {}

  async doStream(options: LanguageModelV3CallOptions): Promise<LanguageModelV3StreamResult> {
    this.calls.push({ prompt: options.prompt, tools: options.tools })

    const step = this.steps[this.stepIndex] ?? { type: 'text', text: 'done' }
    this.stepIndex += 1

    const parts = buildParts(step, this.stepIndex)

    const stream = new ReadableStream<LanguageModelV3StreamPart>({
      start(controller) {
        for (const part of parts) controller.enqueue(part)
        controller.close()
      },
    })

    return { stream, request: {}, response: { headers: {} } }
  }

  async doGenerate(options: LanguageModelV3CallOptions): Promise<LanguageModelV3GenerateResult> {
    this.calls.push({ prompt: options.prompt, tools: options.tools })

    const step = this.steps[this.stepIndex] ?? { type: 'text', text: 'done' }
    this.stepIndex += 1

    const content: LanguageModelV3GenerateResult['content'] =
      step.type === 'text'
        ? [{ type: 'text', text: step.text ?? '' }]
        : [
            {
              type: 'tool-call',
              toolCallId: `call-${this.stepIndex}`,
              toolName: step.toolName ?? 'read_file',
              input: JSON.stringify(step.input ?? {}),
            },
          ]

    return {
      content,
      finishReason: { unified: step.type === 'tool' ? 'tool-calls' : 'stop', raw: undefined },
      usage: USAGE,
      warnings: [],
    }
  }
}

/** Build the stream parts for one scripted step. */
function buildParts(step: MockStep, index: number): LanguageModelV3StreamPart[] {
  const parts: LanguageModelV3StreamPart[] = [{ type: 'stream-start', warnings: [] }]

  if (step.type === 'text') {
    parts.push(
      { type: 'text-start', id: 'txt-1' },
      { type: 'text-delta', id: 'txt-1', delta: step.text ?? '' },
      { type: 'text-end', id: 'txt-1' },
    )
  } else {
    const toolCallId = `call-${index}`
    parts.push({
      type: 'tool-call',
      toolCallId,
      toolName: step.toolName ?? 'read_file',
      input: JSON.stringify(step.input ?? {}),
      providerExecuted: false,
    })
  }

  parts.push({
    type: 'finish',
    finishReason: { unified: step.type === 'tool' ? 'tool-calls' : 'stop', raw: undefined },
    usage: USAGE,
  })

  return parts
}

/** Convenience: build a mock that answers with the given texts in order. */
export function mockModel(...texts: string[]): MockLanguageModel {
  return new MockLanguageModel(texts.map((text) => ({ type: 'text', text })))
}
