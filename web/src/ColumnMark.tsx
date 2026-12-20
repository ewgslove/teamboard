import { columnSettings, type ColumnSettings } from '../shared/columnSettings.ts'
import type { Column } from '../shared/model.ts'
import { Icon } from './visual.tsx'

export const statusNames = {
  todo: 'К выполнению',
  doing: 'В работе',
  review: 'На проверке',
  done: 'Готово',
} satisfies Record<ColumnSettings['status'], string>

export function ColumnMark({ settings, size = 20 }: { settings: ColumnSettings; size?: number }) {
  return (
    <span className="column-mark" data-column-color={settings.color} aria-hidden="true">
      <Icon name={settings.icon} size={size} />
    </span>
  )
}

export function columnOption(column: Column) {
  return { id: column.id, text: column.name, mark: <ColumnMark settings={columnSettings(column)} /> }
}
