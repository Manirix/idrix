import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { redactSecrets } from './core/redact.js'
import { version } from './version.js'

/**
 * Idrix CLI entry point.
 *
 *   idrix                    launch the TUI
 *   idrix init               set up a provider (free-tier presets wizard)
 *   idrix providers ...      list, add or remove providers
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

type CliCommand = 'undo' | 'history' | 'resume' | 'init' | 'providers'

interface ParsedArgs {
  headlessPrompt?: string
  /** True when `-p`/`--print` was given at all (even without a prompt). */
  headlessRequested: boolean
  showVersion: boolean
  showHelp: boolean
  root: string
  command?: CliCommand
  resumeTarget?: string
  /** Positional arguments after `idrix providers` (action, name, ...). */
  providersArgs: string[]
  providerType?: string
  baseURL?: string
  model?: string
  roles: string[]
  apiKeyEnv?: string
  /** Secret supplied with --key. Never printed or written to config. */
  key?: string
  keyStdin: boolean
  noKey: boolean
  preset?: string
  providerName?: string
  yes: boolean
  nonInteractive: boolean
  forgetKey: boolean
  fallback?: string
}

const CLI_COMMANDS: readonly CliCommand[] = ['undo', 'history', 'resume', 'init', 'providers']

function pushCommaList(target: string[], value: string): void {
  for (const part of value.split(',')) {
    const trimmed = part.trim()
    if (trimmed !== '') target.push(trimmed)
  }
}

export function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    headlessRequested: false,
    showVersion: false,
    showHelp: false,
    root: process.cwd(),
    providersArgs: [],
    roles: [],
    keyStdin: false,
    noKey: false,
    yes: false,
    nonInteractive: false,
    forgetKey: false,
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--version' || arg === '-v') {
      parsed.showVersion = true
    } else if (arg === '--help' || arg === '-h') {
      parsed.showHelp = true
    } else if (i === 0 && (CLI_COMMANDS as readonly string[]).includes(arg)) {
      parsed.command = arg as CliCommand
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
    } else if (arg === '--type') {
      const next = argv[++i]
      if (next !== undefined) parsed.providerType = next
    } else if (arg.startsWith('--type=')) {
      parsed.providerType = arg.slice('--type='.length)
    } else if (arg === '--base-url') {
      const next = argv[++i]
      if (next !== undefined) parsed.baseURL = next
    } else if (arg.startsWith('--base-url=')) {
      parsed.baseURL = arg.slice('--base-url='.length)
    } else if (arg === '--model') {
      const next = argv[++i]
      if (next !== undefined) parsed.model = next
    } else if (arg.startsWith('--model=')) {
      parsed.model = arg.slice('--model='.length)
    } else if (arg === '--role') {
      const next = argv[++i]
      if (next !== undefined) pushCommaList(parsed.roles, next)
    } else if (arg.startsWith('--role=')) {
      pushCommaList(parsed.roles, arg.slice('--role='.length))
    } else if (arg === '--api-key-env') {
      const next = argv[++i]
      if (next !== undefined) parsed.apiKeyEnv = next
    } else if (arg.startsWith('--api-key-env=')) {
      parsed.apiKeyEnv = arg.slice('--api-key-env='.length)
    } else if (arg === '--key') {
      const next = argv[++i]
      if (next !== undefined) parsed.key = next
    } else if (arg.startsWith('--key=')) {
      parsed.key = arg.slice('--key='.length)
    } else if (arg === '--key-stdin') {
      parsed.keyStdin = true
    } else if (arg === '--no-key') {
      parsed.noKey = true
    } else if (arg === '--preset') {
      const next = argv[++i]
      if (next !== undefined) parsed.preset = next
    } else if (arg.startsWith('--preset=')) {
      parsed.preset = arg.slice('--preset='.length)
    } else if (arg === '--name') {
      const next = argv[++i]
      if (next !== undefined) parsed.providerName = next
    } else if (arg.startsWith('--name=')) {
      parsed.providerName = arg.slice('--name='.length)
    } else if (arg === '--fallback') {
      const next = argv[++i]
      if (next !== undefined) parsed.fallback = next
    } else if (arg.startsWith('--fallback=')) {
      parsed.fallback = arg.slice('--fallback='.length)
    } else if (arg === '--non-interactive') {
      parsed.nonInteractive = true
    } else if (arg === '--yes' || arg === '-y') {
      parsed.yes = true
    } else if (arg === '--forget-key') {
      parsed.forgetKey = true
    } else if (!arg.startsWith('-')) {
      if (parsed.command === 'resume') {
        if (parsed.resumeTarget === undefined) parsed.resumeTarget = arg
      } else if (parsed.command === 'providers') {
        parsed.providersArgs.push(arg)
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
  idrix init                Set up a provider with free-tier presets (interactive)
  idrix init --preset <id>  Non-interactive setup, e.g. gemini-free, openrouter-free, ollama-local
  idrix providers list      List providers, roles and fallback without showing keys
  idrix providers add <name> --type <type> [--base-url URL] [--model MODEL]
                            [--role code|planner|vision|fast|all] [--api-key-env ENV]
                            [--key-stdin] [--fallback entry,entry]
  idrix providers remove <name> [--forget-key]
  idrix -p "prompt"         Headless mode: run one prompt, print the result, exit
  idrix undo                Restore the last file checkpoint in this project
  idrix history             List file checkpoints for this project
  idrix resume [id|last]    Resume a saved session
  idrix --version           Print the version
  idrix --help              Show this help

Provider types:
  openrouter, google (Gemini), openai, anthropic, deepseek, moonshot (Kimi),
  openai-compatible, ollama, lmstudio

Roles: code, planner, vision, fast. API keys go to ~/.idrix/credentials
(owner-only), never into config.json or logs.

In the TUI:
  shift+tab                 Switch between PLAN and BUILD mode
  esc                       Interrupt the current turn
  /help                     List every command (including /model, /context, /doctor)
`

function cliErrorMessage(err: unknown): string {
  return redactSecrets(err instanceof Error ? err.message : String(err))
}

function writeCliError(message: string): void {
  process.stderr.write(`idrix: ${message}\n`)
}

async function readStdinLine(): Promise<string> {
  const chunks: Buffer[] = []
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : (chunk as Buffer))
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text.split(/\r?\n/)[0] ?? ''
}

function fallbackFromFlag(raw: string | undefined): string[] | undefined {
  if (raw === undefined) return undefined
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
}

async function runInitCommand(args: ParsedArgs): Promise<number> {
  try {
    if (args.key !== undefined && args.keyStdin) {
      writeCliError('use either --key or --key-stdin, not both.')
      return 1
    }
    if (args.noKey && (args.key !== undefined || args.keyStdin)) {
      writeCliError('--no-key cannot be combined with --key or --key-stdin.')
      return 1
    }
    const [{ globalDir }, setup] = await Promise.all([
      import('./core/config.js'),
      import('./core/setup.js'),
    ])
    const home = globalDir()

    if (args.preset === undefined) {
      if (args.nonInteractive || args.yes) {
        writeCliError(
          'idrix init needs a preset in non-interactive mode, e.g. idrix init --preset gemini-free --no-key',
        )
        return 1
      }
      if (!process.stdin.isTTY) {
        writeCliError(
          'idrix init needs an interactive terminal. Run "idrix init --preset <id>" to set up non-interactively (for example gemini-free, openrouter-free, ollama-local).',
        )
        return 1
      }
      const { createInterface } = await import('node:readline/promises')
      const rl = createInterface({ input: process.stdin, output: process.stdout })
      try {
        await setup.runInitWizard(
          {
            ask: (question) => rl.question(`${question} `),
            print: (line) => process.stdout.write(`${line}\n`),
          },
          { home },
        )
        return 0
      } finally {
        rl.close()
      }
    }

    let key = args.key
    if (args.keyStdin) {
      key = (await readStdinLine()).trim()
      if (key === '') {
        writeCliError('--key-stdin received an empty key.')
        return 1
      }
    }
    if (args.noKey) key = undefined

    const result = setup.initFromPreset({
      presetId: args.preset,
      ...(args.providerName !== undefined ? { name: args.providerName } : {}),
      ...(args.model !== undefined ? { model: args.model } : {}),
      ...(args.baseURL !== undefined ? { baseURL: args.baseURL } : {}),
      ...(args.apiKeyEnv !== undefined ? { apiKeyEnv: args.apiKeyEnv } : {}),
      ...(args.roles.length > 0 ? { roles: args.roles } : {}),
      ...(args.fallback !== undefined ? { fallback: fallbackFromFlag(args.fallback) } : {}),
      ...(key !== undefined ? { apiKey: key } : {}),
      home,
    })

    const rolesLine = result.assignedRoles
      .map((role) => `${role} -> ${result.providerName}/${result.model}`)
      .join(', ')
    process.stdout.write(
      `Configured provider "${result.providerName}" (${result.type}) with model ${result.model ?? '(per role)'}.\n`,
    )
    if (rolesLine !== '') process.stdout.write(`Roles: ${rolesLine}.\n`)
    process.stdout.write(
      `Saved config to ${result.configPath} (no API keys are written to config).\n`,
    )
    if (result.keyStored) {
      process.stdout.write(
        `Stored the API key in ${result.credentialsPath} with owner-only permissions.\n`,
      )
    }
    for (const warning of result.warnings) process.stdout.write(`Warning: ${warning}\n`)
    process.stdout.write('Setup complete. Run "idrix" to start.\n')
    return 0
  } catch (err) {
    writeCliError(cliErrorMessage(err))
    return 1
  }
}

async function runProvidersCommand(args: ParsedArgs): Promise<number> {
  try {
    const [{ globalDir, providerTypeSchema }, setup] = await Promise.all([
      import('./core/config.js'),
      import('./core/setup.js'),
    ])
    const home = globalDir()
    const action = (args.providersArgs[0] ?? 'list').toLowerCase()
    const positionalName = args.providersArgs[1] ?? args.providerName

    if (action === 'list') {
      process.stdout.write(`${setup.listProvidersForRoot(args.root, { home })}\n`)
      return 0
    }

    if (args.key !== undefined && args.keyStdin) {
      writeCliError('use either --key or --key-stdin, not both.')
      return 1
    }
    if (args.noKey && (args.key !== undefined || args.keyStdin)) {
      writeCliError('--no-key cannot be combined with --key or --key-stdin.')
      return 1
    }

    if (action === 'add') {
      let preset = args.preset !== undefined ? setup.findAnyPreset(args.preset) : undefined
      if (args.preset !== undefined && !preset) {
        const ids = setup
          .allProviderPresets()
          .map((item) => `${item.id} (${item.type})`)
          .join(', ')
        writeCliError(`unknown preset "${args.preset}". Available presets: ${ids}.`)
        return 1
      }
      const name = positionalName ?? preset?.name
      if (!name) {
        writeCliError(
          'Usage: idrix providers add <name> --type <type> [--base-url URL] [--model MODEL] [--role code|planner|vision|fast|all] [--key-stdin]',
        )
        return 1
      }

      let typeRaw = args.providerType ?? preset?.type
      if (typeRaw === undefined) {
        const inferred = setup.findAnyPreset(name)
        if (inferred) {
          preset = preset ?? inferred
          typeRaw = inferred.type
        }
      }
      if (typeRaw === undefined) {
        writeCliError(`specify --type (${providerTypeSchema.options.join(', ')}) or --preset <id>.`)
        return 1
      }
      const typeResult = providerTypeSchema.safeParse(typeRaw)
      if (!typeResult.success) {
        writeCliError(
          `unknown provider type "${typeRaw}". Valid types: ${providerTypeSchema.options.join(', ')}.`,
        )
        return 1
      }

      let key = args.key
      if (args.keyStdin) {
        key = (await readStdinLine()).trim()
        if (key === '') {
          writeCliError('--key-stdin received an empty key.')
          return 1
        }
      }
      if (args.noKey) key = undefined

      const result = setup.addProvider({
        name,
        type: typeResult.data,
        ...(args.baseURL !== undefined
          ? { baseURL: args.baseURL }
          : preset?.baseURL !== undefined
            ? { baseURL: preset.baseURL }
            : {}),
        ...(args.apiKeyEnv !== undefined
          ? { apiKeyEnv: args.apiKeyEnv }
          : preset?.apiKeyEnv !== undefined
            ? { apiKeyEnv: preset.apiKeyEnv }
            : {}),
        ...(args.model !== undefined
          ? { model: args.model }
          : preset?.model !== undefined
            ? { model: preset.model }
            : {}),
        ...(args.roles.length > 0 ? { roles: args.roles } : {}),
        ...(args.fallback !== undefined ? { fallback: fallbackFromFlag(args.fallback) } : {}),
        ...(key !== undefined ? { apiKey: key } : {}),
        home,
      })

      process.stdout.write(
        `Added provider "${result.providerName}" (${result.type}) in ${result.configPath}.\n`,
      )
      if (result.model !== undefined) {
        process.stdout.write(`Default model for role assignments: ${result.model}.\n`)
      }
      if (result.keyStored) {
        process.stdout.write(
          `Stored the API key in ${result.credentialsPath} with owner-only permissions (not written to config).\n`,
        )
      }
      if (result.assignedRoles.length > 0) {
        process.stdout.write(
          `Assigned roles: ${result.assignedRoles
            .map((role) => `${role} -> ${result.providerName}/${result.model}`)
            .join(', ')}.\n`,
        )
      } else {
        process.stdout.write(
          'Assign roles with --role code|planner|vision|fast|all or edit roles in the config file.\n',
        )
      }
      for (const warning of result.warnings) process.stdout.write(`Warning: ${warning}\n`)
      return 0
    }

    if (action === 'remove') {
      if (!positionalName) {
        writeCliError('Usage: idrix providers remove <name> [--forget-key]')
        return 1
      }
      const result = setup.removeProvider(positionalName, {
        forgetKey: args.forgetKey,
        home,
      })
      process.stdout.write(`Removed provider "${result.providerName}" from ${result.configPath}.\n`)
      if (result.removedRoles.length > 0) {
        process.stdout.write(`Removed role mappings: ${result.removedRoles.join(', ')}.\n`)
      }
      if (result.removedFallbackEntries.length > 0) {
        process.stdout.write(
          `Removed fallback entries: ${result.removedFallbackEntries.join(', ')}.\n`,
        )
      }
      if (args.forgetKey) {
        process.stdout.write(
          result.removedKey
            ? 'Removed the stored API key.\n'
            : 'No stored API key existed for this provider.\n',
        )
      }
      return 0
    }

    writeCliError(`unknown providers action "${action}". Use: idrix providers list|add|remove.`)
    return 1
  } catch (err) {
    writeCliError(cliErrorMessage(err))
    return 1
  }
}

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

  if (args.command === 'init') {
    return runInitCommand(args)
  }

  if (args.command === 'providers') {
    return runProvidersCommand(args)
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
      if (result.text) process.stdout.write(`${redactSecrets(result.text)}\n`)
      for (const warning of result.agent?.warnings ?? []) {
        process.stderr.write(`idrix: ${redactSecrets(warning)}\n`)
      }
      if (result.error) process.stderr.write(`idrix: ${redactSecrets(result.error)}\n`)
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
