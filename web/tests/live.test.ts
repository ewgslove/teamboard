import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { test, type TestContext } from 'node:test'
import express from 'express'
import { createOAuth } from '../server/auth/oauth.ts'
import { liveCore } from '../server/live.ts'
import { ApiError, type Change } from '../shared/model.ts'

// Каждый тест получает свободный порт на этом компьютере. База и реальные ключи не нужны.
async function listen(t: TestContext, app: express.Express) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return 'http://127.0.0.1:' + address.port
}

const me = { id: 'student', name: 'Ирина' }
const actor = { userId: me.id, accessToken: 'test-token' }
const empty = { me, people: [], projects: [], invites: [] }
const change: Change = { requestId: randomUUID(), command: { type: 'createProject', name: 'Практика' } }
const status = (code: number) => (error: unknown) =>
  error instanceof ApiError && error.status === code && !error.message.includes(actor.accessToken)

test('Live. Чтение, запись и файл используют адрес ядра и Bearer', async (t) => {
  const project = { id: 'course', name: 'Практика', members: [{ ...me, role: 'owner' }], boards: [] }
  const result = { id: project.id, workspace: { ...empty, projects: [project] } }
  const file = { name: 'Отчёт.txt', base64: Buffer.from('КФУ').toString('base64') }
  const app = express()
  let received: unknown
  app.use(express.json(), (req, res, next) => {
    if (req.get('Authorization') !== 'Bearer ' + actor.accessToken) return res.sendStatus(401)
    next()
  })
  app.get('/v1/workspace', (_req, res) => res.json({ ...empty, internal: 'скрыто' }))
  app.post('/v1/changes', (req, res) => {
    received = req.body
    res.json(result)
  })
  app.get('/v1/files/report-1', (_req, res) => res.json(file))

  const core = liveCore((await listen(t, app)) + '/v1')
  assert.deepEqual(await core.read(actor), empty)
  assert.deepEqual(await core.change(actor, change), result)
  assert.deepEqual(received, change)
  assert.deepEqual(await core.attachment(actor, 'report-1'), file)
})

test('Live. Без токена нет запроса, при отказе сохраняется код ошибки', async (t) => {
  const app = express()
  let requests = 0
  let refusal = 401
  app.use((_req, res) => {
    requests++
    res.status(refusal).json({ error: actor.accessToken })
  })
  const core = liveCore(await listen(t, app))
  await assert.rejects(core.read({ userId: me.id }), status(401))
  assert.equal(requests, 0)
  for (const code of [401, 403, 409, 502, 503]) {
    refusal = code
    await assert.rejects(core.change(actor, change), status(code === 503 ? 502 : code))
  }
  assert.equal(requests, 5)
})

test('Live. Повреждённые данные и перенаправление дают 502', async (t) => {
  const app = express()
  app.get('/workspace', (_req, res) => res.json({ ...empty, projects: null }))
  app.post('/changes', (_req, res) => res.json({ workspace: empty })) // Нет id результата.
  app.get('/files/broken', (_req, res) => res.json({ name: 'a', base64: '???' }))
  app.get('/files/old', (_req, res) => res.redirect('/files/new'))
  app.get('/files/new', (_req, res) => res.json({ name: 'a', base64: 'YQ==' }))
  const core = liveCore(await listen(t, app))
  await assert.rejects(core.read(actor), status(502))
  await assert.rejects(core.change(actor, change), status(502))
  await assert.rejects(core.attachment(actor, 'broken'), status(502))
  await assert.rejects(core.attachment(actor, 'old'), status(502))
})

test('Live. Обрыв соединения не включает демо, повтор читает данные ядра', async (t) => {
  const app = express()
  let online = false
  app.get('/workspace', (req, res) => {
    if (!online) return req.socket.destroy()
    res.json(empty)
  })
  const core = liveCore(await listen(t, app))
  await assert.rejects(core.read(actor), status(502))
  online = true
  assert.deepEqual(await core.read(actor), empty)
})

test('AUT-20. Пример настроек Web указывает на ядро, опечатки видны до начала входа', () => {
  const example = parseEnv(readFileSync(new URL('../.env.example', import.meta.url), 'utf8'))
  assert.equal(example.AUTH_RESOURCE, 'urn:core:internal')
  const options = {
    mode: 'live' as const,
    origin: 'https://web.test',
    issuer: 'https://auth.test',
    clientId: 'web',
  }
  assert.doesNotThrow(() => createOAuth({ ...options, resource: example.AUTH_RESOURCE }))
  for (const resource of [
    'urn:corp:internal',
    'urn:cor\u0435:internal',
    'urn:core:internal ',
    'invalid',
    options.issuer,
    options.issuer + '/',
  ]) {
    assert.throws(() => createOAuth({ ...options, resource }), /AUTH_RESOURCE/)
  }
})

test('AUT-26. При общем AUTH_ISSUER и APP_ORIGIN нужен отдельный AUTH_DEVICE_BASE', async (t) => {
  const app = express()
  const origin = await listen(t, app)
  const options = { mode: 'live' as const, origin, issuer: origin, clientId: 'web', resource: 'urn:test' }
  assert.throws(() => createOAuth(options), /AUTH_DEVICE_BASE/)
  assert.throws(() => createOAuth({ ...options, deviceBase: origin + '/' }), /AUTH_DEVICE_BASE/)

  app.get('/.well-known/oauth-authorization-server', (_req, res) =>
    res.json({
      issuer: origin,
      authorization_endpoint: origin + '/authorize',
      token_endpoint: origin + '/token',
      jwks_uri: origin + '/keys',
    })
  )
  const deviceBase = await listen(t, express())
  const oauth = createOAuth({ ...options, deviceBase })
  assert.equal(oauth.deviceUrl, deviceBase + '/oauth2/device/confirm')
  const url = new URL(await oauth.authorize('github', 'test-state', 'test-verifier'))
  assert.equal(url.origin, origin)
  assert.equal(url.searchParams.get('resource'), options.resource)
  assert.equal(url.searchParams.get('redirect_uri'), origin + '/login/callback')
})
