import React from 'react'
import { Box, Text } from 'ink'

import { palette } from './theme.js'
import type { Mode } from '../core/modes.js'
import type { GateLevel, PermissionMode } from '../core/permissions.js'

/**
 * The status bar (PRD §4).
 *
 * Always shows: the mode pill (BUILD amber / PLAN blue), the active permission
 * mode or gate strictness when non-default, a shift+tab hint and a short
 * command hint.
 */
export function StatusBar(props: {
  mode: Mode
  permissionMode?: PermissionMode
  gates?: GateLevel
  cost?: string
  hint?: string
}): React.JSX.Element {
  const isPlan = props.mode === 'plan'
  const pillColor = isPlan ? palette.info : palette.amber
  const permissionLabel =
    props.permissionMode === 'acceptEdits'
      ? 'accept-edits'
      : props.permissionMode === 'dontAsk'
        ? 'dontAsk'
        : undefined

  return (
    <Box paddingTop={1}>
      <Text color={pillColor}>● {isPlan ? 'PLAN' : 'BUILD'}</Text>
      {!isPlan && permissionLabel ? (
        <Text color={palette.violet}> · {permissionLabel}</Text>
      ) : null}
      {props.gates && props.gates !== 'normal' ? (
        <Text color={palette.dim}> · gates {props.gates}</Text>
      ) : null}
      <Text color={palette.dim}> · shift+tab mode</Text>
      <Text color={palette.dim}> · /help commands</Text>
      {props.cost ? <Text color={palette.dim}> · {props.cost}</Text> : null}
      {props.hint ? <Text color={palette.dim}> · {props.hint}</Text> : null}
    </Box>
  )
}
