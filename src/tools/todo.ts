import { z } from 'zod'

import { jsonResult, type ToolDefinition } from './types.js'

/**
 * The `todo` tool (CORE-6 minimal, HIST-1).
 *
 * Replaces the task list for the current session. It only touches in-memory
 * session state (no filesystem/command/network side effects), so it is allowed
 * without a permission prompt and excluded from PLAN mode by `toolsForMode`.
 */
export const todoTool: ToolDefinition<{
  items: Array<{ content: string; status?: 'pending' | 'in_progress' | 'completed' }>
}> = {
  name: 'todo',
  description:
    'Update the task list shown to the user. Pass the complete list of tasks each time, ' +
    'each with content and status (pending, in_progress or completed). ' +
    'Use it to track progress on multi-step tasks.',
  inputSchema: z.object({
    items: z
      .array(
        z.object({
          content: z.string().min(1).describe('Short description of the task'),
          status: z
            .enum(['pending', 'in_progress', 'completed'])
            .optional()
            .describe('Task status; defaults to pending'),
        }),
      )
      .max(100)
      .describe('The full task list'),
  }),
  readOnly: true,
  execute: (input) => {
    const items = input.items.map((item) => ({
      content: item.content,
      status: item.status ?? ('pending' as const),
    }))
    return jsonResult({ items })
  },
}
