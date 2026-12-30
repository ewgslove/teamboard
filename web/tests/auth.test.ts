import { strict as assert } from 'node:assert'
import { configureIssuer, requestedScope, resource, scope, userCode } from './issuer.ts'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import express from 'express'
import { Pool } from 'pg'
import { makeApp } from '../server/app.ts'
import { liveCore } from '../server/live.ts'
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
  app.use(express.json(), express.urlencoded({ extended: false }), auth.router)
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
      headers: { cookie, 'Content-Type': post instanceof URLSearchParams ? 'application/x-www-form-urlencoded' : 'application/json' },
      method: post ? 'POST' : 'GET',
      body: post instanceof URLSearchParams ? post.toString() : JSON.stringify(post),
    })
  return { call, pool }
}

function cookieOf(res: Response, name: string) {
  const header = res.headers.getSetCookie().findLast((h) => h.startsWith(name + '='))
  assert.ok(header)
  assert.match(header, /HttpOnly/)
  assert.match(header, /Secure/)
  assert.match(header, /SameSite=Lax/)
  assert.ok(header.includes(name === 'auth_session_id' ? 'Path=/login;' : 'Path=/;'))
  return header.split(';')[0]
}

test('Локальные профили. Участники, решение об устройстве и завершение сессии', { skip: !database }, async (t) => {
  const { call } = await startWeb(t, { mode: 'demo', origin })
  const login = (userId: string, cookie = '') => call('/api/demo/login', cookie, { userId })
  assert.equal((await call('/who')).status, 401)
  assert.equal((await login('member-6')).status, 400)
  assert.equal((await call('/login/github')).headers.get('location'), '/?loginError=demo')
  const first = cookieOf(await login('member-1'), '__Host-tb_session')
  const device = '/api/device?user_code=' + userCode
  assert.equal((await call(device)).status, 401)
  assert.deepEqual(await (await call(device, first)).json(), {
    status: 'pending',
    client_name: 'Telegram',
    resource: 'urn:core:internal',
    scope: 'core:read:write',
  })
  const decide = (action: string) => call('/api/device', first, { user_code: userCode, action })
  assert.equal((await decide('unknown')).status, 400)
  assert.equal((await (await decide('deny')).json()).status, 'denied')
  assert.equal((await (await decide('approve')).json()).status, 'already_denied')
  assert.equal((await (await call(device, first)).json()).status, 'already_denied')
  const next = cookieOf(await login('member-2', first), '__Host-tb_session')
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
  async function begin(provider = 'github', cookie = '') {
    const start = await call('/login?type=' + provider, cookie)
    const browser = cookieOf(start, 'auth_session_id')
    const url = new URL(start.headers.get('location')!)
    assert.equal(url.origin, options.issuer)
    assert.equal(url.searchParams.get('idp_hint'), provider)
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('client_id'), options.clientId)
    assert.deepEqual(url.searchParams.getAll('resource'), ['urn:core:internal'])
    assert.equal(url.searchParams.get('scope'), requestedScope)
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
    assert.equal(result.headers.get('location'), '/home')
    return cookieOf(result, 'session_id')
  }

  await t.test('Проверка state, привязка к браузеру и защита от повторного callback', async () => {
    assert.equal((await call('/api/demo/login', '', { userId: 'member-1' })).status, 400)
    for (const invalid of ['other', 'missing', 'duplicate', 'mismatch']) {
      const { browser, path } = await begin()
      const wrong = invalid === 'other' ? (await begin()).browser : browser
      const url = invalid === 'missing' ? '/login/callback?code=any'
        : invalid === 'duplicate' ? path + '&state=x' : invalid === 'mismatch' ? path + 'x' : path
      const rejected = await second.call(url, wrong)
      assert.equal(rejected.status, 200)
      assert.match(await rejected.text(), /Не удалось подтвердить запрос/)
      assert.match(cookieOf(rejected, 'auth_session_id'), /=$/)
      if (wrong === browser) assert.equal((await call(path, browser)).status, 400)
    }
    assert.equal(tracking.grants, 0)
    const other = await begin()
    const cancel = other.path.replace(/code=[^&]+/, 'error=access_denied')
    assert.match(await (await call(cancel, other.browser)).text(), /Вы отменили вход/)
    const { browser, path } = await begin()
    const result = await second.call(path, browser)
    const sid = cookieOf(result, 'session_id')
    assert.equal((await call(path, browser)).status, 400)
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
    assert.equal(result.status, 200)
    assert.match(await result.text(), /Начните вход заново/)
    assert.equal(tracking.grants, grants)
    assert.ok(!result.headers.getSetCookie().some(c => c.startsWith('session_id=')))
    assert.equal((await call(path, browser)).status, 400)
  })

  await t.test('Повреждённые или чужие токены не создают сессию', async () => {
    const faults = [
      'client', 'audience', 'account', 'scope', 'extra-scope', 'issuer', 'signature', 'missing-key', 'expired',
    ]
    for (const fault of faults) {
      tracking.fault = fault
      const { browser, path } = await begin()
      const response = await call(path, browser)
      assert.equal(response.status, 500, fault)
      assert.match(await response.text(), /Не удалось подтвердить аккаунт/)
      assert.ok(!response.headers.getSetCookie().some(c => c.startsWith('session_id=')))
    }
    tracking.fault = ''
  })

  await t.test('Выход отменяет незавершённый вход. Два одинаковых callback не дают две сессии', async () => {
    const closed = await begin()
    await call('/api/logout', closed.browser, {})
    assert.equal((await second.call(closed.path, closed.browser)).status, 400)
    const { browser, path } = await begin()
    const callbacks = await Promise.all([call(path, browser), second.call(path, browser)])
    assert.deepEqual(callbacks.map((r) => r.status).sort(), [302, 400])
    const success = callbacks.find((r) => r.headers.get('location') === '/home')!
    await call('/api/logout', cookieOf(success, 'session_id'), {})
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

  await t.test('WEB-04, WEB-06 и WEB-08. Страница входа, неверный маршрут, права и разрешённые методы', async () => {
    const web = await makeApp(pool, options, liveCore(options.issuer!))
    const local = await listen(t, web)
    const get = (path: string, cookie = '') =>
      fetch(local + path, { redirect: 'manual', headers: { cookie } })
    assert.equal((await get('/home')).headers.get('location'), '/login')
    const entry = await get('/login')
    assert.match(entry.headers.get('content-type')!, /text\/html/)
    const html = await entry.text()
    for (const method of ['code', 'yandex', 'github']) assert.ok(html.includes('/login?type=' + method))
    for (const query of ['type=bad', 'type=code&type=code', 'type=code&other=1']) {
      assert.equal((await get('/login?' + query)).headers.get('location'), '/login')
    }
    const stale = await get('/api/workspace', 'session_id=' + 'x'.repeat(43))
    assert.equal(stale.status, 401)
    assert.deepEqual(await stale.json(), { error: 'unauthorized' })
    assert.match(cookieOf(stale, 'session_id'), /=$/)
    const unknown = await get('/api/unknown')
    assert.equal(unknown.status, 404)
    assert.deepEqual(await unknown.json(), { error: 'not_found' })
    const wrong = await get('/api/changes')
    assert.equal(wrong.status, 405)
    assert.equal(wrong.headers.get('allow'), 'POST')
    for (const path of ['/logout', '/logout/all', '/login/device/confirm']) {
      const disallowed = await get(path)
      assert.equal(disallowed.status, 405)
      assert.equal(disallowed.headers.get('allow'), 'POST')
      assert.equal(await disallowed.text(), '')
    }
    const head = await fetch(local + '/login/device', { method: 'HEAD', redirect: 'manual' })
    assert.equal(head.status, 405)
    assert.equal(head.headers.get('allow'), 'GET, POST')
    const sid = await login()
    assert.equal((await get('/login?type=code', sid)).headers.get('location'), '/home')
    const refused = await fetch(local + '/logout/all', { method: 'POST', headers: { cookie: sid } })
    assert.equal(refused.status, 403)
    assert.equal((await call('/who', sid)).status, 200)
    await call('/logout', sid, {})
  })

  await t.test('WEB-09–13. Продолжение входа, смена способа и однократное получение результата', async () => {
    const poll = '/login/code/poll'
    const a = await begin()
    const b = await begin('github', a.browser)
    assert.equal(a.browser, b.browser)
    assert.equal(new URL(a.path, origin).searchParams.get('state'), new URL(b.path, origin).searchParams.get('state'))
    assert.equal((await call(poll)).status, 401)
    assert.equal((await call(poll, b.browser)).status, 400)
    const code = await call('/login?type=code', b.browser)
    assert.equal(cookieOf(code, 'auth_session_id'), b.browser)
    const first = tracking.userCode
    const next = await second.call('/login?type=code', b.browser)
    assert.notEqual(first, tracking.userCode)
    const body = await next.text()
    assert.ok(body.includes(tracking.userCode))
    assert.doesNotMatch(body, /device_code|code_verifier|access_token/)
    const count = tracking.polls
    const responses = await Promise.all([call(poll, b.browser), second.call(poll, b.browser)])
    assert.deepEqual((await Promise.all(responses.map(r => r.json()))).map(x => x.status).sort(), ['pending', 'slow_down'])
    assert.equal(tracking.polls, count + 1)
    const { rows } = await pool.query('SELECT poll_seconds FROM web_login_attempts WHERE device_code IS NOT NULL')
    assert.equal(rows[0].poll_seconds, tracking.interval + 5)
    await pool.query("UPDATE web_login_attempts SET code_until = 'epoch' WHERE device_code IS NOT NULL")
    assert.deepEqual(await (await call(poll, b.browser)).json(), { status: 'expired', redirect: '/login' })
    assert.equal((await call(poll, b.browser)).status, 401)
    for (const [fault, status] of [['expired_token', 'expired'], ['access_denied', 'denied']]) {
      const current = cookieOf(await call('/login?type=code'), 'auth_session_id')
      tracking.fault = fault
      assert.deepEqual(await (await second.call(poll, current)).json(), { status, redirect: '/login' })
      assert.equal((await call(poll, current)).status, 401)
      tracking.fault = ''
    }
  })

  await t.test('WEB-14–17. Два устройства, кэш профиля и сбой выхода на всех устройствах', async () => {
    const existing = await login()
    const fresh = cookieOf(await second.call('/login?type=code'), 'auth_session_id')
    const url = '/login/device'
    const preview = new URLSearchParams({ user_code: tracking.userCode })
    const approve = new URLSearchParams({ user_code: tracking.userCode, action: 'approve' })
    assert.equal((await call(url)).headers.get('location'), '/login')
    assert.equal((await call(url, existing, {})).status, 400)
    assert.equal((await call(url + '/confirm', existing, preview)).status, 400)
    const count = tracking.exchanges
    assert.match(await (await call(url, existing, preview)).text(), /Подтвердите вход/)
    assert.match(await (await second.call(url + '/confirm', existing, approve)).text(), /Вход одобрен/)
    assert.equal(tracking.exchanges, count + 1)
    const poll = '/login/code/poll'
    const results = await Promise.all([call(poll, fresh), second.call(poll, fresh)])
    const grant = results.find(r => r.status === 200)!
    assert.deepEqual(await grant.json(), { status: 'success', redirect: '/home' })
    assert.equal(results.filter(r => r.status === 401).length, 1)
    const another = cookieOf(grant, 'session_id')
    assert.equal((await call('/who', another)).status, 200)
    tracking.fault = 'unavailable'
    const localOnly = await second.call('/logout/all', existing, {})
    tracking.fault = ''
    assert.equal(localOnly.headers.get('location'), '/login')
    assert.match(localOnly.headers.get('set-cookie')!, /logout_notice=local/)
    assert.equal((await call('/who', existing)).status, 401)
    assert.equal((await call('/who', another)).status, 200)
    const third = await login()
    const all = await call('/logout/all', another, {})
    assert.equal(all.headers.get('location'), '/login')
    assert.equal((await second.call('/who', third)).status, 401)
    assert.equal((await call('/who', another)).status, 401)
  })

  await t.test('Истёкшая сессия не даёт доступ даже с валидным JWT', async () => {
    const sid = await login()
    await pool.query('UPDATE web_sessions SET expires_at = now() WHERE user_id = $1', [user])
    assert.equal((await second.call('/who', sid)).status, 401)
    await call('/api/logout', sid, {})
  })
})
