import { randomUUID } from 'node:crypto'
import { ApiError, type InviteLink, type InvitePreview, type Person } from '../../shared/model.ts'
import { digest } from '../auth/oauth.ts'
import type { State } from './workspace.ts'

export interface StoredLink extends InviteLink {
  hash: string
  closed?: boolean
}

export function activeLinks(state: State) {
  const now = Date.now()
  return (state.links ?? []).filter((link) => !link.closed && Date.parse(link.expiresAt) > now)
}

export function createLink(state: State, projectId: string, role: InviteLink['role'], token: string) {
  const links = (state.links ??= [])
  const hash = digest(token)
  // Даже истёкший или отозванный ключ не должен снова открыть доступ.
  if (links.some((link) => link.hash === hash)) throw new ApiError(409, 'Создайте новую ссылку.')
  const id = randomUUID()
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  links.push({ id, projectId, role, expiresAt, hash })
  return id
}

// Одни и те же проверки при просмотре и после получения блокировки на запись.
export function resolveLink(state: State, me: Person, token: string) {
  const hash = digest(token)
  const link = activeLinks(state).find((l) => l.hash === hash)
  const project = state.projects.find((p) => p.id === link?.projectId)
  if (!link || !project) throw new ApiError(404, 'Ссылка больше не действует. Попросите новую у владельца.')
  const pending = state.invites.find((i) => i.projectId === project.id && i.person.id === me.id)
  const preview: InvitePreview = {
    projectId: project.id,
    projectName: project.name,
    role: pending?.role === 'viewer' ? 'viewer' : link.role,
    expiresAt: link.expiresAt,
  }
  return { link, project, preview }
}

export function joinByLink(state: State, me: Person, token: string, expectedRole: InviteLink['role']) {
  const { link, project, preview } = resolveLink(state, me, token)
  if (project.members.some((m) => m.id === me.id)) throw new ApiError(409, 'Вы уже в проекте.')
  if (preview.role !== expectedRole) {
    throw new ApiError(409, 'Условия приглашения изменились. Откройте ссылку ещё раз.')
  }
  project.members.push({ ...me, role: preview.role })
  state.invites = state.invites.filter((i) => i.projectId !== project.id || i.person.id !== me.id)
  link.closed = true
  return project.id
}
