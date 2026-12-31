import { spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

const root = resolve(import.meta.dirname, '..')
const bundled = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
const executable = process.env.CODEX_BIN || (existsSync(bundled) ? bundled : 'codex')
const server = spawn(executable, ['app-server', '--stdio'], { cwd: root, stdio: ['pipe', 'pipe', 'ignore'] })
const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
const timer = setTimeout(() => server.kill(), 30000)
const send = message => server.stdin.write(JSON.stringify(message) + '\n')
let nextId = 0

async function request(method, params) {
  const id = ++nextId
  send({ method, id, params })
  for (;;) {
    const { done, value } = await lines.next()
    if (done) throw new Error('Codex stopped or timed out. Check CODEX_BIN and codex app-server --help.')
    const reply = JSON.parse(value)
    if (reply.id !== id || reply.method) continue
    if (reply.error) throw new Error(`Codex rejected ${method}. Check that your CLI supports this request.`)
    return reply.result
  }
}

function problem(message) {
  console.error(message)
  process.exitCode = 1
}

async function inventory(method) {
  const { data } = await request(method, { cwds: [root] })
  const entry = data.find(item => realpathSync(item.cwd) === realpathSync(root))
  if (!entry || entry.errors?.length) throw new Error(`Could not read ${method} for this checkout.`)
  return entry
}

async function checkHook() {
  const { hooks } = await inventory('hooks/list')
  const source = JSON.parse(readFileSync(join(root, '.apm/hooks/stage-explicit-paths.json'), 'utf8'))
  const group = source.hooks.PreToolUse[0]
  const matches = hooks.filter(hook => hook.source === 'project' && hook.eventName === 'preToolUse'
    && hook.matcher === group.matcher && hook.command === group.hooks[0].command && !hook.async)
  if (!matches.length) return problem('Staging hook missing. Review and trust the repository root in Codex, then check the generated files with mise run agents-check.')
  if (matches.length > 1) return problem('Multiple project staging hooks. Review their sources in /hooks.')
  const [hook] = matches
  if (!hook.enabled || hook.trustStatus !== 'trusted') return problem('Review the project staging command in /hooks, then enable and trust it.')
  console.log('Codex lists the project staging hook as enabled and trusted.')
}

async function checkSkills() {
  const { skills } = await inventory('skills/list')
  const active = skills.filter(skill => skill.enabled)
  const expected = readdirSync(join(root, '.apm/skills')).filter(name => existsSync(join(root, '.apm/skills', name, 'SKILL.md')))
  if (!expected.length) throw new Error('No repository skill sources found.')
  for (const name of expected) {
    const path = join(root, '.agents/skills', name, 'SKILL.md')
    const copies = active.filter(skill => skill.name.split(':').at(-1) === name)
    if (!existsSync(path) || !copies.some(skill => skill.path && existsSync(skill.path) && realpathSync(skill.path) === realpathSync(path))) {
      problem(`Missing or disabled repository skill: ${name}. Check /skills and the generated files.`)
    }
    if (copies.length > 1) problem(`Multiple active copies of ${name}. Review their paths in /skills.`)
  }
  if (active.some(skill => skill.name.startsWith('source-command-opsx-'))) {
    problem('Imported OpenSpec commands overlap with repository skills. Review external agent import and /skills.')
  }
  console.log(`Checked ${expected.length} repository skills against the active Codex catalogue.`)
}

server.on('error', () => problem('Cannot start Codex. Install the CLI or set CODEX_BIN to its executable.'))
server.stdin.on('error', () => server.kill())
try {
  await request('initialize', { clientInfo: { name: 'unfold_check', version: '1' }, capabilities: { experimentalApi: true } })
  send({ method: 'initialized', params: {} })
  await checkHook()
  await checkSkills()
} catch (error) {
  problem(error instanceof SyntaxError ? 'Invalid response or hook JSON.' : error.message)
} finally {
  clearTimeout(timer)
  server.kill()
}
