import { createHash, randomBytes } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'

export interface AuthOptions {
  mode: 'demo' | 'live'
  origin: string
  issuer?: string
  clientId?: string
  clientSecret?: string
  resource?: string
  deviceBase?: string
}

export interface Tokens {
  userId: string
  accessToken: string
  refreshToken: string
  validUntil: Date
}

// invalid_grant требует нового входа. Сетевой сбой не должен стирать сессию.
export class InvalidGrant extends Error {}

export const randomKey = () => randomBytes(32).toString('base64url')
export const digest = (text: string) => createHash('sha256').update(text).digest('base64url')

export const coreResource = 'urn:core:internal'
const scope = 'core:read:write'
const tokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  token_type: z.literal('Bearer'),
  expires_in: z.number().int().positive(),
  scope: z.literal(scope),
})

function trustedOrigin(value: string) {
  const url = new URL(value)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('Вход по HTTP допускается только на локальном компьютере')
  }
  if (url.origin !== value.replace(/\/$/, '')) throw new Error('Нужен адрес сервера без пути')
  return url.origin
}

export const requestOptions = () => ({ redirect: 'error' as const, signal: AbortSignal.timeout(5000) })
export const formHeaders = { 'Content-Type': 'application/x-www-form-urlencoded' }

// AUT-06. Даже адреса из discovery сверяем с настроенным сервером авторизации.
async function discover(issuer: string) {
  const response = await fetch(issuer + '/.well-known/oauth-authorization-server', requestOptions())
  if (!response.ok) throw new Error('Сервер авторизации недоступен')
  const endpoint = z.url().refine((value) => {
    const url = new URL(value)
    return url.origin === issuer && !url.username && !url.password && !url.hash
  })
  const metadata = z
    .object({
      issuer: z.literal(issuer),
      authorization_endpoint: endpoint,
      token_endpoint: endpoint,
      revocation_endpoint: endpoint.optional(),
      jwks_uri: endpoint,
    })
    .parse(await response.json())
  return { ...metadata, keys: createRemoteJWKSet(new URL(metadata.jwks_uri), { cooldownDuration: 0 }) }
}

export function createOAuth(options: AuthOptions) {
  const { clientId, clientSecret, resource } = options
  if (!clientId || !options.issuer || !resource) {
    throw new Error('Для входа нужны адрес сервера авторизации, идентификатор клиента и ресурс')
  }
  const issuer = trustedOrigin(options.issuer)
  // AUT-20. Доскам и профилям нужны разные аудитории. Не исправляем URI молча.
  if (
    resource === 'urn:corp:internal' ||
    /[^\x21-\x7e]/.test(resource) ||
    !URL.canParse(resource) ||
    new URL(resource).href === issuer + '/'
  ) {
    throw new Error('Проверьте AUTH_RESOURCE. Для досок Teamboard укажите ' + coreResource)
  }
  const callback = trustedOrigin(options.origin) + '/login/callback'
  const deviceOrigin = trustedOrigin(options.deviceBase || issuer)
  if (deviceOrigin === trustedOrigin(options.origin)) {
    throw new Error('Для AUT-26 укажите в AUTH_DEVICE_BASE внутренний адрес ядра, отдельный от APP_ORIGIN')
  }
  const deviceUrl = deviceOrigin + '/oauth2/device/confirm'
  const client = { client_id: clientId, ...(clientSecret && { client_secret: clientSecret }) }
  const target = { resource }
  let cache: Awaited<ReturnType<typeof discover>> | undefined
  async function metadata() {
    return (cache ??= await discover(issuer))
  }

  async function authorize(provider: string, state: string, verifier: string) {
    const url = new URL((await metadata()).authorization_endpoint)
    url.search = new URLSearchParams({
      ...target,
      scope,
      state,
      idp_hint: provider,
      client_id: client.client_id,
      response_type: 'code',
      redirect_uri: callback,
      code_challenge_method: 'S256',
      code_challenge: digest(verifier),
    }).toString()
    return url.href
  }

  // AUT-27–29. При входе и обновлении сессии ядро возвращает пару токенов.
  async function exchange(grant: Record<string, string>): Promise<Tokens> {
    const server = await metadata()
    const started = Date.now()
    const response = await fetch(server.token_endpoint, {
      ...requestOptions(),
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({ ...client, ...target, ...grant }),
    })
    if (response.status === 400 && (await response.json()).error === 'invalid_grant') {
      throw new InvalidGrant()
    }
    if (!response.ok) throw new Error('Не удалось получить токен')
    const result = tokenResponse.safeParse(await response.json())
    if (!result.success) throw new InvalidGrant()
    const data = result.data
    const verified = await verifyAccess(data.access_token, target.resource)
    // AUT-04.1. Учитываем и срок из ответа, и время истечения подписанного токена.
    const expires = Math.min(started + data.expires_in * 1000, verified.expiresAt)
    if (expires <= Date.now()) throw new InvalidGrant()
    return {
      userId: verified.userId,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      validUntil: new Date(expires),
    }
  }

  // AUT-04.1 и AUT-07. Назначение определяет вызывающий серверный код.
  async function verifyAccess(token: string, audience: string) {
    const server = await metadata()
    const { payload, protectedHeader } = await jwtVerify(token, server.keys, {
      issuer,
      audience,
      typ: 'JWT',
      algorithms: ['RS256'],
      requiredClaims: ['sub', 'iat', 'exp', 'jti', 'scope', 'client_id'],
    }).catch(() => {
      throw new InvalidGrant()
    })
    if (
      typeof protectedHeader.kid !== 'string' ||
      !protectedHeader.kid ||
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      typeof payload.jti !== 'string' ||
      !payload.jti ||
      !payload.exp ||
      !payload.iat ||
      payload.iat > Math.floor(Date.now() / 1000) + 5 ||
      payload.exp <= payload.iat ||
      payload.client_id !== client.client_id ||
      typeof payload.scope !== 'string' ||
      (audience === issuer ? !payload.scope.split(' ').includes(scope) : payload.scope !== scope) ||
      payload.aud !== audience
    ) {
      throw new InvalidGrant()
    }

    return { userId: payload.sub, expiresAt: payload.exp * 1000 }
  }

  // AUT-13–15. Для /users нужен отдельный токен самого сервера авторизации.
  async function verifyAccountToken(userId: string, token: string) {
    const subject = await verifyAccess(token, issuer)
    if (subject.userId !== userId) throw new InvalidGrant()
    return issuer
  }

  async function revoke(token: string) {
    const url = (await metadata()).revocation_endpoint
    if (!url) return
    const response = await fetch(url, {
      ...requestOptions(),
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({ ...client, token, token_type_hint: 'refresh_token' }),
    })
    await response.body?.cancel()
  }

  return {
    authorize,
    verifyAccountToken,
    revoke,
    deviceUrl,
    login: (code: string, verifier: string) =>
      exchange({
        grant_type: 'authorization_code',
        redirect_uri: callback,
        code,
        code_verifier: verifier,
      }),
    refresh: (refresh_token: string) => exchange({ grant_type: 'refresh_token', refresh_token }),
  }
}
