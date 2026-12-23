/**
 * Fails when package.json points to a file that would not be published.
 * Runs before every publish, after the build.
 */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
// npm and older versions disagree on the shape: a list of packages, or an object by name
const output = JSON.parse(execSync('npm pack --dry-run --json --ignore-scripts', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
const [packed] = Object.values(output)
const files = packed.files.map((file) => file.path)

const collect = (value) => (typeof value === 'string' ? [value] : Object.values(value ?? {}).flatMap(collect))
const entries = [...new Set([pkg.main, pkg.module, pkg.types, ...collect(pkg.exports)].filter(Boolean))].map((path) =>
  path.replace(/^\.\//, ''),
)

const exists = (entry) => {
  if (!entry.includes('*')) return files.includes(entry)
  const [start, end] = entry.split('*')
  return files.some((file) => file.startsWith(start) && file.endsWith(end) && file.length > start.length + end.length)
}

const missing = entries.filter((entry) => !exists(entry))
if (missing.length > 0) {
  console.error(`package.json points to files that are not published:\n${missing.map((path) => `  - ${path}`).join('\n')}`)
  process.exit(1)
}
console.log(`All ${entries.length} entry paths are published.`)
