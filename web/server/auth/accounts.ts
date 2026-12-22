import { z } from 'zod'
import { ApiError } from '../../shared/model.ts'
import { InvalidGrant, requestOptions, type createOAuth } from './oauth.ts'

// Данные доступны только на сервере. userId берём из текущей сессии Web.
type Access = { userId: string; accountToken: string }
const userId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,128}$/)
  .refine((id) => id !== 'me')
const profile = z.object({
  user_id: userId,
  display_name: z.string().nullable(),
})
const ownProfile = profile.extend({
  idp: z.enum(['yandex', 'github']),
  system_role: z.enum(['user', 'admin']),
  created_at: z.union([z.string().min(1), z.int().nonnegative()]),
})
const logoutResult = z.object({ deleted_sessions: z.int().nonnegative() })

// Такой отказ относится только к accountToken. Сессию досок при нём сохраняем.
export class AccountTokenRejected extends ApiError {
  constructor() {
    super(502, 'Сервер не подтвердил токен профиля.')
  }
}

// AUT-13–15. Токен профиля действует только на сервере авторизации.
export function createAccounts(oauth: ReturnType<typeof createOAuth>) {
  async function request(access: Access, path: string, method: 'GET' | 'POST'): Promise<unknown> {
    if (!userId.safeParse(access.userId).success) throw new ApiError(400, 'Некорректный пользователь.')
    try {
      const { accountToken } = access
      const issuer = await oauth.verifyAccountToken(access.userId, accountToken)
      const response = await fetch(issuer + '/users/' + path, {
        ...requestOptions(),
        method,
        headers: { Authorization: 'Bearer ' + accountToken },
      })
      if (response.status !== 200) {
        await response.body?.cancel()
        if (response.status === 401) throw new AccountTokenRejected()
        if (response.status === 403) throw new ApiError(403, 'Нет доступа к этой операции.')
        if (response.status === 404 && method === 'GET' && path !== 'me') return undefined
        throw new Error()
      }
      return await response.json()
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (error instanceof InvalidGrant) throw new AccountTokenRejected()
      throw new ApiError(502, 'Не удалось подтвердить ответ сервера авторизации.')
    }
  }

  return {
    async me(access: Access) {
      const result = ownProfile.safeParse(await request(access, 'me', 'GET'))
      if (!result.success || result.data.user_id !== access.userId) {
        throw new ApiError(502, 'Сервер не подтвердил профиль текущего пользователя.')
      }
      return result.data
    },
    async member(access: Access, id: string) {
      if (!userId.safeParse(id).success) throw new ApiError(400, 'Проверьте идентификатор участника.')
      const body = await request(access, id, 'GET')
      if (body === undefined) return null
      const result = profile.safeParse(body)
      if (!result.success || result.data.user_id !== id) {
        throw new ApiError(502, 'Сервер не подтвердил профиль участника.')
      }
      return { id, name: result.data.display_name ?? '' }
    },
    async logoutAll(access: Access) {
      const result = logoutResult.safeParse(await request(access, 'me/logout', 'POST'))
      if (!result.success) throw new ApiError(502, 'Выход со всех устройств не подтверждён.')
      return result.data.deleted_sessions
    },
  }
}
