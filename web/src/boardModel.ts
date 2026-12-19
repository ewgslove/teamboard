import type { Card, Column, Member } from '../shared/model.ts'
import { dateLabel, type IconName } from './visual.tsx'

export const scenes = [
  { id: 'alps', text: 'Альпы', preview: '/scenes/alps.png' },
  { id: 'desert', text: 'Дюны', preview: '/scenes/desert.png' },
  { id: 'lake', text: 'Озеро', preview: '/scenes/lake.png' },
  { id: 'dusk', text: 'Сумерки', preview: '/scenes/dusk.jpg' },
  { id: 'plain', text: 'Однотонный', preview: '' },
]

export function finished(column: Column) {
  return column.name.trim().toLowerCase() === 'готово'
}

export function statusIcon(column: Column): IconName {
  if (finished(column)) return 'done'
  switch (column.name.trim().toLowerCase()) {
    case 'в работе':
      return 'clock'
    case 'на проверке':
      return 'wait'
    default:
      return 'empty'
  }
}

export const shortcuts = [
  { id: 'mine', text: 'Мои задачи', icon: 'tasks' },
  { id: 'today', text: 'На сегодня', icon: 'calendar' },
  { id: 'late', text: 'Просрочено', icon: 'clock' },
  { id: 'free', text: 'Без исполнителя', icon: 'user' },
] as const

export function matches(card: Card, column: Column, filter: string, userId: string) {
  if (filter === 'mine') return card.assigneeIds.includes(userId)
  if (filter === 'free') return !card.assigneeIds.length
  if (filter === 'today') return !!card.dueDate && dateLabel(card.dueDate).diff === 0
  if (filter === 'late') return !finished(column) && !!card.dueDate && dateLabel(card.dueDate).diff < 0
  if (filter.startsWith('person/')) return card.assigneeIds.includes(filter.slice(7))
  return true
}

export function normalizeSearch(text: string) {
  return text.toLowerCase().replaceAll('ё', 'е')
}
export function contains(card: Card, query: string, members: Member[]) {
  if (!query) return true
  const names = members.filter((m) => card.assigneeIds.includes(m.id)).map((m) => m.name)
  const files = card.attachments.map((f) => f.name)
  return normalizeSearch(
    [card.title, card.description, ...card.labels, ...names, ...files].join(' ')
  ).includes(query)
}

const plural = new Intl.PluralRules('ru')
export function taskCount(count: number) {
  const form = plural.select(count)
  return count + ' ' + (form === 'one' ? 'задача' : form === 'few' ? 'задачи' : 'задач')
}
