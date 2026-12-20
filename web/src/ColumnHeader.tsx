import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { ApiError, type Column } from '../shared/model.ts'
import { message } from './api.ts'
import { columnSettings } from '../shared/columnSettings.ts'
import { ColumnMark } from './ColumnMark.tsx'
import type { Save } from './useTeamboard.ts'
import type { Open } from './views.ts'
import { Tool } from './visual.tsx'

interface Props {
  column: Column
  count: number
  list: boolean
  writable: boolean
  inTabs: boolean
  startDrag?: (event: PointerEvent<HTMLElement>) => void
  save: Save
  open: Open
  notify: (text: string) => void
  children: ReactNode
}

export function ColumnHeader({
  column, count, list, writable, inTabs, startDrag, save, open, notify, children,
}: Props) {
  const header = useRef<HTMLElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [original, setOriginal] = useState<Column>()
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const settings = columnSettings(column)
  const fromKeyboard = useRef(false)
  const failed = useRef(false)

  function begin(keyboard = false) {
    fromKeyboard.current = keyboard
    failed.current = false
    setOriginal(column)
    setDraft(column.name)
  }

  useLayoutEffect(() => {
    if (!original) {
      if (fromKeyboard.current && document.activeElement === document.body)
        header.current?.querySelector<HTMLButtonElement>('.column-menu')?.focus({ preventScroll: true })
      fromKeyboard.current = false
      return
    }
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [original])

  // При повороте планшета шапка исчезает. Переносим незавершённый ввод в мобильное окно.
  useLayoutEffect(() => {
    if (!inTabs || !original || busy || document.querySelector('dialog[open]')) return
    open({ kind: 'editColumn', column: original, draft })
    setOriginal(undefined)
  }, [inTabs, original, busy, draft, open])

  if (inTabs) return null

  function finish() {
    // Tab и клик по соседней карточке оставляют фокус на выбранном элементе.
    if (!header.current?.contains(document.activeElement)) fromKeyboard.current = false
    setOriginal(undefined)
  }

  async function commit(leaving = false) {
    if (!original || busy || !input.current || (leaving && failed.current)) return
    const name = draft.trim()
    if (!name || name === original.name || name === column.name) return finish()

    // Уже открытое окно или соседнее поле не перекрываем ответом на фоновое сохранение.
    const resolveConflict = (error?: string) => {
      if (!header.current) return notify('Не удалось переименовать колонку. Проверьте её текущее название.')
      if (leaving || !header.current.contains(document.activeElement)) {
        const reason = writable ? 'Название изменилось. Нажмите Enter для сравнения.' : 'Право редактирования отозвано.'
        notify(error || reason)
        return
      }
      finish()
      open({ kind: 'editColumn', column: original, draft: name, error })
    }

    if (!writable || column.name !== original.name) return resolveConflict()
    // Блокировка кнопки не должна сбросить фокус при сохранении с клавиатуры.
    if (!leaving) input.current.focus({ preventScroll: true })
    setBusy(true)
    try {
      await save({ type: 'renameColumn', columnId: column.id, expectedName: original.name, name })
      finish()
    } catch (error) {
      // После ошибки повторяем запись только по явной команде или после изменения текста.
      failed.current = true
      if (error instanceof ApiError && error.status === 409) resolveConflict(error.message)
      else notify(message(error))
    } finally {
      setBusy(false)
    }
  }

  function pointerDown(event: PointerEvent<HTMLElement>) {
    // Нажатия из портала меню тоже всплывают до заголовка.
    if (
      !event.currentTarget.contains(event.target as Node) ||
      (event.target as Element).closest('.column-actions')
    ) return
    // При захвате указателя браузер отправляет dblclick владельцу захвата.
    // Начинаем перетаскивание с самого h2, если курсор был над текстом.
    event.stopPropagation()
    if (event.pointerType === 'mouse' && event.button === 0) event.preventDefault()
    startDrag?.(event)
  }

  return (
    <header
      ref={header}
      className="lane-title"
      data-status={settings.status}
      data-draggable={!original && startDrag ? '' : undefined}
      aria-keyshortcuts={writable ? 'F2' : undefined}
      onContextMenu={(e) => {
        if (
          !original && startDrag && e.currentTarget.contains(e.target as Node) &&
          !(e.target as Element).closest('.column-actions')
        ) e.preventDefault()
      }}
      onPointerDown={!original && startDrag ? pointerDown : undefined}
      onKeyDown={(e) => {
        if (!e.currentTarget.contains(e.target as Node)) return
        if (e.nativeEvent.isComposing) {
          e.stopPropagation()
          return
        }
        if (!original && writable && e.key === 'F2') {
          e.preventDefault()
          begin(true)
        } else if (original && e.target === input.current && e.key === 'Enter') {
          e.preventDefault()
          void commit()
        } else if (original && !busy && e.key === 'Escape') {
          e.preventDefault()
          finish()
        }
      }}
      onBlur={(e) => {
        if (original && document.hasFocus() && !e.currentTarget.contains(e.relatedTarget)) void commit(true)
      }}
    >
      <ColumnMark settings={settings} size={list ? 20 : 18} />
      {original ? (
        <span className="editable-title" data-value={draft || 'Название'}>
          <textarea
            ref={input}
            aria-label="Название колонки"
            aria-description="Enter сохранит название, Escape отменит изменение."
            rows={1}
            placeholder="Название"
            value={draft}
            onChange={(e) => {
              failed.current = false
              setDraft(e.target.value.replace(/[\r\n]+/g, ' '))
            }}
            maxLength={80}
            readOnly={busy || !writable}
            autoComplete="off"
            enterKeyHint="done"
          />
        </span>
      ) : (
        <h2
          title={column.name}
          onPointerDown={startDrag ? pointerDown : undefined}
          onDoubleClick={writable ? () => begin() : undefined}
        >
          {column.name}
        </h2>
      )}
      <span className="count">{count}</span>
      {original ? (
        <div key="rename" className="column-actions rename-actions">
          <Tool
            icon="check"
            size={20}
            label="Сохранить название"
            disabled={busy}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void commit()}
          />
          <Tool
            icon="close"
            size={26}
            label="Отменить переименование"
            disabled={busy}
            onMouseDown={(e) => e.preventDefault()}
            onClick={finish}
          />
        </div>
      ) : children}
    </header>
  )
}
