import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { Pool } from 'pg'
import { readdirSync } from 'node:fs'

async function freePort() {
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const address = socket.address()
  socket.close()
  if (!address || typeof address === 'string') throw new Error('Порт недоступен')
  return address.port
}

const browser = process.argv.includes('--browser')
const external = process.env.TEST_DATABASE_URL
const local = external
  ? undefined
  : await (await import('./local-postgres.ts')).localPostgres('checks', await freePort())
const url = new URL(external || local!.url)
const pool = new Pool({ connectionString: url.href })
const schema = 'web_check_' + randomUUID().replaceAll('-', '')

try {
  await pool.query('CREATE SCHEMA ' + schema)
  url.searchParams.set('options', '-c search_path=' + schema)
  const env = {
    ...process.env,
    TEST_DATABASE_URL: url.href,
    PRIMARY_PORT: String(await freePort()),
    SECOND_PORT: String(await freePort()),
  }
  const args = browser
    ? [
        'node_modules/@playwright/test/cli.js',
        'test',
        ...process.argv.slice(2).filter((s) => s !== '--browser'),
      ]
    : [
        '--import',
        'tsx',
        '--test',
        ...readdirSync('tests')
          .filter((f) => f.endsWith('.test.ts'))
          .map((f) => 'tests/' + f),
      ]
  const child = spawn(process.execPath, args, { env, stdio: 'inherit' })
  const [code] = await once(child, 'close')
  process.exitCode = code ?? 1
} finally {
  await pool.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
  await pool.end()
  await local?.db.stop()
}
