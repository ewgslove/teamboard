import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { posix as path } from 'node:path'

// Use paths from the index so case mismatches also fail on Windows.
function tracked(...options) {
  return execFileSync('git', ['ls-files', '-z', '--cached', ...options], { encoding: 'utf8' })
    .split('\0').filter(Boolean)
}

const files = new Set(tracked())
const directories = new Set()
const errors = []
for (const file of files) {
  for (let dir = path.dirname(file); dir !== '.'; dir = path.dirname(dir)) directories.add(dir)
}
for (const file of tracked('--ignored', '--exclude-per-directory=.gitignore')) {
  errors.push(`Tracked file matches .gitignore: ${file}`)
}

const required = ['README.md', 'docs/PLAN.md', 'core/README.md', 'web/README.md',
  'telegram/README.md', 'mcp/README.md']
const web = [...files].some(file => /^web\/(?:package(?:-lock)?\.json$|.*\.[cm]?[jt]sx?$)/i.test(file))
if (web) required.push('web/package.json', 'web/package-lock.json')
for (const file of required) {
  if (!files.has(file)) errors.push(`Missing file: ${file}`)
}

let links = 0
for (const file of files) {
  if (!file.endsWith('.md')) continue
  const markdown = readFileSync(file, 'utf8').replace(/^`{3}[^\n]*\n[^]*?^`{3}/gm, '')
  for (const match of markdown.matchAll(/\]\((?:<([^>]+)>|([^\s)]+))(?:\s+"[^"]*")?\)/g)) {
    const url = match[1] ?? match[2]
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(url)) continue
    const relative = decodeURIComponent(url.split(/[?#]/)[0])
    const dir = relative.startsWith('/') ? '.' : path.dirname(file)
    const target = path.join(dir, relative).replace(/\/$/, '')
    if (target !== '.' && !files.has(target) && !directories.has(target)) {
      errors.push(`${file}: broken link to ${url}`)
    }
    links++
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else {
  console.log(`Checked ${files.size} tracked files and ${links} local Markdown links.`)
  console.log(web ? 'Web sources found.' : 'Web contains documentation only. Web tests do not apply.')
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `web=${web}\n`)
}
