import type { Request } from 'express'
import { z } from 'zod'
import { formHeaders, requestOptions, type createOAuth } from './oauth.ts'
import type { createSessions } from './sessions.ts'

type Sessions = Awaited<ReturnType<typeof createSessions>>
type Actor = NonNullable<Awaited<ReturnType<Sessions['session']>>>
const decision = z.object({
  status: z.enum(['approved', 'denied', 'already_approved', 'already_denied']),
})
const preview = z.union([
  z.object({
    status: z.literal('pending'),
    client_name: z.string().min(1),
    resource: z.string().min(1),
    scope: z.string().min(1),
  }),
  z.object({ status: z.enum(['already_approved', 'already_denied']) }),
])

// AUT-26. В тело не попадают ни ID пользователя, ни токен для API досок.
export function deviceRequests(oauth: ReturnType<typeof createOAuth>, sessions: Sessions) {
  return async (req: Request, actor: Actor, user_code: string, action?: 'approve' | 'deny') => {
    const { accountToken } = await sessions.account(req, actor)
    const url = new URL(oauth.deviceUrl)
    if (!action) url.searchParams.set('user_code', user_code)
    const response = await fetch(url, {
      ...requestOptions(),
      headers: { Authorization: 'Bearer ' + accountToken, ...(action && formHeaders) },
      ...(action && { method: 'POST', body: new URLSearchParams({ user_code, action }) }),
    })
    const data = await response.json()
    if (response.status === 400 && (data.error === 'invalid_user_code' || data.error === 'expired_token')) {
      return { status: data.error as 'invalid_user_code' | 'expired_token' }
    }
    if (!response.ok) throw new Error('Сервер не подтвердил запрос на вход')
    return (action ? decision : preview).parse(data)
  }
}
