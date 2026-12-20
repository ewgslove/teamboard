import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { autoUpdate, flip, offset, shift, size, useFloating } from '@floating-ui/react'
import { markScrollEdges } from './useBoardLayout.ts'
import type { Person } from '../shared/model.ts'
import { Avatar, Icon, Label, type IconName } from './visual.tsx'

export interface Option {
  id: string
  text: string
  hint?: string
  person?: Person
  preview?: string
  mark?: ReactNode
  tag?: boolean
  icon?: IconName
  vertical?: boolean
  disabled?: boolean
  danger?: boolean
  checked?: boolean
  divider?: boolean
}
interface MenuProps {
  label: string
  options: Option[]
  onPick: (id: string) => void
  value?: string
  name?: string
  className?: string
  children?: ReactNode
  disabled?: boolean
  align?: 'start' | 'end'
  preferTop?: boolean
  expandedWidth?: number
}

const tagPageSize = 7

// Для семи меток отводим их фактическую высоту, в том числе при переносе
// текста. Более длинные списки ограничиваем семью обычными строками.
function tagMenuHeight(popup: HTMLElement) {
  return popup.childElementCount <= tagPageSize ? popup.scrollHeight : tagPageSize * 40 + 16
}

// Начало и конец длинного списка могут состоять из строк разной высоты.
// Считаем, сколько названий целиком помещается от каждого края.
function fitRows(popup: HTMLElement, limit: number) {
  const style = getComputedStyle(popup)
  const padding = 2 * parseFloat(style.paddingTop)
  const columns = Number(style.getPropertyValue('--tag-columns')) || 1
  const rows = Array.from(popup.querySelectorAll('button')).filter((_, i) => i % columns === 0)
  function height(order: HTMLButtonElement[]) {
    let used = padding
    for (const row of order) {
      if (used + row.offsetHeight > limit) break
      used += row.offsetHeight
    }
    return (used > padding ? used : limit) + 'px'
  }
  popup.style.setProperty('--first-page', height(rows))
  popup.style.setProperty('--last-page', height(rows.reverse()))
  if (popup.classList.contains('board-menu')) markScrollEdges(popup)
}

// Выбор одного значения и меню действий имеют разную семантику,
// но одинаковые размещение, фокус и обработку клавиш.
export function Menu({
  label,
  options,
  onPick,
  value,
  name,
  className,
  children,
  disabled,
  align = 'end',
  preferTop,
  expandedWidth,
}: MenuProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const select = value !== undefined
  const tags = className === 'tag-picker'
  const boards = className === 'board-picker'
  const [byKeyboard, setByKeyboard] = useState(false)
  const selected = options.find((o) => o.id === value)
  const multi = options.some((o) => o.checked !== undefined)
  const description = multi
    ? options
        .filter((o) => o.checked)
        .map((o) => o.text)
        .join(', ') || 'Не выбраны'
    : selected?.text || 'Выбрать'
  const trigger = useRef<HTMLButtonElement | null>(null)
  const list = useRef<HTMLDivElement | null>(null)
  const active = useRef(0)
  // В задаче оставляем видимыми крестик и кнопку сохранения. Если высоты
  // почти нет (горизонтальный телефон), приоритет у самого списка.
  function bounds() {
    const body = trigger.current?.closest('.task-sheet .sheet-body')?.getBoundingClientRect()
    if (!body || (!tags && body.height < 270)) return { padding: 10 }
    const top = Math.max(10, Math.ceil(body.top))
    const bottom = Math.max(10, Math.ceil(innerHeight - body.bottom))
    return { padding: { top, bottom, left: 10, right: 10 } }
  }
  function gap() {
    const button = trigger.current
    const dock = button?.closest('.dock-controls')
    return button && dock ? button.getBoundingClientRect().top - dock.getBoundingClientRect().top + 8 : 6
  }
  const { refs, floatingStyles, isPositioned } = useFloating({
    open,
    strategy: 'fixed',
    placement: preferTop ? 'top-end' : align === 'end' ? 'bottom-end' : 'bottom-start',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(gap),
      !tags && flip(bounds),
      shift({ padding: 10 }),
      size(() => ({
        ...bounds(),
        apply: ({ elements, availableHeight }) => {
          const popup = elements.floating
          const height = Math.max(0, availableHeight)
          if (boards) return fitRows(popup, Math.min(height, 400))
          if (tags) return fitRows(popup, Math.min(height, tagMenuHeight(popup)))
          popup.style.maxHeight = height + 'px'
        },
      })),
    ],
  })
  function close(restore = true) {
    setOpen(false)
    if (restore) trigger.current?.focus({ preventScroll: true })
    if (tags && restore) {
      // После выбора на низком экране показываем и кнопку, и новые метки.
      // При клике в другое поле его собственная прокрутка имеет приоритет.
      requestAnimationFrame(() => {
        const group = trigger.current?.closest('.labels-group')
        const body = group?.closest('.sheet-body')
        if (!group || !body || document.activeElement !== trigger.current) return
        const rect = group.getBoundingClientRect()
        const bounds = body.getBoundingClientRect()
        if (rect.height < bounds.height && (rect.top < bounds.top || rect.bottom > bounds.bottom))
          group.scrollIntoView({ block: 'nearest' })
      })
    }
  }
  function focus(index: number) {
    const row = list.current?.querySelector<HTMLButtonElement>('[data-index="' + index + '"]')
    if (!row || row.disabled) return
    active.current = index
    if ((boards || tags) && (index === 0 || index === options.length - 1))
      list.current?.toggleAttribute('data-end', index !== 0)
    row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
  }
  const enabled = options.map((opt, i) => (opt.disabled ? -1 : i)).filter((i) => i >= 0)
  // Быстрый ввод и поворот экрана могут запустить анимацию формы.
  // Измеряем кнопку в конечном положении, не затрагивая другие анимации.
  function finishSheetEntrance() {
    const panel = trigger.current?.closest('.sheet-inner')
    for (const motion of panel?.getAnimations() ?? []) {
      if (motion instanceof CSSAnimation && motion.animationName === 'present-sheet') motion.finish()
    }
  }
  function show(last = false) {
    if (!enabled.length) return
    finishSheetEntrance()
    // Переход с клавиатуры может опередить прокрутку длинного списка.
    // Видимые кнопки не двигаем — их координаты привязаны к меню.
    const box = trigger.current?.getBoundingClientRect()
    if (box && (box.top < 0 || box.bottom > innerHeight || box.left < 0 || box.right > innerWidth))
      trigger.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    const index = options.findIndex((o) => o.id === value && !o.disabled)
    active.current = last ? enabled[enabled.length - 1] : index >= 0 ? index : enabled[0]
    setOpen(true)
  }
  useEffect(() => {
    if (disabled || !enabled.length) setOpen(false)
  }, [disabled, enabled.length])
  useLayoutEffect(() => {
    if (!tags || !open) return
    // Новая строка меток меняет высоту формы и сдвигает меню из-под пальца.
    // Пока список открыт, прокручиваются только сами метки.
    const button = trigger.current
    const popup = list.current
    const body = button?.closest<HTMLElement>('.sheet-body')
    const field = button?.closest('.labels-group')?.querySelector<HTMLElement>('.labels-input')
    if (!field || !button || !body || !popup) return
    field.style.height = field.getBoundingClientRect().height + 'px'
    // У некоторых форм внизу нет запаса прокрутки. Добавляем его только
    // на время выбора, сохраняя исходную высоту окна и положение кнопки сохранения.
    const reset = () => {
      body.style.height = ''
      body.style.paddingBottom = ''
    }
    const reveal = () => {
      reset()
      finishSheetEntrance()
      const bounds = body.getBoundingClientRect()
      const anchor = button.getBoundingClientRect()
      const available = Math.floor(bounds.bottom) - anchor.bottom - gap()
      const needed = Math.min(tagMenuHeight(popup), bounds.height - anchor.height - gap() - 8)
      let move = Math.ceil(needed - available)
      // Если сверху остался обрывок строки, доводим следующий ряд до края.
      if (move > 0) {
        const rows = body.querySelectorAll('.task-inputs .field, .properties > .choice, .deadline, .labels-group')
        for (const row of rows) {
          const start = Math.floor(row.getBoundingClientRect().top - bounds.top) + 1
          if (start >= move && start - move < 40) {
            move = start
            break
          }
        }
      }
      const extra = move - (body.scrollHeight - body.clientHeight - body.scrollTop)
      if (extra > 0) {
        body.style.height = bounds.height + 'px'
        body.style.paddingBottom = parseFloat(getComputedStyle(body).paddingBottom) + extra + 'px'
      }
      if (anchor.top < bounds.top) body.scrollTop += anchor.top - bounds.top
      else if (move > 0) body.scrollTop += move
    }
    reveal()
    window.addEventListener('resize', reveal)
    window.visualViewport?.addEventListener('resize', reveal)
    return () => {
      window.removeEventListener('resize', reveal)
      window.visualViewport?.removeEventListener('resize', reveal)
      reset()
      field.style.height = ''
    }
  }, [open, tags])
  useEffect(() => {
    if (!open) return
    if (isPositioned) focus(active.current)
    let pressing = false
    const outside = (e: Event) => {
      // WebKit при повторном клике сначала переводит фокус с пункта на сам диалог.
      if (e.type === 'focusin' && e.target === trigger.current?.closest('dialog')) return
      // После выбора меток форма может стать выше. Даём нажатой кнопке
      // получить click до того, как она сдвинется при закрытии списка.
      if (tags && (e.type === 'mousedown' || e.type === 'mouseup')) {
        pressing = e.type === 'mousedown'
        return
      }
      if (pressing && e.type === 'focusin') return
      if (
        e.target instanceof Node &&
        !list.current?.contains(e.target) &&
        !trigger.current?.contains(e.target)
      ) {
        close(false)
        // Клик по пустому месту не отдаёт фокус другому полю.
        if (e.type !== 'focusin')
          requestAnimationFrame(() => {
            if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true })
          })
      }
    }
    // После касания Firefox может прислать только событие мыши.
    const events = tags
      ? ['mousedown', 'mouseup', 'click', 'focusin']
      : ['pointerdown', 'mousedown', 'focusin']
    for (const event of events) document.addEventListener(event, outside, true)
    return () => {
      for (const event of events) document.removeEventListener(event, outside, true)
    }
  }, [open, isPositioned, tags])

  function navigate(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      close()
      return
    }
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      close()
      return
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      focus(e.key === 'Home' ? enabled[0] : enabled[enabled.length - 1])
      return
    }
    const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown'
    const horizontal = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
    if (vertical || horizontal) {
      const columns = tags && list.current
        ? Number(getComputedStyle(list.current).getPropertyValue('--tag-columns')) || 1
        : 1
      if (horizontal && columns < 2) return
      e.preventDefault()
      // Влево и вправо идём по порядку, вверх и вниз — по своей колонке.
      // При лимите выбора в ней может остаться одна доступная метка.
      let items = enabled
      if (vertical && columns > 1) {
        const sameColumn = enabled.filter((i) => i % columns === active.current % columns)
        if (sameColumn.length > 1) items = sameColumn
      }
      const step = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1
      focus(items[(items.indexOf(active.current) + step + items.length) % items.length])
    } else if (e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key) && !e.ctrlKey && !e.metaKey) {
      const pos = enabled.indexOf(active.current)
      const match = [...enabled.slice(pos + 1), ...enabled.slice(0, pos + 1)].find((i) =>
        options[i].text.toLowerCase().startsWith(e.key.toLowerCase())
      )
      if (match !== undefined) focus(match)
    }
  }
  return (
    <>
      {select && name && <input type="hidden" name={name} value={value} disabled={disabled} />}
      <button
        ref={(node) => {
          trigger.current = node
          refs.setReference(node)
        }}
        type="button"
        className={className || 'choice'}
        disabled={disabled || !enabled.length}
        aria-label={label}
        aria-haspopup={select ? 'listbox' : 'menu'}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-description={boards ? description : undefined}
        aria-describedby={!boards && (select || multi) ? id + '-value' : undefined}
        onClick={(event) => {
          if (open) return close()
          if (boards) setByKeyboard(event.detail === 0)
          show()
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (boards) setByKeyboard(true)
            show(e.key === 'ArrowUp')
          }
          if (e.key === 'Escape' && open) {
            e.preventDefault()
            e.stopPropagation()
            close()
          }
        }}
      >
        {children || (
          <>
            <span>{label}</span>
            <span className="choice-value">{selected?.text || 'Выбрать'}</span>
            <Icon name="down" size={16} />
          </>
        )}
      </button>
      {!boards && (select || multi) && (
        <span id={id + '-value'} hidden>
          {description}
        </span>
      )}
      {open &&
        !disabled &&
        createPortal(
          <div
            ref={(node) => {
              list.current = node
              refs.setFloating(node)
            }}
            id={id}
            role={select ? 'listbox' : 'menu'}
            aria-label={label}
            onKeyDown={(e) => {
              if (boards) setByKeyboard(true)
              navigate(e)
            }}
            onScroll={boards ? (event) => markScrollEdges(event.currentTarget) : undefined}
            data-short={(tags && options.length <= tagPageSize) || undefined}
            data-keyboard={(boards && byKeyboard) || undefined}
            onPointerMove={boards && byKeyboard ? () => setByKeyboard(false) : undefined}
            className={boards ? 'popup board-menu' : tags ? 'popup tag-menu' : 'popup'}
            style={{
              ...floatingStyles,
              visibility: isPositioned ? 'visible' : 'hidden',
              width: expandedWidth,
            }}
          >
            {options.map((option, i) => (
              <button
                type="button"
                role={select ? 'option' : option.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                aria-checked={option.checked}
                aria-selected={select ? value === option.id : undefined}
                className={'option' + (option.danger ? ' danger' : '') + (option.divider ? ' divided' : '')}
                key={option.id}
                tabIndex={-1}
                data-index={i}
                data-vertical={option.vertical || undefined}
                onFocus={() => (active.current = i)}
                disabled={option.disabled}
                onClick={(event) => {
                  if (multi) event.currentTarget.focus({ preventScroll: true })
                  else close()
                  onPick(option.id)
                }}
              >
                {option.mark}
                {select && !option.mark && (
                  <span className="check-space">
                    {value === option.id ? (
                      <Icon name="check" size={20} />
                    ) : (
                      option.icon && <Icon name={option.icon} size={16} />
                    )}
                  </span>
                )}
                {option.preview === '' ? (
                  <span className="option-preview solid-sample" aria-hidden="true" />
                ) : (
                  option.preview && <img className="option-preview" src={option.preview} alt="" />
                )}
                {option.person ? (
                  <Avatar person={option.person} size={26} />
                ) : (
                  !select && option.icon && <Icon name={option.icon} size={19} />
                )}
                <span className="option-text">
                  {option.tag ? <Label text={option.text} /> : option.text}
                  {option.hint && <small>{option.hint}</small>}
                </span>
                {option.mark && select && (
                  <span className="check-space">{value === option.id && <Icon name="check" size={20} />}</span>
                )}
                {option.checked && <Icon name="check" size={20} />}
              </button>
            ))}
          </div>,
          trigger.current?.closest('dialog') || document.body
        )}
    </>
  )
}
