import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  columnColors, columnIcons, columnSettings, columnStatuses, defaultColumnSettings, sameSettings,
  type ColumnSettings,
} from '../shared/columnSettings.ts'
import type { Project } from '../shared/model.ts'
import { ColumnMark, statusNames } from './ColumnMark.tsx'
import { Menu } from './Menu.tsx'
import { Notice, Sheet, useSubmit } from './Sheet.tsx'
import type { Save } from './useTeamboard.ts'
import type { View } from './views.ts'
import { Icon } from './visual.tsx'

const iconNames: Record<ColumnSettings['icon'], string> = {
  empty: 'Круг', clock: 'Часы', wait: 'Песочные часы', done: 'Галочка',
  star: 'Звезда', pin: 'Булавка', bolt: 'Молния', heart: 'Сердце',
  bookmark: 'Закладка', rocket: 'Ракета', tag: 'Метка', calendar: 'Календарь',
}

const colorNames: Record<ColumnSettings['color'], string> = {
  gray: 'Серый', blue: 'Синий', cyan: 'Бирюзовый', green: 'Зелёный',
  orange: 'Оранжевый', red: 'Красный', pink: 'Розовый', purple: 'Фиолетовый',
}

const statuses = columnStatuses.map((id) => ({ id, text: statusNames[id] }))

// WebKit не всегда переходит с первого переключателя на последний.
// Одинаково обрабатываем границы группы для значков и для цветов.
function wrapOptions(event: KeyboardEvent<HTMLFieldSetElement>) {
  const keys = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']
  if (!keys.includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return
  const items = event.currentTarget.querySelectorAll<HTMLInputElement>('input:enabled')
  const first = items[0]
  const last = items[items.length - 1]
  const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
  if (event.target !== (back ? first : last)) return
  event.preventDefault()
  const next = back ? last : first
  next.focus()
  next.click()
}

type Props = {
  view: Extract<View, { kind: 'createColumn' | 'editColumn' }>
  project?: Project
  userId: string
  close: () => void
  save: Save
}

export function ColumnEditor({ view, project, userId, close, save }: Props) {
  const edit = view.kind === 'editColumn' ? view : undefined
  const formId = useId()
  const field = useRef<HTMLInputElement>(null)
  const { busy, submit, error, setError } = useSubmit(edit?.error)
  const [expectedName, setExpectedName] = useState(edit?.column.name ?? '')
  const [expected, setExpected] = useState(() => edit ? columnSettings(edit.column) : defaultColumnSettings)
  const [name, setName] = useState(edit?.draft ?? expectedName)
  const [settings, setSettings] = useState(expected)
  const current = edit && project?.boards.flatMap((b) => b.columns).find((c) => c.id === edit.column.id)
  const latest = current && columnSettings(current)
  const missing = view.kind === 'createColumn'
    ? !project?.boards.some((b) => b.id === view.board.id)
    : !current
  const lost = missing || !project?.members.some((m) => m.id === userId && m.role !== 'viewer')
  const nameChanged = name.trim() !== expectedName
  const settingsChanged = !sameSettings(settings, expected)
  const renamed = current && current.name !== expectedName
  const restyled = latest && !sameSettings(latest, expected)
  const conflict = renamed || restyled
  const disabled = busy || lost || conflict || !name.trim() || (!nameChanged && !settingsChanged)

  useLayoutEffect(() => {
    if (edit && !edit.draft) field.current?.select()
  }, [edit])

  function reconcile() {
    if (!current || !latest) return
    // Принимаем обновления тех полей, которых пользователь не касался.
    if (!nameChanged) setName(current.name)
    setSettings({
      icon: settings.icon === expected.icon ? latest.icon : settings.icon,
      color: settings.color === expected.color ? latest.color : settings.color,
      status: settings.status === expected.status ? latest.status : settings.status,
    })
    setExpectedName(current.name)
    setExpected(latest)
    setError('')
    field.current?.focus()
  }

  async function persist() {
    if (view.kind === 'createColumn') {
      const id = await save({ type: 'createColumn', boardId: view.board.id, name, settings })
      // Выбираем сохранённую колонку по ID. Ленту прокрутит useColumnScroll.
      view.created(id)
    } else if (settingsChanged) {
      await save({
        type: 'updateColumn', columnId: view.column.id, name, expectedName, settings, expectedSettings: expected,
      })
    } else {
      await save({ type: 'renameColumn', columnId: view.column.id, expectedName, name })
    }
    close()
  }

  return (
    <Sheet
      title={edit ? 'Настройки колонки' : 'Новая колонка'}
      className={'column-sheet' + (edit ? ' rename-sheet' : '')}
      close={close}
      busy={busy}
      footer={
        <button type="submit" className="primary" form={formId} disabled={disabled}>
          {edit ? 'Сохранить' : 'Создать'}
        </button>
      }
    >
      <form
        className="form column-form"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault()
          if (!disabled) void submit(persist)
        }}
      >
        <div className="column-name">
          <ColumnMark settings={settings} size={26} />
          <input
            ref={field}
            className="field"
            placeholder="Название"
            aria-label="Название"
            data-first
            name="name"
            required
            maxLength={80}
            autoComplete="off"
            readOnly={busy || lost}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        {lost ? (
          <Notice error="Доступ к редактированию отозван. Введённый текст можно скопировать." />
        ) : conflict && current && latest ? (
          <div className="column-conflict">
            <Notice error={
              (renamed ? 'Колонку уже переименовали в «' + current.name + '». ' : '') +
              (restyled ? 'Настройки уже изменились. Сейчас выбраны «' + iconNames[latest.icon] + '», «' +
                colorNames[latest.color] + '», «' + statusNames[latest.status] + '».' : '')
            } />
            <button type="button" className="text-button" disabled={busy} onClick={reconcile}>
              {nameChanged || settingsChanged ? 'Продолжить со своим вариантом'
                : restyled ? 'Взять текущие настройки' : 'Взять текущее название'}
            </button>
          </div>
        ) : <Notice error={error} />}
        <fieldset className="column-options" disabled={busy || lost} onKeyDown={wrapOptions}>
          <legend>Иконка</legend>
          <div className="icon-grid" data-column-color={settings.color}>
            {columnIcons.map((icon) => (
              <label key={icon} title={iconNames[icon]}>
                <input
                  type="radio"
                  name="icon"
                  value={icon}
                  aria-label={iconNames[icon]}
                  checked={settings.icon === icon}
                  onChange={() => setSettings({ ...settings, icon })}
                />
                <span className="icon-choice"><Icon name={icon} size={24} /></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="column-options" disabled={busy || lost} onKeyDown={wrapOptions}>
          <legend>Цвет</legend>
          <div className="color-grid">
            {columnColors.map((color) => (
              <label key={color} data-column-color={color} title={colorNames[color]}>
                <input
                  type="radio"
                  name="color"
                  value={color}
                  aria-label={colorNames[color]}
                  checked={settings.color === color}
                  onChange={() => setSettings({ ...settings, color })}
                />
                <span className="color-choice">
                  {settings.color === color && <Icon name="check" size={19} />}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="column-status">
          <Menu
            label="Статус задач"
            preferTop
            name="status"
            options={statuses}
            value={settings.status}
            disabled={busy || lost}
            onPick={(id) => {
              const status = columnStatuses.find((s) => s === id)
              if (status) setSettings({ ...settings, status })
            }}
          />
          <p>Задачи со статусом «Готово» не считаются просроченными.</p>
        </div>
      </form>
    </Sheet>
  )
}
