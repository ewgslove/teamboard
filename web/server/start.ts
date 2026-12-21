import { existsSync } from 'node:fs'
import { serveBuild } from './static.ts'
import { Pool } from 'pg'
import { makeApp } from './app.ts'
import { liveCore } from './live.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const env = process.env
const mode = env.WEB_MODE || 'demo'
if (mode !== 'demo' && mode !== 'live') throw new Error('WEB_MODE должен быть demo или live')
if (mode === 'live' && (!env.DATABASE_URL || !env.CORE_URL || !env.APP_ORIGIN)) {
  throw new Error('Задайте DATABASE_URL, CORE_URL и APP_ORIGIN для live')
}
const port = Number(env.PORT || 4173)
const origin = new URL(env.APP_ORIGIN || 'http://127.0.0.1:' + port).origin
const local = env.DATABASE_URL
  ? undefined
  : await (
      await import('../scripts/local-postgres.ts')
    ).localPostgres('demo', Number(env.PG_DEMO_PORT || 56432))
const pool = new Pool({ connectionString: env.DATABASE_URL || local?.url, connectionTimeoutMillis: 5000 })
pool.on('error', () => console.error('Соединение с PostgreSQL прервано.'))
const core =
  mode === 'demo' ? await (await import('./demo/index.ts')).createDemoCore(pool) : liveCore(env.CORE_URL!)
const app = await makeApp(
  pool,
  {
    mode,
    origin,
    issuer: env.AUTH_ISSUER,
    resource: env.AUTH_RESOURCE,
    clientId: env.AUTH_CLIENT_ID,
    clientSecret: env.AUTH_CLIENT_SECRET,
    deviceBase: env.AUTH_DEVICE_BASE,
  },
  core
)
if (process.argv.includes('--dev')) {
  const vite = await (
    await import('vite')
  ).createServer({
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-dev-runtime',
        '@floating-ui/react',
        '@dnd-kit/core',
      ],
    },
    server: {
      middlewareMode: true,
      hmr: false,
      fs: {
        deny: [
          '**/.local/**',
          '**/server/**',
          '**/tests/**',
          '**/design/**',
          '**/.env*',
          '**/.git/**',
          '**/*.pem',
          '**/*.key',
        ],
      },
    },
  })
  app.use(vite.middlewares)
} else {
  serveBuild(app)
}

const server = app.listen(port, '127.0.0.1', () => {
  const source = mode === 'demo' ? 'локальные профили' : 'внешнее ядро'
  console.log('Teamboard · ' + source + ' · ' + origin)
})
async function stop() {
  server.close()
  await pool.end()
  await local?.db.stop()
  process.exit()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
