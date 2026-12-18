import React, { useState } from 'react'
import { Box, Text } from 'ink'
import TextInput from 'ink-text-input'

import { palette } from './theme.js'
import type { Mode } from '../core/modes.js'
import { activeMention, listMentionSuggestions, slashSuggestions } from '../core/input.js'

/**
 * The prompt box.
 *
 * A single-line input with the `›` prompt character. In plan mode the prompt
 * character turns blue so the mode is obvious at a glance.
 *
 * UX-2: typing `/` shows slash-command suggestions; typing `@` shows matching
 * project files.
 */
export function PromptBox(props: {
  mode: Mode
  busy: boolean
  root?: string
  /** Pre-filled text (used by "Edit the plan" in PERM-4). */
  initialValue?: string
  onSubmit: (text: string) => void
}): React.JSX.Element {
  const [value, setValue] = useState(props.initialValue ?? '')
  const isPlan = props.mode === 'plan'

  const mention = activeMention(value)
  const fileSuggestions =
    mention && props.root ? listMentionSuggestions(props.root, mention.query) : []
  const commands = mention ? [] : slashSuggestions(value)
  const showFiles = fileSuggestions.length > 0
  const showCommands = commands.length > 0

  return (
    <Box flexDirection="column">
      <Box>
        <Text color={isPlan ? palette.info : palette.amber}>› </Text>
        {props.busy ? (
          <Text color={palette.dim}>working… (esc to interrupt)</Text>
        ) : (
          <TextInput
            value={value}
            onChange={setValue}
            onSubmit={(submitted) => {
              if (submitted.trim() === '') return
              setValue('')
              props.onSubmit(submitted)
            }}
            focus
          />
        )}
      </Box>

      {!props.busy && showFiles ? (
        <Box flexDirection="column" paddingLeft={2}>
          {fileSuggestions.map((file, i) => (
            <Text key={file} color={i === 0 ? palette.ink : palette.dim}>
              @ {file}
            </Text>
          ))}
        </Box>
      ) : null}

      {!props.busy && showCommands ? (
        <Box flexDirection="column" paddingLeft={2}>
          {commands.map((command, i) => (
            <Text key={command.name} color={i === 0 ? palette.amber : palette.dim}>
              /{command.name}
              {command.usage ? ` ${command.usage}` : ''}{' '}
              <Text color={palette.dim}>{command.description}</Text>
            </Text>
          ))}
        </Box>
      ) : null}
    </Box>
  )
}
