import {
  ApiError,
  type Change,
  type Changed,
  type Person,
  type Workspace,
  type InvitePreview,
} from '../shared/model.ts'

export interface Session {
  mode: 'demo' | 'live'
  users: Person[]
  signedIn: boolean
}

export async function request<T>(url: string, value?: unknown, expectedUser?: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      method: value !== undefined ? 'POST' : 'GET',
      headers: {
        ...(value !== undefined && { 'Content-Type': 'application/json' }),
        ...(expectedUser && { 'X-Teamboard-User': expectedUser }),
      },
      body: value !== undefined ? JSON.stringify(value) : undefined,
      signal: AbortSignal.timeout(value ? 30000 : 12000),
    })
  } catch {
    throw new ApiError(0, 'Не удалось связаться с сервером. Проверьте подключение и повторите.')
  }
  if (response.status === 204 && ['/api/logout', '/api/demo/login', '/api/demo/profile'].includes(url))
    return undefined as T
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const text = data?.error === 'unauthorized' ? 'Войдите в аккаунт заново.' : data?.error
    throw new ApiError(response.status, text || 'Сервер не ответил. Попробуйте ещё раз.')
  }
  // Заголовки уже пришли, но соединение могло прерваться при чтении тела.
  if (!data || (url === '/api/changes' && (!data.id || !data.workspace?.me?.id))) {
    throw new ApiError(502, 'Сервер прислал неполный ответ. Повторите попытку.')
  }
  return data
}

export const api = {
  session: () => request<Session>('/api/session'),
  read: () => request<Workspace>('/api/workspace'),
  change: (input: Change, userId: string) => request<Changed>('/api/changes', input, userId),
  login: (userId: string) => request<void>('/api/demo/login', { userId }),
  createProfile: (name: string, requestId: string) => request<void>('/api/demo/profile', { name, requestId }),
  previewInvite: (token: string, userId: string) =>
    request<InvitePreview>('/api/invitations/preview', { token }, userId),
  logout: () => request<void>('/api/logout', {}),
}

export function message(e: unknown) {
  return e instanceof Error ? e.message : 'Что-то пошло не так. Повторите попытку.'
}
