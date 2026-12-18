import React, { useState } from 'react'
import { Box, Text, useInput } from 'ink'

import { palette } from './theme.js'
import type { PlanApprovalChoice, PlanApprovalOption } from '../agents/humanInLoop.js'

/**
 * PERM-4 — plan approval menu (PRD §4 "Plan mode": build / auto-accept edits /
 * edit plan / keep planning).
 */
export function PlanApproval(props: {
  options: PlanApprovalOption[]
  onChoice: (choice: PlanApprovalChoice) => void
}): React.JSX.Element {
  const [index, setIndex] = useState(0)
  const { options } = props

  useInput((input, key) => {
    if (key.downArrow || input === 'j') {
      setIndex((i) => (i + 1) % options.length)
    } else if (key.upArrow || input === 'k') {
      setIndex((i) => (i - 1 + options.length) % options.length)
    } else if (key.return) {
      const chosen = options[index]
      if (chosen) props.onChoice(chosen.choice)
    }
  })

  return (
    <Box flexDirection="column" paddingY={1}>
      <Box>
        <Text color={palette.info}>● </Text>
        <Text color={palette.ink} bold>
          Plan ready — what next?
        </Text>
      </Box>
      <Box flexDirection="column" paddingLeft={2} paddingTop={1}>
        {options.map((opt, i) => (
          <Box key={opt.choice}>
            <Text color={i === index ? palette.amber : palette.dim}>
              {i === index ? '› ' : '  '}
            </Text>
            <Text color={i === index ? palette.ink : palette.dim}>{opt.label}</Text>
          </Box>
        ))}
      </Box>
      <Box paddingLeft={2}>
        <Text color={palette.dim}>↑↓ choose · enter confirm</Text>
      </Box>
    </Box>
  )
}
