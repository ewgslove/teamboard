import type { Board, Card, Column, Project } from '../shared/model.ts'

// Для открытой формы запоминаем снимок задачи. Фоновое обновление не меняет поля ввода.
export type View =
  | { kind: 'projects' | 'profile' | 'device' | 'invitations' | 'createProject' }
  | { kind: 'members' | 'invite'; project: Project; memberSearch?: string }
  | { kind: 'createBoard'; project: Project }
  | { kind: 'createColumn'; board: Board; created: (id: string) => void }
  | { kind: 'editColumn'; column: Column; draft?: string; error?: string }
  | { kind: 'task'; board: Board; column: Column; project: Project; card?: Card }

export type Open = (view: View) => void

// Запрос фокуса может прийти и после отказа. Успех отмечаем только после ответа сервера.
export type CardFocus = { id: string; saved?: boolean }
export type FocusCard = (target: CardFocus | undefined) => void
