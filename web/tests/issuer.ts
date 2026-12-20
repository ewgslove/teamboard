import { createHash, randomUUID } from 'node:crypto'
import express from 'express'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import type { AuthOptions } from '../server/auth/index.ts'

export const resource = 'urn:core:internal'
export const scope = 'core:read:write'
export const userCode = 'W7KD-Q3RT'

// Локальный двойник сервера авторизации. Реальных аккаунтов и ключей нет.
export async function configureIssuer(app: express.Express, issuer: string, origin: string) {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const kid = randomUUID()
  const user = randomUUID()
  const clientSecret = randomUUID()
  const codes = new Map<string, string>()
  const refreshTokens = new Set<string>()
  const tracking = { provider: '', refreshes: 0, grants: 0, revoked: false, deviceUser: '', fault: '' }
  const options: AuthOptions = { issuer, clientId: 'web', clientSecret, resource, mode: 'live', origin }

  app.use(express.urlencoded({ extended: false }))
  app.get('/.well-known/oauth-authorization-server', (_req, res) =>
    res.json({
      issuer,
      authorization_endpoint: issuer + '/oauth2/authorize',
      token_endpoint: issuer + '/oauth2/token',
      jwks_uri: issuer + '/oauth2/jwks',
      revocation_endpoint: issuer + '/oauth2/revoke',
    })
  )
  app.get('/oauth2/jwks', async (_req, res) => res.json({ keys: [{ ...(await exportJWK(publicKey)), kid }] }))
  app.get('/oauth2/authorize', (req, res) => {
    if (req.query.resource !== resource || tracking.fault === 'invalid-target') {
      return res.redirect(origin + '/login/callback?error=invalid_target&state=' + req.query.state)
    }
    tracking.provider = String(req.query.idp_hint)
    const code = randomUUID()
    codes.set(code, String(req.query.code_challenge))
    res.redirect(origin + '/login/callback?code=' + code + '&state=' + req.query.state)
  })
  app.post('/oauth2/token', async (req, res) => {
    const { fault } = tracking
    const data = req.body
    if (
      req.headers['content-type'] !== 'application/x-www-form-urlencoded' ||
      data.client_id !== 'web' ||
      data.client_secret !== clientSecret ||
      data.resource !== resource
    ) {
      return res.status(400).json({ error: 'invalid_client' })
    }
    if (fault === 'unavailable') return res.sendStatus(503)
    if (data.grant_type === 'authorization_code') {
      tracking.grants++
      const pkce = createHash('sha256').update(data.code_verifier).digest('base64url')
      if (codes.get(data.code) !== pkce || data.redirect_uri !== origin + '/login/callback') {
        return res.status(400).json({ error: 'invalid_grant' })
      }
      codes.delete(data.code)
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
      scope,
    })
  })

  async function issueToken(audience: string, fault = '') {
    const now = Math.floor(Date.now() / 1000)
    const ttl = fault === 'expired' ? -1 : fault === 'short' ? 45 : 300
    let grantedScope = scope
    if (fault === 'scope') grantedScope = 'mcp:read:write'
    if (fault === 'extra-scope') grantedScope = 'admin:read:write ' + scope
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
  app.get('/oauth2/device/confirm', (req, res) => {
    if (req.query.user_code !== userCode) return res.status(400).json({ error: 'expired_token' })
    res.json({ status: 'pending', client_name: 'Telegram', scope, resource, irrelevant: 'hidden' })
  })
  app.post('/oauth2/device/confirm', (req, res) => {
    tracking.deviceUser = req.body.user_id
    if (
      req.headers['content-type'] !== 'application/x-www-form-urlencoded' ||
      req.body.user_code !== userCode
    ) {
      return res.status(400).json({ error: 'invalid_request' })
    }
    res.json({ status: req.body.action === 'approve' ? 'approved' : 'denied' })
  })
  return { options, tracking, user, issueToken }
}
