import { useEffect, useLayoutEffect, useId, useRef, useState } from 'react'
import { Icon, Tool } from './visual.tsx'

const pad = (n: number) => String(n).padStart(2, '0')
function iso(date: Date) {
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
}

export function asDate(text: string): string | null {
  if (!text.trim()) return null
  const value = text.trim().split('.').reverse().join('-')
  const date = new Date(value + 'T12:00:00')
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || Number.isNaN(date.getTime()) || iso(date) !== value) {
    throw new Error('Проверьте срок. Введите дату в формате ДД.ММ.ГГГГ.')
  }
  return value
}
export const asText = (date?: string | null) => date?.split('-').reverse().join('.') || ''

// Календарь раскрывается в потоке формы. На телефоне он не перекрывает поле или клавиатуру.
export function Deadline({
  value,
  set,
  disabled,
}: {
  value: string
  set: (v: string) => void
  disabled: boolean
}) {
  const id = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [cursor, setCursor] = useState(new Date())
  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])
  const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
  const offset = (start.getDay() + 6) % 7
  const count = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()
  // Фокус переносится сразу после отрисовки. Иначе Escape может закрыть всю форму.
  useLayoutEffect(() => {
    if (!open || disabled) return
    const day = grid.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')
    day?.focus({ preventScroll: true })
    // Если месяц целиком не помещается, в поле зрения должен остаться день с фокусом.
    day?.closest('.calendar')?.scrollIntoView({ block: 'nearest' })
    // Firefox может вернуть прокрутку к полю ввода после обработки Enter.
    const frame = requestAnimationFrame(() => {
      if (day && document.activeElement === day) day.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [open, cursor, disabled])
  function show() {
    if (!open) {
      let selected
      try {
        selected = asDate(value)
      } catch {
        selected = null
      }
      setCursor(selected ? new Date(selected + 'T12:00:00') : new Date())
    }
    setOpen(!open)
  }
  function close() {
    setOpen(false)
    toggle.current?.focus({ preventScroll: true })
    toggle.current?.scrollIntoView({ block: 'nearest' })
  }
  function pick(date?: Date) {
    set(date ? asText(iso(date)) : '')
    close()
  }
  function month(step: number) {
    setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + step, 1))
  }
  return (
    <div
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.stopPropagation()
          e.preventDefault()
          close()
        }
      }}
    >
      <div className="deadline">
        <label htmlFor={id} className="property">
          <Icon name="clock" />
          Срок
        </label>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          name="dueDate"
          placeholder={editing ? 'ДД.ММ.ГГГГ' : 'Без срока'}
          aria-description="Дата в формате ДД.ММ.ГГГГ"
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          autoComplete="off"
          value={value}
          onChange={(e) => {
            const raw = e.target.value
            // Сохраняем позицию курсора при правке в середине и удалении.
            if (raw.length <= value.length || e.target.selectionStart !== raw.length) return set(raw)
            const digits = raw.replace(/\./g, '')
            if (!/^\d{1,8}$/.test(digits) || raw.endsWith('.')) return set(raw)
            set([digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('.'))
          }}
          maxLength={10}
          disabled={disabled}
        />
        {!disabled && (
          <button
            className="tool"
            type="button"
            ref={toggle}
            aria-label="Календарь"
            aria-expanded={open}
            onClick={show}
          >
            <Icon name="calendar" />
          </button>
        )}
      </div>
      {open && !disabled && (
        <div className="calendar" role="group" aria-label="Выбор даты">
          <div className="month">
            <Tool label="Предыдущий месяц" icon="left" onClick={() => month(-1)} />
            <strong aria-live="polite">
              {cursor.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}
            </strong>
            <Tool label="Следующий месяц" icon="right" onClick={() => month(1)} />
          </div>
          <div
            className="days"
            ref={grid}
            onKeyDown={(e) => {
              const jump: Record<string, number> = { ArrowDown: 7, ArrowUp: -7, ArrowRight: 1, ArrowLeft: -1 }
              if (jump[e.key]) {
                e.preventDefault()
                setCursor(new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + jump[e.key]))
              }
            }}
          >
            {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => (
              <span key={d}>{d}</span>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <span key={'gap' + i} />
            ))}
            {Array.from({ length: count }, (_, i) => {
              const day = new Date(cursor.getFullYear(), cursor.getMonth(), i + 1)
              return (
                <button
                  key={i}
                  type="button"
                  tabIndex={i + 1 === cursor.getDate() ? 0 : -1}
                  aria-label={asText(iso(day))}
                  aria-pressed={value === asText(iso(day))}
                  aria-current={iso(day) === iso(new Date()) ? 'date' : undefined}
                  onClick={() => pick(day)}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
          <div className="month">
            <button type="button" className="text-button" onClick={() => pick(new Date())}>
              Сегодня
            </button>
            <button type="button" className="text-button" onClick={() => pick()}>
              Без срока
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
