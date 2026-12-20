import { strict as assert } from 'node:assert'
import { configureIssuer, resource, scope, userCode } from './issuer.ts'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import express from 'express'
import { Pool } from 'pg'
import { createAuth, type AuthOptions } from '../server/auth/index.ts'

const database = process.env.TEST_DATABASE_URL
const origin = 'https://web.test'

async function listen(t: TestContext, app: express.Express) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return 'http://127.0.0.1:' + address.port
}

async function startWeb(t: TestContext, options: AuthOptions) {
  const pool = new Pool({ connectionString: database })
  t.after(() => pool.end())
  const auth = await createAuth(pool, options)
  const app = express()
  app.use(express.json(), auth.router)
  app.get('/who', async (req, res) => {
    const user = await auth.session(req)
    if (!user) return res.sendStatus(401)
    res.json({ id: user.userId, hasToken: Boolean(user.accessToken) })
  })
  const errors: express.ErrorRequestHandler = (_error, _req, res, _next) => res.sendStatus(502)
  app.use(errors)
  const base = await listen(t, app)
  const call = (path: string, cookie = '', post?: object) =>
    fetch(base + path, {
      redirect: 'manual',
      headers: { cookie, 'Content-Type': 'application/json' },
      method: post ? 'POST' : 'GET',
      body: JSON.stringify(post),
    })
  return { call, pool }
}

function cookieOf(res: Response, name: string) {
  const header = res.headers.getSetCookie().findLast((h) => h.startsWith('__Host-tb_' + name + '='))
  assert.ok(header)
  assert.match(header, /HttpOnly/)
  assert.match(header, /Secure/)
  assert.match(header, /SameSite=Lax/)
  assert.match(header, /Path=\//)
  return header.split(';')[0]
}

test('Демо. Участники, решение об устройстве и завершение сессии', { skip: !database }, async (t) => {
  const { call } = await startWeb(t, { mode: 'demo', origin })
  const login = (userId: string, cookie = '') => call('/api/demo/login', cookie, { userId })
  assert.equal((await call('/who')).status, 401)
  assert.equal((await login('member-6')).status, 400)
  assert.equal((await call('/login/github')).headers.get('location'), '/?loginError=demo')
  const first = cookieOf(await login('member-1'), 'session')
  const device = '/api/device?user_code=' + userCode
  assert.equal((await call(device)).status, 401)
  assert.deepEqual(await (await call(device, first)).json(), {
    status: 'pending',
    client_name: 'Telegram (демо)',
    resource: 'urn:core:internal',
    scope: 'core:read:write',
  })
  const decide = (action: string) => call('/api/device', first, { user_code: userCode, action })
  assert.equal((await decide('unknown')).status, 400)
  assert.equal((await (await decide('deny')).json()).status, 'denied')
  assert.equal((await (await decide('approve')).json()).status, 'already_denied')
  assert.equal((await (await call(device, first)).json()).status, 'already_denied')
  const next = cookieOf(await login('member-2', first), 'session')
  assert.equal((await call('/who', first)).status, 401)
  assert.deepEqual(await (await call('/who', next)).json(), { id: 'member-2', hasToken: false })
  assert.equal((await (await call(device, next)).json()).status, 'pending')
  assert.equal((await call('/api/logout', next, {})).status, 204)
  assert.equal((await call('/who', next)).status, 401)
})

test('OAuth ядра. Два экземпляра Web, общий PostgreSQL и проверка JWT', { skip: !database }, async (t) => {
  const app = express()
  const { options, tracking, user } = await configureIssuer(app, await listen(t, app), origin)
  const { call, pool } = await startWeb(t, options)
  const second = await startWeb(t, options)
  async function expireAccess() {
    // Проверка срока идёт по часам Node. На Windows now() из PostgreSQL иногда чуть впереди.
    const result = await pool.query("UPDATE web_sessions SET valid_until = 'epoch' WHERE user_id = $1", [user])
    assert.equal(result.rowCount, 1)
  }
  async function begin(provider = 'github') {
    const start = await call('/login/' + provider)
    const browser = cookieOf(start, 'login')
    const url = new URL(start.headers.get('location')!)
    assert.equal(url.origin, options.issuer)
    assert.equal(url.searchParams.get('idp_hint'), provider)
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('client_id'), options.clientId)
    assert.deepEqual(url.searchParams.getAll('resource'), ['urn:core:internal'])
    assert.equal(url.searchParams.get('scope'), scope)
    assert.equal(url.searchParams.get('redirect_uri'), origin + '/login/callback')
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(url.searchParams.get('client_secret'), null)
    assert.equal(url.searchParams.get('code_verifier'), null)
    const response = await fetch(url, { redirect: 'manual' })
    const callback = new URL(response.headers.get('location')!)
    return { browser, path: callback.pathname + callback.search }
  }
  async function login(provider = 'github') {
    const { browser, path } = await begin(provider)
    const result = await second.call(path, browser)
    assert.equal(result.headers.get('location'), '/')
    return cookieOf(result, 'session')
  }

  await t.test('Проверка state, привязка к браузеру и защита от повторного callback', async () => {
    assert.equal((await call('/api/demo/login', '', { userId: 'member-1' })).status, 400)
    const { browser, path } = await begin()
    const other = await begin()
    for (const [url, cookie] of [
      [path, other.browser],
      [path + '&state=x', browser],
      [path + 'x', browser],
    ]) {
      assert.equal((await second.call(url, cookie)).headers.get('location'), '/?loginError=state')
    }
    assert.equal(tracking.grants, 0)
    const cancel = other.path.replace(/code=[^&]+/, 'error=access_denied')
    assert.equal((await call(cancel, other.browser)).headers.get('location'), '/?loginError=denied')
    const result = await second.call(path, browser)
    const sid = cookieOf(result, 'session')
    assert.equal((await call(path, browser)).headers.get('location'), '/?loginError=state')
    assert.equal(tracking.grants, 1)
    assert.deepEqual(await (await call('/who', sid)).json(), { id: user, hasToken: true })
    await call('/api/logout', sid, {})
    assert.ok(tracking.revoked)
    assert.equal((await second.call('/who', sid)).status, 401)
  })

  await t.test('AUT-20. При invalid_target нет ни обмена кода, ни сессии', async () => {
    const grants = tracking.grants
    tracking.fault = 'invalid-target'
    const { browser, path } = await begin('yandex')
    tracking.fault = ''
    const result = await second.call(path, browser)
    assert.equal(result.headers.get('location'), '/?loginError=invalid')
    assert.equal(tracking.grants, grants)
    assert.ok(!result.headers.get('set-cookie')?.includes('tb_session='))
    assert.equal((await call(path, browser)).headers.get('location'), '/?loginError=state')
  })

  await t.test('Повреждённые или чужие токены не создают сессию', async () => {
    const faults = [
      'client', 'audience', 'account', 'scope', 'extra-scope', 'issuer', 'signature', 'missing-key', 'expired',
    ]
    for (const fault of faults) {
      tracking.fault = fault
      const { browser, path } = await begin()
      const response = await call(path, browser)
      assert.equal(response.headers.get('location'), '/?loginError=invalid', fault)
      assert.ok(!response.headers.get('set-cookie')?.includes('tb_session='))
    }
    tracking.fault = ''
  })

  await t.test('Выход отменяет незавершённый вход. Два одинаковых callback не дают две сессии', async () => {
    const closed = await begin()
    await call('/api/logout', closed.browser, {})
    assert.equal(
      (await second.call(closed.path, closed.browser)).headers.get('location'),
      '/?loginError=state'
    )
    const { browser, path } = await begin()
    const callbacks = await Promise.all([call(path, browser), second.call(path, browser)])
    const redirects = callbacks.map((r) => r.headers.get('location')).sort()
    assert.deepEqual(redirects, ['/', '/?loginError=state'])
    const success = callbacks.find((r) => r.headers.get('location') === '/')!
    await call('/api/logout', cookieOf(success, 'session'), {})
  })

  await t.test('Яндекс ID, обе границы срока, параллельное обновление и отзыв', async () => {
    const sid = await login('yandex')
    async function remaining() {
      const row = await pool.query('SELECT valid_until FROM web_sessions WHERE user_id = $1', [user])
      return (row.rows[0].valid_until.getTime() - Date.now()) / 1000
    }
    const first = await remaining()
    assert.ok(first > 280 && first <= 300)
    await expireAccess()
    tracking.fault = 'short'
    const responses = await Promise.all([call('/who', sid), second.call('/who', sid), call('/who', sid)])
    assert.ok(responses.every((r) => r.ok))
    assert.equal(tracking.refreshes, 1)
    const secondTTL = await remaining()
    assert.ok(secondTTL > 30 && secondTTL <= 45)
    await expireAccess()
    tracking.fault = 'short-response'
    assert.equal((await second.call('/who', sid)).status, 200)
    const shorterResponse = await remaining()
    assert.ok(shorterResponse > 100 && shorterResponse <= 120)
    await expireAccess()
    tracking.fault = 'unavailable'
    assert.equal((await second.call('/who', sid)).status, 502)
    tracking.fault = ''
    assert.equal((await call('/who', sid)).status, 200)
    await expireAccess()
    tracking.fault = 'revoked'
    assert.equal((await call('/who', sid)).status, 401)
    assert.equal((await second.call('/who', sid)).status, 401)
    tracking.fault = ''
  })

  await t.test('AUT-26. Подтверждает именно вошедший пользователь', async () => {
    const sid = await login()
    const info = await call('/api/device?user_code=' + userCode, sid)
    assert.deepEqual(await info.json(), { status: 'pending', client_name: 'Telegram', scope, resource })
    const expired = await call('/api/device?user_code=W7KD-Q3RW', sid)
    assert.equal((await expired.json()).code, 'expired_token')
    const result = await call('/api/device', sid, {
      user_code: userCode,
      action: 'approve',
      user_id: 'another',
    })
    assert.deepEqual(await result.json(), { status: 'approved' })
    assert.equal(tracking.deviceUser, user)
    await expireAccess()
    tracking.fault = 'changed-user'
    assert.equal((await second.call('/who', sid)).status, 401)
    tracking.fault = ''
  })

  await t.test('Истёкшая сессия не даёт доступ даже с валидным JWT', async () => {
    const sid = await login()
    await pool.query('UPDATE web_sessions SET expires_at = now() WHERE user_id = $1', [user])
    assert.equal((await second.call('/who', sid)).status, 401)
    await call('/api/logout', sid, {})
  })
})
