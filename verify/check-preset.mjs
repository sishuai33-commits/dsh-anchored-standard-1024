/**
 * check-preset.mjs — composition validation for the `anchored-standard-1024`
 * preset, using the same discovery/validation code the DeepSeek Harness uses
 * (`@deepseek-ai/dsh-agent-presets`). No model endpoint is called.
 *
 * It resolves the harness packages from, in order:
 *   1. $DSH_PROFILE_NODE_MODULES (explicit override)
 *   2. $DSH_HOME/profiles/node_modules (the default installed harness profile)
 *   3. ~/.dsh/profiles/node_modules (installed DSH profile)
 *   4. ./node_modules (a local dev install)
 *
 * Usage: node verify/check-preset.mjs
 */

import { existsSync, mkdtempSync, cpSync, rmSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const PRESET_ID = 'anchored-standard-1024'

function fail(message) {
  console.error(`✘ ${message}`)
  process.exit(1)
}

function findNodeModules() {
  const candidates = [
    process.env.DSH_PROFILE_NODE_MODULES,
    process.env.DSH_HOME ? join(process.env.DSH_HOME, 'profiles', 'node_modules') : undefined,
    join(homedir(), '.dsh', 'profiles', 'node_modules'),
    join(ROOT, 'node_modules'),
  ].filter(Boolean)
  for (const dir of candidates) {
    if (existsSync(join(dir, '@deepseek-ai', 'dsh-agent-presets', 'package.json'))) return dir
  }
  return undefined
}

const NODE_MODULES = findNodeModules()
if (NODE_MODULES === undefined) {
  fail('harness packages not found — install DeepSeek Harness first, or set DSH_PROFILE_NODE_MODULES')
}

const importFromHarness = async (name) => {
  const entry = join(NODE_MODULES, '@deepseek-ai', name, 'lib', 'index.js')
  return await import(pathToFileURL(entry).href)
}

const agentPresets = await importFromHarness('dsh-agent-presets')

// Stage a temporary preset root with one directory per preset id, the same
// layout the harness scans (~/.dsh/.agent-presets/<id>/...).
const stage = mkdtempSync(join(tmpdir(), 'dsh-preset-check-'))
try {
  const presetDir = join(stage, PRESET_ID)
  cpSync(join(ROOT, 'preset'), presetDir, { recursive: true })

  const roots = [{ path: stage, trust: 'user' }]
  const discovered = await agentPresets.discoverPresets(roots)
  const preset = discovered.find((entry) => entry.id === PRESET_ID)
  if (preset === undefined) fail(`preset "${PRESET_ID}" not discovered under the staged root`)

  if (preset.broken !== undefined) {
    fail(`preset "${PRESET_ID}" is broken: ${preset.broken}`)
  }
  console.log(`✔ discovery: ${preset.id}`)
  console.log(`✔ composition validation: clean`)
  console.log(`✔ display name: ${preset.name}`)
  console.log(`✔ order: ${preset.order ?? 'default'}`)
  console.log('verify:check-preset OK')
} finally {
  rmSync(stage, { recursive: true, force: true })
}
