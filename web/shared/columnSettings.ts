export const columnIcons = [
  'empty', 'clock', 'wait', 'done', 'star', 'pin', 'bolt', 'heart', 'bookmark', 'rocket', 'tag', 'calendar',
] as const
export const columnColors = ['gray', 'blue', 'cyan', 'green', 'orange', 'red', 'pink', 'purple'] as const
export const columnStatuses = ['todo', 'doing', 'review', 'done'] as const

export interface ColumnSettings {
  icon: (typeof columnIcons)[number]
  color: (typeof columnColors)[number]
  status: (typeof columnStatuses)[number]
}

export const defaultColumnSettings: ColumnSettings = { icon: 'empty', color: 'gray', status: 'todo' }

export function columnSettings(column: { name: string; settings?: ColumnSettings }): ColumnSettings {
  if (column.settings) return column.settings
  // В старых снимках оформление и статус определялись по названию колонки.
  switch (column.name.trim().toLowerCase()) {
    case 'в работе':
      return { icon: 'clock', color: 'blue', status: 'doing' }
    case 'на проверке':
      return { icon: 'wait', color: 'orange', status: 'review' }
    case 'готово':
      return { icon: 'done', color: 'green', status: 'done' }
    default:
      return { ...defaultColumnSettings }
  }
}

export function sameSettings(a: ColumnSettings, b: ColumnSettings) {
  return a.icon === b.icon && a.color === b.color && a.status === b.status
}
