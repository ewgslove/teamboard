import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import EmbeddedPostgres from 'embedded-postgres'

// Web и библиотека при выходе могут одновременно вызвать stop.
// Обе стороны ждут один запрос остановки, только если мы сами запустили базу.
class LocalDatabase extends EmbeddedPostgres {
  private started = false
  private stopping?: Promise<void>

  override async start() {
    await super.start()
    this.started = true
  }

  override async stop() {
    if (!this.started) return
    this.stopping ??= this.shutdown()
    await this.stopping
  }

  private async shutdown() {
    if (process.platform !== 'win32') return super.stop()
    // В Windows пакет завершает процесс принудительно. Используем его же pg_ctl,
    // чтобы PostgreSQL сам записал изменения и снял блокировку каталога.
    const windowsPackage = '@embedded-postgres/windows-x64'
    const { pg_ctl } = await import(windowsPackage)
    const dir = this.options.databaseDir
    const pidFile = path.join(dir, 'postmaster.pid')
    if (!existsSync(pidFile)) return
    try {
      await promisify(execFile)(pg_ctl, ['stop', '-D', dir, '-m', 'fast', '-w'], { windowsHide: true })
    } catch (error) {
      // Ctrl+C может дойти до PostgreSQL раньше запуска pg_ctl.
      if (existsSync(pidFile)) throw error
    }
  }
}

// Запасной локальный запуск только для разработки. Это настоящий процесс postgres.
export async function localPostgres(name: string, port: number) {
  const dir = path.resolve('.local', name)
  const credentials = path.join(dir, 'password')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (!existsSync(credentials)) {
    await writeFile(credentials, randomBytes(24).toString('hex'), { flag: 'wx', mode: 0o600 })
  }
  const password = await readFile(credentials, 'utf8')
  const databaseDir = path.join(dir, 'data')
  const db = new LocalDatabase({
    databaseDir,
    port,
    user: 'teamboard',
    password,
    persistent: true,
    authMethod: 'scram-sha-256',
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-h', '127.0.0.1'],
    onLog: (message) => {
      if (/FATAL|PANIC|ERROR/.test(message) && !message.includes('canceling statement due to user request')) {
        // PostgreSQL может дописать значения строки сессии и текст запроса после ошибки.
        console.error(message.split(/\r?\n/, 1)[0].replace(/(ERROR|FATAL|PANIC):.*/, '$1'))
      }
    },
  })
  if (!existsSync(path.join(databaseDir, 'PG_VERSION'))) await db.initialise()
  await db.start().catch(() => {
    throw new Error('Не удалось запустить PostgreSQL. Проверьте порт ' + port + ' и каталог ' + dir)
  })
  return { db, url: 'postgresql://teamboard:' + password + '@127.0.0.1:' + port + '/postgres' }
}
