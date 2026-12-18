import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { version } from './version.js'

/**
 * Idrix CLI entry point.
 *
 *   idrix                    launch the TUI
 *   idrix -p "prompt"        headless mode: run one prompt, print, exit
 *   idrix undo               restore the latest file checkpoint
 *   idrix history            list file checkpoints for this project
 *   idrix resume [id|last]   resume a saved session in the TUI
 *   idrix --version          print the version
 *   idrix --help             print usage
 *
 * Heavy modules (Ink, React, the provider SDKs) are imported lazily so
 * `--version`, `--help` and argument errors stay fast.
 */

interface ParsedArgs {
  headlessPrompt?: string
  /** True when `-p`/`--print` was given at all (even without a prompt). */
  headlessRequested: boolean
  showVersion: boolean
  showHelp: boolean
  root: string
  command?: 'undo' | 'history' | 'resume'
  resumeTarget?: string
}

export function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    headlessRequested: false,
    showVersion: false,
    showHelp: false,
    root: process.cwd(),
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--version' || arg === '-v') {
      parsed.showVersion = true
    } else if (arg === '--help' || arg === '-h') {
      parsed.showHelp = true
    } else if (i === 0 && (arg === 'undo' || arg === 'history' || arg === 'resume')) {
      parsed.command = arg
    } else if (arg === '-p' || arg === '--print') {
      parsed.headlessRequested = true
      const next = argv[i + 1]
      if (next !== undefined) {
        parsed.headlessPrompt = next
        i++
      }
    } else if (arg.startsWith('--print=')) {
      parsed.headlessRequested = true
      parsed.headlessPrompt = arg.slice('--print='.length)
    } else if (!arg.startsWith('-')) {
      if (parsed.command === 'resume') {
        if (parsed.resumeTarget === undefined) parsed.resumeTarget = arg
      } else if (parsed.command === undefined && parsed.headlessPrompt === undefined) {
        // A bare argument is treated as the prompt in headless usage.
        parsed.headlessPrompt = arg
        parsed.headlessRequested = true
      }
    }
  }

  return parsed
}

const HELP = `idrix ${version}

Usage:
  idrix                     Launch the interactive terminal UI
  idrix -p "prompt"         Headless mode: run one prompt, print the result, exit
  idrix undo                Restore the last file checkpoint in this project
  idrix history             List file checkpoints for this project
  idrix resume [id|last]    Resume a saved session
  idrix --version           Print the version
  idrix --help              Show this help

In the TUI:
  shift+tab                 Switch between PLAN and BUILD mode
  esc                       Interrupt the current turn
  /help                     List every command
`

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const args = parseArgs(argv)

  if (args.showVersion) {
    process.stdout.write(`idrix ${version}\n`)
    return 0
  }

  if (args.showHelp) {
    process.stdout.write(HELP)
    return 0
  }

  if (args.command === 'undo') {
    const { describeCheckpoint, undoLatestCheckpoint } = await import('./core/checkpoints.js')
    try {
      const checkpoint = undoLatestCheckpoint(args.root)
      if (!checkpoint) {
        process.stderr.write('idrix: nothing to undo.\n')
        return 1
      }
      process.stdout.write(`Restored ${describeCheckpoint(args.root, checkpoint)}\n`)
      return 0
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      process.stderr.write(`idrix: ${message}\n`)
      return 1
    }
  }

  if (args.command === 'history') {
    const { describeCheckpoint, listProjectCheckpoints } = await import('./core/checkpoints.js')
    try {
      const checkpoints = listProjectCheckpoints(args.root)
      if (checkpoints.length === 0) {
        process.stdout.write('No file checkpoints for this project.\n')
        return 0
      }
      for (const checkpoint of checkpoints) {
        process.stdout.write(
          `${new Date(checkpoint.timestamp).toISOString()}  ${checkpoint.sessionId}  ${describeCheckpoint(args.root, checkpoint)}\n`,
        )
      }
      return 0
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      process.stderr.write(`idrix: ${message}\n`)
      return 1
    }
  }

  let initialSession: string | undefined
  if (args.command === 'resume') {
    const { Session, listSessions } = await import('./core/session.js')
    const requested = args.resumeTarget
    let target = requested
    if (target === undefined || target === 'last') {
      target = listSessions()[0]?.id
      if (target === undefined) {
        process.stderr.write('idrix: no saved sessions.\n')
        return 1
      }
    }
    try {
      Session.load(target)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      process.stderr.write(`idrix: ${message}\n`)
      return 1
    }
    initialSession = target
  }

  if (args.headlessRequested) {
    // PERM-7: `-p` must never fall through to the interactive TUI and hang.
    const prompt = args.headlessPrompt
    if (prompt === undefined || prompt.trim() === '') {
      process.stderr.write('idrix: -p requires a non-empty prompt, e.g. idrix -p "fix the tests"\n')
      return 1
    }

    const { runHeadless } = await import('./core/headless.js')
    const controller = new AbortController()
    const onSigint = (): void => controller.abort()
    process.once('SIGINT', onSigint)
    try {
      const result = await runHeadless({
        prompt,
        root: args.root,
        signal: controller.signal,
      })
      if (result.text) process.stdout.write(`${result.text}\n`)
      if (result.error) process.stderr.write(`idrix: ${result.error}\n`)
      return result.exitCode
    } finally {
      process.removeListener('SIGINT', onSigint)
    }
  }

  const [{ default: React }, { render }, { App }] = await Promise.all([
    import('react'),
    import('ink'),
    import('./app.js'),
  ])

  const { waitUntilExit } = render(
    React.createElement(App, {
      root: args.root,
      version,
      ...(initialSession !== undefined ? { initialSession } : {}),
    }),
  )

  await waitUntilExit()
  return 0
}

/**
 * True when this file is the process entry point.
 * ESM has no `require.main`, so we compare the resolved entry path with ours.
 */
function isEntryPoint(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return resolve(entry) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
}

if (isEntryPoint()) {
  main().then(
    (code) => {
      if (code !== 0) process.exitCode = code
    },
    (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err)
      process.stderr.write(`idrix: ${message}\n`)
      process.exitCode = 1
    },
  )
}
