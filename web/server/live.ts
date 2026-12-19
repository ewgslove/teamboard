import { z } from 'zod'
import { ApiError, type Core, type Actor, type Workspace } from '../shared/model.ts'

// Единственное место, где Web зависит от будущего HTTP-контракта досок ядра.
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const person = z.object({ id, name: z.string() })
const role = z.enum(['editor', 'viewer'])
const card = z.object({
  id,
  title: z.string(),
  description: z.string(),
  assigneeIds: z.array(id),
  dueDate: z.iso.date().nullable(),
  labels: z.array(z.string()),
  version: z.int().positive(),
  attachments: z.array(z.object({ id, name: z.string(), size: z.int().nonnegative() })),
})
const column = z.object({ id, name: z.string(), cards: z.array(card) })
const workspace = z.object({
  me: person,
  people: z.array(person),
  projects: z.array(
    z.object({
      id,
      name: z.string(),
      members: z.array(person.extend({ role: role.or(z.literal('owner')) })),
      boards: z.array(z.object({ id, name: z.string(), columns: z.array(column) })),
    })
  ),
  invites: z.array(z.object({ id, projectId: id, projectName: z.string(), person, role })),
}) satisfies z.ZodType<Workspace>

export function liveCore(base: string): Core {
  const url = new URL(base.endsWith('/') ? base : base + '/')
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  ) {
    throw new Error('Для ядра требуется HTTPS')
  }
  async function send<T>(actor: Actor, path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
    if (!actor.accessToken) throw new ApiError(401, 'Войдите снова.')
    try {
      const response = await fetch(new URL(path, url), {
        method: body ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: { Authorization: 'Bearer ' + actor.accessToken, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      })
      if (response.status === 401) throw new ApiError(401, 'Войдите снова.')
      if (response.status === 403) throw new ApiError(403, 'Недостаточно прав для этого действия.')
      if (response.status === 409) throw new ApiError(409, 'Данные изменились. Проверьте актуальную версию.')
      if (!response.ok) throw new Error()
      return schema.parse(await response.json())
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError(502, 'Нет ответа от ядра или изменился формат данных. Повторите позже.')
    }
  }
  return {
    read: (actor) => send(actor, 'workspace', workspace),
    change: (actor, input) => send(actor, 'changes', z.object({ workspace, id }), input),
    attachment: (actor, key) =>
      send(actor, 'files/' + encodeURIComponent(key), z.object({ name: z.string(), base64: z.base64() })),
  }
}
