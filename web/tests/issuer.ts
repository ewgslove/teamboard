import { createHash, randomUUID } from 'node:crypto'
import express from 'express'
import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose'
import type { AuthOptions } from '../server/auth/index.ts'

export const resource = 'urn:core:internal'
export const scope = 'core:read:write'
export const requestedScope = scope + ' admin:read:write'
export const userCode = 'W7KD-Q3RT'
const accessType = 'urn:ietf:params:oauth:token-type:access_token'

interface Device {
  userCode: string
  challenge: string
  state: 'pending' | 'approved' | 'denied'
}

// Локальный двойник сервера авторизации. Реальных аккаунтов и ключей нет.
export async function configureIssuer(app: express.Express, issuer: string, origin: string) {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const kid = randomUUID()
  const user = randomUUID()
  const clientSecret = randomUUID()
  const codes = new Map<string, string>()
  const refreshTokens = new Set<string>()
  const devices = new Map<string, Device>()
  const telegram: Device = { userCode, challenge: '', state: 'pending' }
  const tracking = {
    provider: '',
    refreshes: 0,
    grants: 0,
    revoked: false,
    deviceUser: '',
    fault: '',
    exchanges: 0,
    userCode: '',
    starts: 0,
    interval: 1,
    polls: 0,
    logoutAll: 0,
  }
  const options: AuthOptions = { issuer, clientId: 'web', clientSecret, resource, mode: 'live', origin }

  app.use(express.urlencoded({ extended: false }))
  app.get('/.well-known/oauth-authorization-server', (_req, res) =>
    res.json({
      issuer,
      authorization_endpoint: issuer + '/oauth2/authorize',
      device_authorization_endpoint: issuer + '/oauth2/device/authorize',
      token_endpoint: issuer + '/oauth2/token',
      jwks_uri: issuer + '/oauth2/jwks',
      revocation_endpoint: issuer + '/oauth2/revoke',
    })
  )
  app.get('/oauth2/jwks', async (_req, res) => res.json({ keys: [{ ...(await exportJWK(publicKey)), kid }] }))
  app.get('/oauth2/authorize', (req, res) => {
    if (
      req.query.resource !== resource ||
      req.query.scope !== requestedScope ||
      tracking.fault === 'invalid-target'
    ) {
      return res.redirect(origin + '/login/callback?error=invalid_target&state=' + req.query.state)
    }
    tracking.provider = String(req.query.idp_hint)
    const code = randomUUID()
    codes.set(code, String(req.query.code_challenge))
    res.redirect(origin + '/login/callback?code=' + code + '&state=' + req.query.state)
  })
  app.post(['/oauth2/token', '/oauth2/device/authorize'], (req, res, next) => {
    if (
      req.get('Content-Type') !== 'application/x-www-form-urlencoded' ||
      req.body.client_id !== 'web' ||
      req.body.client_secret !== clientSecret
    ) {
      return res.status(400).json({ error: 'invalid_client' })
    }
    if (tracking.fault === 'unavailable') return res.sendStatus(503)
    next()
  })
  app.post('/oauth2/device/authorize', (req, res) => {
    const data = req.body
    if (
      data.resource !== resource ||
      data.scope !== requestedScope ||
      !data.code_challenge ||
      data.code_challenge_method !== 'S256' ||
      'code_verifier' in data
    ) {
      return res.status(400).json({ error: 'invalid_request' })
    }
    const device = randomUUID()
    const digits = (tracking.starts++).toString(8).padStart(4, '0')
    const code = 'K7QF-' + digits.replace(/\d/g, (digit) => String(Number(digit) + 2))
    devices.set(device, { userCode: code, challenge: data.code_challenge, state: 'pending' })
    tracking.userCode = code
    const page = issuer + '/oauth2/device/confirm'
    res.json({
      user_code: code,
      device_code: device,
      interval: tracking.interval,
      expires_in: 300,
      verification_uri: page,
      verification_uri_complete:
        (tracking.fault === 'bad-link' ? 'https://other.test' : page) + '?user_code=' + code,
    })
  })

  async function owns(token: string, audience: string) {
    if (!token) return false
    const verified = await jwtVerify(token, publicKey, { issuer, audience, subject: user }).catch(() => null)
    return (
      verified?.payload.client_id === 'web' &&
      (verified.payload.scope === scope || verified.payload.scope === requestedScope)
    )
  }
  app.post('/oauth2/token', async (req, res) => {
    const { fault } = tracking
    const data = req.body
    if (data.grant_type === 'urn:ietf:params:oauth:grant-type:token-exchange') {
      tracking.exchanges++
      if (
        data.subject_token_type !== accessType ||
        data.scope !== scope ||
        data.resource !== issuer ||
        !(await owns(data.subject_token, resource)) ||
        fault === 'revoked'
      ) {
        return res.status(400).json({ error: 'invalid_grant' })
      }
      return res.json({
        token_type: 'Bearer',
        issued_token_type: fault === 'wrong-type' ? 'unknown' : accessType,
        access_token: await issueToken(issuer, fault),
        expires_in: fault === 'short-response' ? 120 : 300,
        scope,
      })
    }
    if (data.resource !== resource) return res.status(400).json({ error: 'invalid_target' })
    if (data.grant_type === 'authorization_code') {
      tracking.grants++
      const pkce = createHash('sha256').update(data.code_verifier).digest('base64url')
      if (codes.get(data.code) !== pkce || data.redirect_uri !== origin + '/login/callback') {
        return res.status(400).json({ error: 'invalid_grant' })
      }
      codes.delete(data.code)
    } else if (data.grant_type === 'urn:ietf:params:oauth:grant-type:device_code') {
      tracking.polls++
      const current = devices.get(data.device_code)
      const challenge = createHash('sha256').update(data.code_verifier).digest('base64url')
      if (!current || current.challenge !== challenge) return res.status(400).json({ error: 'invalid_grant' })
      if (['slow_down', 'expired_token', 'access_denied'].includes(fault)) {
        return res.status(400).json({ error: fault })
      }
      if (current.state === 'pending') return res.status(400).json({ error: 'authorization_pending' })
      devices.delete(data.device_code)
      if (current.state === 'denied') return res.status(400).json({ error: 'access_denied' })
    } else {
      tracking.refreshes++
      if (
        data.grant_type !== 'refresh_token' ||
        !refreshTokens.delete(data.refresh_token) ||
        fault === 'revoked'
      ) {
        return res.status(400).json({ error: 'invalid_grant' })
      }
    }
    const token = await issueToken(fault === 'account' ? issuer : resource, fault)
    const refresh = randomUUID()
    refreshTokens.add(refresh)
    res.json({
      token_type: 'Bearer',
      access_token: token,
      refresh_token: refresh,
      expires_in: fault === 'short-response' ? 120 : 300,
      scope: fault === 'granted-admin' ? requestedScope : scope,
    })
  })

  async function issueToken(audience: string, fault = '') {
    const now = Math.floor(Date.now() / 1000)
    const ttl = fault === 'expired' ? -1 : fault === 'short' ? 45 : 300
    let grantedScope = scope
    if (fault === 'scope') grantedScope = 'mcp:read:write'
    if (fault === 'extra-scope') grantedScope = 'admin:read:write ' + scope
    if (fault === 'granted-admin') grantedScope = requestedScope
    let token = await new SignJWT({
      scope: grantedScope,
      client_id: fault === 'client' ? 'unknown' : 'web',
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: fault === 'missing-key' ? undefined : kid })
      .setIssuer(fault === 'issuer' ? 'https://other.test' : issuer)
      .setAudience(fault === 'audience' ? 'another-resource' : audience)
      .setSubject(fault === 'changed-user' ? randomUUID() : user)
      .setJti(randomUUID())
      .setIssuedAt(now)
      .setExpirationTime(now + ttl)
      .sign(privateKey)
    if (fault === 'signature') {
      const start = token.lastIndexOf('.') + 1
      token = token.slice(0, start) + (token[start] === 'A' ? 'B' : 'A') + token.slice(start + 1)
    }
    return token
  }

  app.post('/oauth2/revoke', (req, res) => {
    tracking.revoked = refreshTokens.delete(req.body.token)
    res.sendStatus(200)
  })
  app.use(['/oauth2/device/confirm', '/users/me/logout'], async (req, res, next) => {
    const auth = req.get('Authorization')
    if (!auth?.startsWith('Bearer ') || !(await owns(auth.slice(7), issuer))) return res.sendStatus(401)
    if (tracking.fault === 'unavailable') return res.sendStatus(503)
    next()
  })
  app.post('/users/me/logout', (req, res) => {
    if (Number(req.get('Content-Length') || 0) || req.get('Transfer-Encoding')) return res.sendStatus(400)
    tracking.logoutAll++
    const deleted_sessions = refreshTokens.size
    refreshTokens.clear()
    res.json({ deleted_sessions })
  })
  app.all('/oauth2/device/confirm', (req, res) => {
    const code = req.method === 'GET' ? req.query.user_code : req.body.user_code
    const device = code === userCode ? telegram : [...devices.values()].find((d) => d.userCode === code)
    if (!device) return res.status(400).json({ error: 'expired_token' })
    if (device.state !== 'pending') return res.json({ status: 'already_' + device.state })
    if (req.method === 'GET') {
      const client_name = device === telegram ? 'Telegram' : 'Tandem'
      return res.json({ status: 'pending', client_name, scope, resource, irrelevant: 'hidden' })
    }
    if (
      req.method !== 'POST' ||
      req.get('Content-Type') !== 'application/x-www-form-urlencoded' ||
      'user_id' in req.body ||
      !['approve', 'deny'].includes(req.body.action)
    ) {
      return res.status(400).json({ error: 'invalid_request' })
    }
    tracking.deviceUser = user
    device.state = req.body.action === 'approve' ? 'approved' : 'denied'
    res.json({ status: device.state })
  })
  return { options, tracking, user, issueToken }
}
