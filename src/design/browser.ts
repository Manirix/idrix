/** Locate a Chromium-compatible browser installed on the machine. */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

function envCandidates(): string[] {
  return [
    process.env.IDRIX_BROWSER_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
  ].filter((value): value is string => Boolean(value))
}

function platformCandidates(): string[] {
  if (process.platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA,
    ].filter((value): value is string => Boolean(value))
    const relative = [
      join('Google', 'Chrome', 'Application', 'chrome.exe'),
      join('Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join('Chromium', 'Application', 'chrome.exe'),
      join('BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ]
    return roots.flatMap((root) => relative.map((item) => join(root, item)))
  }
  if (process.platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    ]
  }
  return [
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/microsoft-edge',
    '/usr/bin/microsoft-edge-stable',
  ]
}

export function findBrowserExecutable(): string | undefined {
  for (const candidate of [...envCandidates(), ...platformCandidates()]) {
    if (existsSync(candidate)) return candidate
  }
  return undefined
}
