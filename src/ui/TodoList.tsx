import React from 'react'
import { Box, Text } from 'ink'

import { palette } from './theme.js'
import { todoProgress, type TodoItem } from '../core/todo.js'

/** Compact task list shown above the prompt (CORE-6 minimal, HIST-1). */
export function TodoList(props: { items: TodoItem[] }): React.JSX.Element {
  return (
    <Box flexDirection="column" marginTop={1}>
      <Text color={palette.dim}>Tasks ({todoProgress(props.items)})</Text>
      {props.items.map((item, i) => {
        const icon =
          item.status === 'completed' ? '✓' : item.status === 'in_progress' ? '◐' : '☐'
        const color =
          item.status === 'completed'
            ? palette.success
            : item.status === 'in_progress'
              ? palette.amber
              : palette.dim
        return (
          <Box key={i} paddingLeft={1}>
            <Text color={color}>{icon} </Text>
            <Text color={item.status === 'completed' ? palette.dim : palette.ink}>
              {item.content}
            </Text>
          </Box>
        )
      })}
    </Box>
  )
}
