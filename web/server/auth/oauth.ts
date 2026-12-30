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
  expiresIn?: number
  scope?: string
}

// invalid_grant требует нового входа. Сетевой сбой не должен стирать сессию.
export class InvalidGrant extends Error {}
export class InvalidToken extends InvalidGrant {}

export const randomKey = () => randomBytes(32).toString('base64url')
export const digest = (text: string) => createHash('sha256').update(text).digest('base64url')

export const coreResource = 'urn:core:internal'
export const validCode = /^[2-9BCDFGHJKLMNPQRSTVWXZ]{4}-[2-9BCDFGHJKLMNPQRSTVWXZ]{4}$/
const scope = 'core:read:write'
const requestedScope = scope + ' admin:read:write'
const accessType = 'urn:ietf:params:oauth:token-type:access_token'
const allowedScope = z.enum([scope, requestedScope, 'admin:read:write ' + scope])
const canonicalScope = (value: string) => value.split(' ').sort().join(' ')
const accessResponse = z.object({
  access_token: z.string().min(1),
  token_type: z.literal('Bearer'),
  expires_in: z.number().int().positive(),
  scope: allowedScope,
})
const tokenResponse = accessResponse.extend({ refresh_token: z.string().min(1) })
const accountResponse = accessResponse.extend({ issued_token_type: z.literal(accessType) })
const deviceResponse = z.object({
  user_code: z.string().regex(validCode),
  device_code: z.string().min(1),
  verification_uri: z.url(),
  verification_uri_complete: z.url(),
  interval: z.int().positive(),
  expires_in: z.int().positive(),
})
const pollStatus = z.enum(['authorization_pending', 'slow_down', 'access_denied', 'expired_token'])
type PollResult = Tokens | z.infer<typeof pollStatus>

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
      device_authorization_endpoint: endpoint.optional(),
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
    throw new Error('Проверьте AUTH_RESOURCE. Для досок Tandem укажите ' + coreResource)
  }
  const origin = trustedOrigin(options.origin)
  const callback = origin + '/login/callback'
  const deviceOrigin = trustedOrigin(options.deviceBase || issuer)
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
      scope: requestedScope,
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

  function postForm(url: string, fields: Record<string, string>) {
    return fetch(url, {
      ...requestOptions(),
      method: 'POST',
      headers: formHeaders,
      body: new URLSearchParams({ ...client, ...fields }),
    })
  }

  async function checkResponse(data: z.infer<typeof accessResponse>, audience: string, started: number) {
    const verified = await verifyAccess(data.access_token, audience)
    if (canonicalScope(verified.scope) !== canonicalScope(data.scope)) throw new InvalidToken()
    // AUT-04.1. Учитываем и срок из ответа, и время истечения подписанного токена.
    const expires = Math.min(started + data.expires_in * 1000, verified.expiresAt)
    if (expires <= Date.now()) throw new InvalidToken()
    return { userId: verified.userId, validUntil: new Date(expires) }
  }

  // AUT-27–29, 31. Только опрос устройства допускает промежуточный ответ.
  async function exchange(grant: Record<string, string>): Promise<Tokens>
  async function exchange(grant: Record<string, string>, poll: true): Promise<PollResult>
  async function exchange(grant: Record<string, string>, poll = false): Promise<PollResult> {
    const server = await metadata()
    const started = Date.now()
    const response = await postForm(server.token_endpoint, { ...target, ...grant })
    if (response.status === 400) {
      const { error } = await response.json()
      if (error === 'invalid_grant') throw new InvalidGrant()
      const status = pollStatus.safeParse(error)
      if (poll && status.success) return status.data
    }
    if (response.status !== 200) throw new Error('Не удалось получить токен')
    const result = tokenResponse.safeParse(await response.json())
    if (!result.success) throw new InvalidToken()
    const data = result.data
    return {
      ...(await checkResponse(data, target.resource, started)),
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      scope: data.scope,
    }
  }

  // WEB-12. Браузер получает код для ручного ввода и ссылку на страницу Web.
  async function startDevice(verifier: string) {
    if (!clientSecret) throw new Error('Для входа по коду нужен AUTH_CLIENT_SECRET')
    const server = await metadata()
    const endpoint = server.device_authorization_endpoint ?? issuer + '/oauth2/device/authorize'
    const response = await postForm(endpoint, {
      ...target,
      scope: requestedScope,
      code_challenge_method: 'S256',
      code_challenge: digest(verifier),
    })
    if (response.status !== 200) throw new Error('Не удалось запросить код входа')
    const parsed = deviceResponse.safeParse(await response.json())
    if (!parsed.success) throw new Error('Сервер не подтвердил данные входа')
    const data = parsed.data
    // AUT-25 указывает /oauth2/device/confirm. Страница ввода кода в WEB-14 открывается на /login/device.
    const page = origin + '/login/device'
    const query = '?user_code=' + data.user_code
    if (
      ![issuer + '/oauth2/device/confirm', page].includes(data.verification_uri) ||
      data.verification_uri_complete !== data.verification_uri + query
    ) {
      throw new Error('Сервер не подтвердил адрес ввода кода')
    }
    return {
      deviceCode: data.device_code,
      userCode: data.user_code,
      verificationUri: page + query,
      interval: data.interval,
      expiresIn: data.expires_in,
    }
  }

  function pollDevice(deviceCode: string, verifier: string) {
    return exchange(
      {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: deviceCode,
        code_verifier: verifier,
      },
      true
    )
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
      throw new InvalidToken()
    })
    const granted = allowedScope.safeParse(payload.scope)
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
      !granted.success ||
      payload.aud !== audience
    ) {
      throw new InvalidToken()
    }

    return { userId: payload.sub, expiresAt: payload.exp * 1000, scope: granted.data }
  }

  // AUT-30. Обмен не затрагивает пару токенов для досок.
  async function exchangeAccount(access: { userId: string; accessToken?: string }) {
    if (!access.accessToken) throw new InvalidToken()
    const subject = await verifyAccess(access.accessToken, target.resource)
    if (subject.userId !== access.userId) throw new InvalidToken()
    const server = await metadata()
    const started = Date.now()
    const response = await postForm(server.token_endpoint, {
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      subject_token: access.accessToken,
      subject_token_type: accessType,
      resource: issuer,
      scope,
    })
    if (response.status === 400 && (await response.json()).error === 'invalid_grant') throw new InvalidGrant()
    if (response.status !== 200) throw new Error('Не удалось получить токен профиля')
    const result = accountResponse.safeParse(await response.json())
    if (!result.success || result.data.scope !== scope) throw new InvalidToken()
    const verified = await checkResponse(result.data, issuer, started)
    if (verified.userId !== access.userId) throw new InvalidToken()
    return { token: result.data.access_token, validUntil: verified.validUntil }
  }

  // AUT-13–15. Для /users нужен отдельный токен самого сервера авторизации.
  async function verifyAccountToken(userId: string, token: string) {
    const subject = await verifyAccess(token, issuer)
    if (subject.userId !== userId) throw new InvalidToken()
    return issuer
  }

  async function revoke(token: string) {
    const url = (await metadata()).revocation_endpoint
    if (!url) return
    const response = await postForm(url, { token, token_type_hint: 'refresh_token' })
    await response.body?.cancel()
  }

  return {
    authorize,
    startDevice,
    pollDevice,
    exchangeAccount,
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
