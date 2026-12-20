import { z } from 'zod'
import { defaultColumnSettings, sameSettings } from '../shared/columnSettings.ts'
import { ApiError, type Core, type Actor, type Change, type Workspace } from '../shared/model.ts'
import { columnSettingsSchema, hasVisibleName } from './validation.ts'

// Единственное место, где Web зависит от будущего HTTP-контракта досок ядра.
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const profile = z.object({ id, name: z.string().default('') })
function displayName<T extends { id: string; name: string }>(person: T) {
  const name = hasVisibleName(person.name) ? person.name.trim() : 'Пользователь ' + person.id.slice(0, 6)
  return { ...person, name }
}
const person = profile.transform(displayName)
const role = z.enum(['editor', 'viewer'])
const expiresAt = z.iso.datetime({ offset: true })
const preview = z.object({ projectId: id, projectName: z.string(), role, expiresAt })
const link = z.object({ id, projectId: id, role, expiresAt })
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
const column = z.object({
  id,
  name: z.string(),
  settings: columnSettingsSchema.optional(),
  cards: z.array(card),
})
const workspace = z
  .object({
    me: person,
    people: z.array(person).default([]),
    projects: z.array(
      z.object({
        id,
        name: z.string(),
        members: z.array(profile.extend({ role: role.or(z.literal('owner')) }).transform(displayName)),
        boards: z.array(z.object({ id, name: z.string(), columns: z.array(column) })),
      })
    ),
    invites: z.array(z.object({ id, projectId: id, projectName: z.string(), person, role })),
    inviteLinks: z.array(link).optional(),
  })
  .transform((data) => {
    // Проверяем границы проектов и для старого ядра, где ещё нет ссылок.
    const projects = data.projects.filter((p) => p.members.some((m) => m.id === data.me.id))
    const owned = new Set(
      projects
        .filter((p) => p.members.some((m) => m.id === data.me.id && m.role === 'owner'))
        .map((p) => p.id)
    )
    const invites = data.invites.filter((i) => i.person.id === data.me.id || owned.has(i.projectId))
    if (!data.inviteLinks) return { ...data, projects, invites }
    const inviteLinks = data.inviteLinks.filter(
      (l) => Date.parse(l.expiresAt) > Date.now() && owned.has(l.projectId)
    )
    return { ...data, projects, invites, inviteLinks }
  }) satisfies z.ZodType<Workspace>

export function liveCore(base: string): Core {
  const url = new URL(base.endsWith('/') ? base : base + '/')
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  ) {
    throw new Error('Для ядра требуется HTTPS')
  }
  async function send<T>(
    actor: Actor,
    path: string,
    schema: z.ZodType<T>,
    body?: Change | { token: string }
  ): Promise<T> {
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
      const action = body && 'command' in body ? body.command.type : undefined
      if (response.status === 404 || response.status === 410) {
        if (action === 'invite') throw new ApiError(404, 'Проверьте ID пользователя и доступ к проекту.')
        if (path === 'invitations/preview' || action === 'joinByLink' || action === 'revokeInviteLink')
          throw new ApiError(404, 'Ссылка больше не действует. Попросите новую у владельца.')
        if (action === 'respond' || action === 'cancelInvite')
          throw new ApiError(404, 'Приглашение больше не действует.')
        throw new ApiError(404, 'Запрошенные данные не найдены.')
      }
      if (response.status === 409 && action === 'joinByLink')
        throw new ApiError(409, 'Условия приглашения изменились. Откройте ссылку ещё раз.')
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
    async preview(actor, token) {
      const result = await send(actor, 'invitations/preview', preview, { token })
      if (Date.parse(result.expiresAt) <= Date.now()) throw new ApiError(404, 'Срок действия ссылки истёк.')
      return result
    },
    async change(actor, input) {
      const result = await send(actor, 'changes', z.object({ workspace, id }), input)
      const cmd = input.command
      const links = result.workspace.inviteLinks
      if (cmd.type === 'createInviteLink') {
        const saved = links?.find((l) => l.id === result.id)
        if (!saved || saved.projectId !== cmd.projectId || saved.role !== cmd.role || saved.id === cmd.token)
          throw new ApiError(502, 'Ядро не подтвердило создание ссылки.')
      }
      if (cmd.type === 'revokeInviteLink') {
        if (!links || result.id !== cmd.linkId || links.some((l) => l.id === cmd.linkId))
          throw new ApiError(502, 'Ядро не подтвердило отзыв ссылки.')
      }
      if (cmd.type === 'joinByLink') {
        const project = result.workspace.projects.find((p) => p.id === result.id)
        if (project?.members.find((m) => m.id === actor.userId)?.role !== cmd.expectedRole)
          throw new ApiError(502, 'Ядро не подтвердило доступ к проекту.')
      }
      if (cmd.type === 'invite') {
        const saved = result.workspace.invites.find((i) => i.id === result.id)
        if (
          !saved ||
          saved.projectId !== cmd.projectId ||
          saved.person.id !== cmd.userId ||
          saved.role !== cmd.role
        )
          throw new ApiError(502, 'Ядро не подтвердило отправку приглашения.')
      }
      if (cmd.type === 'createColumn' || cmd.type === 'updateColumn' || cmd.type === 'renameColumn') {
        // Старые снимки можно читать, но ядро должно подтвердить сохранение настроек.
        const saved = result.workspace.projects
          .flatMap((p) => p.boards)
          .filter((b) => cmd.type !== 'createColumn' || b.id === cmd.boardId)
          .flatMap((b) => b.columns)
          .find((c) => c.id === result.id)
        const settings = cmd.type === 'renameColumn' ? undefined : cmd.settings ?? defaultColumnSettings
        if (
          !saved?.settings ||
          saved.name !== cmd.name ||
          (cmd.type !== 'createColumn' && saved.id !== cmd.columnId) ||
          (settings && !sameSettings(saved.settings, settings))
        ) {
          throw new ApiError(502, 'Ядро не подтвердило сохранение колонки. Обновите доску.')
        }
      }
      return result
    },
    attachment: (actor, key) =>
      send(actor, 'files/' + encodeURIComponent(key), z.object({ name: z.string(), base64: z.base64() })),
  }
}
