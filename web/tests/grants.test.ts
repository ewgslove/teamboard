import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import express from 'express'
import { createAccounts } from '../server/auth/accounts.ts'
import { createOAuth, formHeaders, InvalidGrant, InvalidToken, randomKey } from '../server/auth/oauth.ts'
import { configureIssuer, requestedScope, resource } from './issuer.ts'

async function setup(t: TestContext) {
  const app = express()
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const issuer = 'http://127.0.0.1:' + address.port
  const fixture = await configureIssuer(app, issuer, 'https://web.test')
  return { ...fixture, issuer, oauth: createOAuth(fixture.options) }
}

test('AUT-30. Обмен проверяет владельца, ресурс, тип токена и оба срока действия', async (t) => {
  const { oauth, user, issuer, tracking, issueToken } = await setup(t)
  const actor = { userId: user, accessToken: await issueToken(resource) }
  await assert.rejects(oauth.exchangeAccount({ userId: user }), InvalidToken)
  await assert.rejects(oauth.exchangeAccount({ ...actor, userId: 'other' }), InvalidToken)
  await assert.rejects(oauth.exchangeAccount({ userId: user, accessToken: await issueToken(issuer) }), InvalidToken)
  assert.equal(tracking.exchanges, 0)
  for (const [fault, ttl] of [['short-response', 120], ['short', 45]] as const) {
    tracking.fault = fault
    const result = await oauth.exchangeAccount(actor)
    const remaining = (result.validUntil.getTime() - Date.now()) / 1000
    assert.ok(remaining > ttl - 10 && remaining <= ttl)
    assert.equal(await oauth.verifyAccountToken(user, result.token), issuer)
  }
  for (const fault of ['client', 'scope', 'issuer', 'signature', 'expired', 'changed-user', 'audience', 'wrong-type']) {
    tracking.fault = fault
    await assert.rejects(oauth.exchangeAccount(actor), InvalidToken, fault)
  }
  tracking.fault = 'revoked'
  await assert.rejects(oauth.exchangeAccount(actor), InvalidGrant)
  assert.equal(tracking.refreshes, 0)
})

test('WEB-08 и WEB-09. Проверка адреса, ожидание, отказ, одобрение и однократная выдача сессии', async (t) => {
  const { oauth, options, user, tracking, issueToken } = await setup(t)
  const actor = { userId: user, accessToken: await issueToken(resource) }
  const { token } = await oauth.exchangeAccount(actor)
  const headers = { ...formHeaders, Authorization: 'Bearer ' + token }
  const verifier = randomKey()
  tracking.fault = 'bad-link'
  await assert.rejects(oauth.startDevice(verifier), /адрес ввода кода/)
  tracking.fault = ''
  for (const action of ['deny', 'approve']) {
    const device = await oauth.startDevice(verifier)
    assert.equal(device.verificationUri, options.origin + '/login/device?user_code=' + device.userCode)
    assert.equal(device.expiresIn, 300)
    assert.equal(device.interval, tracking.interval)
    await assert.rejects(oauth.pollDevice(device.deviceCode, randomKey()), InvalidGrant)
    const poll = () => oauth.pollDevice(device.deviceCode, verifier)
    assert.equal(await poll(), 'authorization_pending')
    tracking.fault = 'slow_down'
    assert.equal(await poll(), 'slow_down')
    tracking.fault = ''
    const body = new URLSearchParams({ user_code: device.userCode, action })
    const confirmation = await fetch(oauth.deviceUrl, { method: 'POST', headers, body })
    assert.equal(confirmation.status, 200)
    await confirmation.body?.cancel()
    if (action === 'deny') {
      assert.equal(await poll(), 'access_denied')
    } else {
      tracking.fault = 'granted-admin'
      const session = await poll()
      assert.ok(typeof session !== 'string')
      assert.equal(session.userId, user)
      assert.equal(session.scope, requestedScope)
      assert.equal(session.expiresIn, 300)
      tracking.fault = ''
      assert.equal(await createAccounts(oauth).logoutAll({ userId: user, accountToken: token }), 1)
      await assert.rejects(oauth.refresh(session.refreshToken), InvalidGrant)
    }
    await assert.rejects(poll(), InvalidGrant)
  }
})
