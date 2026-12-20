import type { ColumnSettings } from './columnSettings.ts'

// Временный контракт Web. Ядро ещё не опубликовало API досок.
export type Role = 'owner' | 'editor' | 'viewer'
export interface Person {
  id: string
  name: string
}
export interface Member extends Person {
  role: Role
}
export interface Attachment {
  id: string
  name: string
  size: number
}
export interface CardFields {
  title: string
  description: string
  assigneeIds: string[]
  dueDate: string | null // YYYY-MM-DD
  labels: string[]
}
export interface Card extends CardFields {
  id: string
  attachments: Attachment[]
  version: number
}
export interface Column {
  id: string
  name: string
  settings?: ColumnSettings
  cards: Card[]
}
export interface Board {
  id: string
  name: string
  columns: Column[]
}
export interface Project {
  id: string
  name: string
  members: Member[]
  boards: Board[]
}
export interface Invite {
  id: string
  projectId: string
  projectName: string
  person: Person
  role: Exclude<Role, 'owner'>
}
export interface InviteLink {
  id: string
  projectId: string
  role: Invite['role']
  expiresAt: string
}
export interface InvitePreview {
  projectId: string
  projectName: string
  role: Invite['role']
  expiresAt: string
}
export interface Workspace {
  me: Person
  projects: Project[]
  invites: Invite[] // Входящие и отправленные владельцем
  inviteLinks?: InviteLink[] // Без секретов. Если поля нет, ядро не поддерживает приглашения по ссылке.
  people: Person[] // Кого можно пригласить
}
export type Command =
  | { type: 'createProject'; name: string }
  | { type: 'createBoard'; projectId: string; name: string }
  | { type: 'createColumn'; boardId: string; name: string; settings?: ColumnSettings }
  | { type: 'renameColumn'; columnId: string; expectedName: string; name: string }
  | {
      type: 'updateColumn'
      columnId: string
      expectedName: string
      expectedSettings: ColumnSettings
      name: string
      settings: ColumnSettings
    }
  | { type: 'moveColumn'; columnId: string; beforeId?: string }
  | { type: 'invite'; projectId: string; userId: string; role: 'editor' | 'viewer' }
  | { type: 'createInviteLink'; projectId: string; role: Invite['role']; token: string }
  | { type: 'revokeInviteLink'; linkId: string }
  | { type: 'joinByLink'; token: string; expectedRole: Invite['role'] }
  | { type: 'respond'; inviteId: string; accept: boolean }
  | { type: 'cancelInvite'; inviteId: string }
  | { type: 'access'; projectId: string; userId: string; role: 'editor' | 'viewer' | 'remove' }
  | { type: 'createCard'; columnId: string; fields: CardFields }
  | {
      type: 'updateCard'
      cardId: string
      version: number
      fields: CardFields
      columnId: string
      removeFiles: string[]
    }
  | { type: 'moveCard'; cardId: string; version: number; columnId: string; beforeId?: string }

export interface Change {
  requestId: string
  command: Command
  files?: { name: string; base64: string }[]
}
export interface Changed {
  workspace: Workspace
  id: string
}
export interface Actor {
  userId: string
  accessToken?: string
}
export interface Core {
  read(actor: Actor): Promise<Workspace>
  preview(actor: Actor, token: string): Promise<InvitePreview>
  change(actor: Actor, input: Change): Promise<Changed>
  attachment(actor: Actor, id: string): Promise<{ name: string; base64: string }>
}
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
