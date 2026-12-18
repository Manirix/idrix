import React from 'react'
import { Box, Text } from 'ink'

import { palette } from './theme.js'

/**
 * Coloured unified diff (HIST-3).
 * `+` lines green, `-` lines red, hunk headers blue, headers dim.
 */
export function diffLineColor(line: string): string {
  if (line.startsWith('+++') || line.startsWith('---')) return palette.dim
  if (line.startsWith('@@')) return palette.info
  if (line.startsWith('+')) return palette.success
  if (line.startsWith('-')) return palette.error
  return palette.dim
}

export function DiffView(props: { diff: string; maxLines?: number }): React.JSX.Element {
  const maxLines = props.maxLines ?? 80
  const lines = props.diff.replace(/\n$/, '').split('\n')
  const shown = lines.slice(0, maxLines)
  const hidden = lines.length - shown.length

  return (
    <Box flexDirection="column" paddingLeft={2}>
      {shown.map((line, i) => (
        <Text key={i} color={diffLineColor(line)}>
          {line === '' ? ' ' : line}
        </Text>
      ))}
      {hidden > 0 ? (
        <Text color={palette.dim}>… ({hidden} more diff lines)</Text>
      ) : null}
    </Box>
  )
}
