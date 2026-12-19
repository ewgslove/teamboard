import { Segmented } from './Segmented.tsx'
import type { MoveColumn } from './columnDrag.ts'
import type { Board, Column } from '../shared/model.ts'
import { taskCount } from './boardModel.ts'
import { Menu } from './Menu.tsx'
import type { Open } from './views.ts'
import { Icon } from './visual.tsx'

export function LayoutSwitch({ list, switchView }: { list: boolean; switchView: (list: boolean) => void }) {
  return (
    <Segmented
      label="Вид задач"
      active={Number(list)}
      choose={(i) => switchView(!!i)}
      items={[
        { id: 'board', name: 'Доска', icon: 'boards' },
        { id: 'list', name: 'Список', icon: 'stack' },
      ]}
    />
  )
}

interface ColumnNavigation {
  board: Board
  active: number
  jump: (index: number) => void
}

interface ColumnTabsProps extends ColumnNavigation {
  move?: MoveColumn
  edit?: (index: number) => void
}

export function ColumnTabs({ board, active, jump, move, edit }: ColumnTabsProps) {
  return (
    <Segmented label="Колонки" columns items={board.columns} active={active} choose={jump} move={move} edit={edit} />
  )
}

interface ColumnMenuProps {
  board: Board
  column: Column
  open: Open
  list: boolean
  move?: MoveColumn
}

export function ColumnMenu({ board, column, open, list, move }: ColumnMenuProps) {
  const index = board.columns.indexOf(column)
  return (
    <Menu
      label={'Настроить колонку «' + column.name + '»'}
      className="tool column-menu"
      expandedWidth={258}
      options={[
        { id: 'edit', text: 'Переименовать колонку', icon: 'edit' },
        ...(move
          ? [
              {
                id: 'prev',
                text: list ? 'Переместить выше' : 'Переместить влево',
                icon: 'left' as const,
                vertical: list,
                disabled: index === 0,
              },
              {
                id: 'next',
                text: list ? 'Переместить ниже' : 'Переместить вправо',
                icon: 'right' as const,
                vertical: list,
                disabled: index === board.columns.length - 1,
              },
            ]
          : []),
        { id: 'add', text: 'Добавить колонку', icon: 'plus', divider: !!move },
      ]}
      onPick={(id) => {
        if (id === 'prev' || id === 'next') move?.(index, index + (id === 'prev' ? -1 : 1))
        else open(id === 'add' ? { kind: 'createColumn', board } : { kind: 'renameColumn', column })
      }}
    >
      <Icon name="more" size={18} />
    </Menu>
  )
}

export function ColumnJump({
  board,
  active,
  jump,
  count,
  total,
}: ColumnNavigation & { count?: number; total?: number }) {
  const column = board.columns[active] || board.columns[0]
  return (
    <Menu
      label="Перейти к колонке"
      className={count === undefined ? 'column-jump glass' : 'column-jump'}
      align="start"
      value={column.id}
      options={board.columns.map((c) => ({ id: c.id, text: c.name }))}
      onPick={(id) => jump(board.columns.findIndex((c) => c.id === id))}
    >
      <span className="full-count">
        {count === undefined
          ? 'Все колонки · ' + board.columns.length
          : total
            ? count + ' из ' + total
            : taskCount(count)}
      </span>
      <Icon name="down" size={14} />
    </Menu>
  )
}
