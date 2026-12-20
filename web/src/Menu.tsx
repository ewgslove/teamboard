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

function markMenuScroll(popup: HTMLElement) {
  if (!popup.classList.contains('tag-menu')) return markScrollEdges(popup)
  // На устройствах со скрытой полосой прокрутки показываем положение в списке.
  const range = popup.scrollHeight - popup.clientHeight
  if (range <= 0 || popup.offsetWidth > popup.clientWidth) {
    popup.style.removeProperty('--thumb-size')
    return
  }
  const track = popup.clientHeight - 24
  const size = Math.max(16, Math.round((track * popup.clientHeight) / popup.scrollHeight))
  const top = 4 + ((track - size) * popup.scrollTop) / range
  popup.style.setProperty('--thumb-size', size + 'px')
  popup.style.setProperty('--thumb-top', top + 'px')
}

// Начало и конец длинного списка могут состоять из строк разной высоты.
// Считаем, сколько названий целиком помещается от каждого края.
function fitRows(popup: HTMLElement, limit: number) {
  const padding = 2 * parseFloat(getComputedStyle(popup).paddingTop)
  const rows = Array.from(popup.querySelectorAll('button'))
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
  markMenuScroll(popup)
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
          if (tags) return fitRows(popup, Math.min(height, 296))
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
  function show(last = false) {
    if (!enabled.length) return
    // Быстрый ввод может открыть меню, пока форма ещё выезжает снизу.
    // Кнопку нужно измерить в конечном положении, не затрагивая другие анимации.
    const panel = trigger.current?.closest('.sheet-inner')
    for (const motion of panel?.getAnimations() ?? []) {
      if (motion instanceof CSSAnimation && motion.animationName === 'present-sheet') motion.finish()
    }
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
      const bounds = body.getBoundingClientRect()
      const anchor = button.getBoundingClientRect()
      const available = bounds.bottom - anchor.bottom - gap()
      const needed = Math.min(popup.scrollHeight, 4 * 40 + 16, bounds.height - anchor.height - gap() - 8)
      const move = Math.ceil(needed - available)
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
    const pos = enabled.indexOf(active.current)
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault()
      const i =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? enabled.length - 1
            : (pos + (e.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length
      focus(enabled[i])
    } else if (e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key) && !e.ctrlKey && !e.metaKey) {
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
            onScroll={boards || tags ? (event) => markMenuScroll(event.currentTarget) : undefined}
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
