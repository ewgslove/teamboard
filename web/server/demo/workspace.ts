import { randomUUID } from 'node:crypto'
import { columnSettings, defaultColumnSettings, sameSettings } from '../../shared/columnSettings.ts'
import {
  ApiError,
  type Attachment,
  type Board,
  type Card,
  type Column,
  type Command,
  type Invite,
  type Person,
  type Project,
  type Workspace,
} from '../../shared/model.ts'
import { people } from '../seed.ts'
import { activeLinks, createLink, joinByLink, type StoredLink } from './links.ts'

export interface State {
  projects: Project[]
  invites: Invite[]
  links?: StoredLink[]
}

export function currentUser(userId: string, profiles = people): Person {
  const person = profiles.find((p) => p.id === userId)
  if (!person) throw new ApiError(401, 'Войдите в систему ещё раз.')
  return person
}

// В старых снимках PostgreSQL имена продублированы у участников и в приглашениях.
// При чтении обновляем только имя по постоянному ID, сохраняя роль и назначения.
function withCurrentName<T extends Person>(person: T): T {
  const profile = people.find((p) => p.id === person.id)
  return profile ? { ...person, name: profile.name } : person
}

// Участник не видит чужие проекты и список ещё не принятых приглашений владельца.
export function view(state: State, me: Person): Workspace {
  const projects = state.projects.filter((p) => p.members.some((m) => m.id === me.id))
  const owned = projects.filter((p) => p.members.some((m) => m.id === me.id && m.role === 'owner'))
  const invites = state.invites.filter(
    (i) => i.person.id === me.id || owned.some((p) => p.id === i.projectId)
  )
  return {
    me,
    projects: projects.map((p) => ({ ...p, members: p.members.map(withCurrentName) })),
    invites: invites.map((i) => ({ ...i, person: withCurrentName(i.person) })),
    inviteLinks: activeLinks(state)
      .filter((link) => owned.some((p) => p.id === link.projectId))
      .map(({ id, projectId, role, expiresAt }) => ({ id, projectId, role, expiresAt })),
    people,
  }
}

export function editable(state: State, me: Person, projectId: string, command: Command): Project {
  const project = state.projects.find((p) => p.id === projectId)
  const role = project?.members.find((m) => m.id === me.id)?.role
  // При повторной доставке joinByLink проверяем сохранённое членство, в том числе наблюдателя.
  if (project && role && command.type === 'joinByLink') return project
  if (!project || !role || role === 'viewer') {
    throw new ApiError(403, 'У вас нет прав на изменение проекта.')
  }
  const managesPeople = ['access', 'invite', 'cancelInvite', 'createInviteLink', 'revokeInviteLink']
  if (managesPeople.includes(command.type) && role !== 'owner') {
    throw new ApiError(403, 'Управлять участниками может только владелец проекта.')
  }
  return project
}

function changeAccess(project: Project, userId: string, role: 'editor' | 'viewer' | 'remove') {
  const member = project.members.find((m) => m.id === userId)
  if (!member) throw new ApiError(404, 'Участник уже покинул проект.')
  if (member.role === 'owner') throw new ApiError(403, 'Нельзя изменить роль владельца.')
  if (role !== 'remove') {
    member.role = role
    return
  }

  project.members = project.members.filter((m) => m.id !== userId)
  for (const board of project.boards) {
    for (const column of board.columns) {
      for (const card of column.cards) {
        if (!card.assigneeIds.includes(userId)) continue
        card.assigneeIds = card.assigneeIds.filter((id) => id !== userId)
        card.version++
      }
    }
  }
}

function relocate(card: Card, source: Column, target: Column, beforeId?: string) {
  // Удаляем до вычисления позиции, чтобы перенос вперёд внутри колонки не смещал индекс.
  if (source === target && beforeId === card.id) return
  source.cards.splice(source.cards.indexOf(card), 1)
  const index = beforeId ? target.cards.findIndex((c) => c.id === beforeId) : target.cards.length
  if (index < 0) throw new ApiError(409, 'Порядок задач изменился. Повторите перенос.')
  target.cards.splice(index, 0, card)
}

type CardCommand = Extract<Command, { type: 'createCard' | 'updateCard' | 'moveCard' }>

function saveCard(project: Project, board: Board, target: Column, cmd: CardCommand, files: Attachment[]) {
  if ('fields' in cmd && cmd.fields.assigneeIds.some((id) => !project.members.some((m) => m.id === id))) {
    throw new ApiError(400, 'Выберите исполнителей из участников проекта.')
  }

  if (cmd.type === 'createCard') {
    const id = randomUUID()
    target.cards.push({ ...cmd.fields, id, version: 1, attachments: files })
    return id
  }

  // Даже при доступе к двум проектам задача не должна переезжать на чужую доску.
  const source = board.columns.find((c) => c.cards.some((card) => card.id === cmd.cardId))
  const card = source?.cards.find((c) => c.id === cmd.cardId)
  if (!source || !card) throw new ApiError(403, 'Задача недоступна на этой доске.')
  if (card.version !== cmd.version) {
    throw new ApiError(409, 'Задачу уже изменили. Сравните введённые данные с новой версией.')
  }
  if (cmd.type === 'moveCard') {
    relocate(card, source, target, cmd.beforeId)
  } else {
    if (cmd.removeFiles.some((id) => !card.attachments.some((a) => a.id === id))) {
      throw new ApiError(400, 'У задачи нет такого вложения.')
    }
    const kept = card.attachments.filter((a) => !cmd.removeFiles.includes(a.id))
    if (kept.length + files.length > 5) throw new ApiError(400, 'В задаче может быть до 5 файлов.')
    card.attachments = [...kept, ...files]
    Object.assign(card, cmd.fields)
    if (source !== target) relocate(card, source, target)
  }
  card.version++
  return card.id
}

// Изменяем снимок внутри транзакции. При исключении его никто не увидит.
export function apply(state: State, me: Person, cmd: Command, files: Attachment[], profiles = people) {
  if (cmd.type === 'createProject') {
    const id = randomUUID()
    state.projects.push({ id, name: cmd.name, boards: [], members: [{ ...me, role: 'owner' }] })
    return { id, projectId: id }
  }
  if (cmd.type === 'joinByLink') {
    const projectId = joinByLink(state, me, cmd.token, cmd.expectedRole)
    return { id: projectId, projectId }
  }
  if (cmd.type === 'revokeInviteLink') {
    const link = activeLinks(state).find((l) => l.id === cmd.linkId)
    if (!link) throw new ApiError(404, 'Ссылка больше не действует.')
    editable(state, me, link.projectId, cmd)
    link.closed = true
    return { id: link.id, projectId: link.projectId }
  }
  if (cmd.type === 'respond' || cmd.type === 'cancelInvite') {
    const invite = state.invites.find((i) => i.id === cmd.inviteId)
    if (!invite) throw new ApiError(404, 'Приглашение больше не действует.')
    const projectId = invite.projectId
    if (cmd.type === 'cancelInvite') {
      editable(state, me, projectId, cmd)
    } else {
      if (invite.person.id !== me.id) throw new ApiError(403, 'Приглашение адресовано другому человеку.')
      const project = state.projects.find((p) => p.id === projectId)
      if (!project) throw new ApiError(404, 'Проект больше не существует.')
      if (cmd.accept) project.members.push({ ...me, role: invite.role })
    }
    state.invites = state.invites.filter((i) => i.id !== invite.id)
    // Адресат может подтвердить или отклонить приглашение без прав редактора.
    if (cmd.type === 'respond') return { id: cmd.accept ? projectId : invite.id, projectId: null }
    return { id: invite.id, projectId }
  }
  if ('projectId' in cmd) {
    const projectId = cmd.projectId
    const project = editable(state, me, projectId, cmd)
    if (cmd.type === 'createBoard') {
      const id = randomUUID()
      project.boards.push({ id, name: cmd.name, columns: [] })
      return { id, projectId }
    }
    if (cmd.type === 'access') {
      changeAccess(project, cmd.userId, cmd.role)
      return { id: cmd.userId, projectId }
    }
    if (cmd.type === 'createInviteLink') {
      return { id: createLink(state, projectId, cmd.role, cmd.token), projectId }
    }
    const person = profiles.find((p) => p.id === cmd.userId)
    if (!person) throw new ApiError(404, 'Пользователь не найден.')
    if (project.members.some((m) => m.id === person.id))
      throw new ApiError(409, 'Пользователь уже в проекте.')
    if (state.invites.some((i) => i.projectId === projectId && i.person.id === person.id)) {
      throw new ApiError(409, 'Приглашение уже отправлено.')
    }
    const id = randomUUID()
    state.invites.push({ id, projectId, projectName: project.name, person, role: cmd.role })
    return { id, projectId }
  }

  for (const project of state.projects) {
    const projectId = project.id
    for (const board of project.boards) {
      if (cmd.type === 'createColumn') {
        if (board.id !== cmd.boardId) continue
        editable(state, me, projectId, cmd)
        const id = randomUUID()
        const settings = cmd.settings ?? { ...defaultColumnSettings }
        board.columns.push({ id, name: cmd.name, settings, cards: [] })
        return { id, projectId }
      }
      const target = board.columns.find((c) => c.id === cmd.columnId)
      if (!target) continue
      editable(state, me, projectId, cmd)
      if (cmd.type === 'moveColumn') {
        if (cmd.beforeId === target.id) return { id: target.id, projectId }
        // Ищем позицию после исключения переносимой колонки, чтобы индекс не смещался при движении вправо.
        const rest = board.columns.filter((c) => c !== target)
        const index = cmd.beforeId ? rest.findIndex((c) => c.id === cmd.beforeId) : rest.length
        if (index < 0) throw new ApiError(409, 'Порядок колонок изменился. Повторите перенос.')
        rest.splice(index, 0, target)
        board.columns = rest
        return { id: target.id, projectId }
      }
      if (cmd.type === 'renameColumn' || cmd.type === 'updateColumn') {
        if (target.name !== cmd.expectedName) {
          throw new ApiError(409, 'Колонку уже переименовали в «' + target.name + '».')
        }
        // У старой колонки фиксируем настройки по прежнему имени, пока оно не изменилось.
        const current = columnSettings(target)
        if (cmd.type === 'updateColumn' && !sameSettings(current, cmd.expectedSettings)) {
          throw new ApiError(409, 'Настройки колонки уже изменились. Проверьте их и повторите попытку.')
        }
        target.settings = cmd.type === 'updateColumn' ? cmd.settings : current
        target.name = cmd.name
        return { id: target.id, projectId }
      }
      return { id: saveCard(project, board, target, cmd, files), projectId }
    }
  }
  throw new ApiError(403, 'Доска или колонка недоступна.')
}
