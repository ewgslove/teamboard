import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { AccountTokenRejected, createAccounts } from '../server/auth/accounts.ts'
import { createOAuth } from '../server/auth/oauth.ts'
import { ApiError } from '../shared/model.ts'
import { configureIssuer, resource } from './issuer.ts'

const status = (code: number) => (error: unknown) => error instanceof ApiError && error.status === code

test('AUT-13–15. Профили и выход с отдельным токеном сервера авторизации', async (t) => {
  const app = express()
  const users = express.Router()
  app.use('/users', users)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const issuer = 'http://127.0.0.1:' + addr.port
  const { options, user, issueToken } = await configureIssuer(app, issuer, 'https://web.test')
  const oauth = createOAuth(options)
  const accounts = createAccounts(oauth)
  const exchanged = await oauth.exchangeAccount({ userId: user, accessToken: await issueToken(resource) })
  const access = { userId: user, accountToken: exchanged.token }
  const withRole = { userId: user, accountToken: await issueToken(issuer, 'extra-scope') }
  const me = {
    user_id: user,
    display_name: 'Алёна',
    idp: 'github',
    system_role: 'user',
    created_at: 1700000000,
  }
  const member = { user_id: 'test-2', display_name: 'Иван' }
  const calls: string[] = []
  let code = 200
  let body: unknown
  users.use((req, res) => {
    calls.push(req.method + ' ' + req.originalUrl)
    const valid = [access, withRole].some((a) => req.headers.authorization === 'Bearer ' + a.accountToken)
    if (!valid) return res.sendStatus(401)
    if (Number(req.headers['content-length'] || 0) || req.headers['transfer-encoding']) {
      return res.sendStatus(400)
    }
    if (code === 302) return res.redirect('/users/unexpected')
    if (body === 'broken') return res.type('json').send('{')
    res.status(code).json(body)
  })

  await t.test('Свой профиль совпадает с сессией, системная роль не переносится на участника', async () => {
    body = { ...me, ignored: true }
    assert.deepEqual(await accounts.me(access), me)
    assert.deepEqual(await accounts.me(withRole), me)
    assert.equal(calls.at(-1), 'GET /users/me')
    body = { ...member, system_role: 'admin' }
    assert.deepEqual(await accounts.member(access, 'test-2'), { id: 'test-2', name: 'Иван' })
    assert.equal(calls.at(-1), 'GET /users/test-2')
    body = { ...member, display_name: null }
    assert.deepEqual(await accounts.member(access, 'test-2'), { id: 'test-2', name: '' })
  })

  await t.test('Чужой профиль, неполные данные и отсутствие участника различаются', async () => {
    body = { ...me, user_id: 'someone' }
    await assert.rejects(accounts.me(access), status(502))
    body = { ...me, system_role: undefined }
    await assert.rejects(accounts.me(access), status(502))
    body = 'broken'
    await assert.rejects(accounts.me(access), status(502))
    body = me
    await assert.rejects(accounts.member(access, 'test-2'), status(502))
    body = null
    await assert.rejects(accounts.member(access, 'test-2'), status(502))
    code = 404
    assert.equal(await accounts.member(access, 'test-2'), null)
    await assert.rejects(accounts.me(access), status(502))
    code = 403
    await assert.rejects(accounts.member(access, 'test-2'), status(403))
    code = 200
  })

  await t.test('Ошибки ID и токена останавливают запрос до обращения к /users', async () => {
    const before = calls.length
    for (const id of ['me', '', 'user/id', '..', 'a?b', 'a'.repeat(129)]) {
      await assert.rejects(accounts.member(access, id), status(400))
    }
    await assert.rejects(accounts.logoutAll({ ...access, userId: 'other' }), AccountTokenRejected)
    const boardToken = await issueToken(resource)
    await assert.rejects(accounts.logoutAll({ ...access, accountToken: boardToken }), AccountTokenRejected)
    for (const fault of ['client', 'scope', 'issuer', 'signature', 'expired', 'changed-user']) {
      const accountToken = await issueToken(issuer, fault)
      await assert.rejects(accounts.logoutAll({ userId: user, accountToken }), AccountTokenRejected)
    }
    assert.equal(calls.length, before)
  })

  await t.test('Выход по токену без ID в запросе. Повтор с нулём удалённых сессий успешен', async () => {
    for (const deleted_sessions of [2, 0]) {
      body = { deleted_sessions }
      assert.equal(await accounts.logoutAll(access), deleted_sessions)
      assert.equal(calls.at(-1), 'POST /users/me/logout')
    }
    for (const value of [-1, 0.5, '2', null]) {
      body = { deleted_sessions: value }
      await assert.rejects(accounts.logoutAll(access), status(502))
    }
  })

  await t.test('При отказе, перенаправлении или сбое сервер не сообщает об успешном выходе', async () => {
    body = { deleted_sessions: 1 }
    const before = calls.length
    code = 401
    await assert.rejects(accounts.logoutAll(access), AccountTokenRejected)
    const failures = [302, 403, 404, 405, 503]
    for (const failure of failures) {
      code = failure
      await assert.rejects(accounts.logoutAll(access), status(code === 403 ? 403 : 502))
    }
    assert.equal(calls.length, before + 1 + failures.length)
  })
})
