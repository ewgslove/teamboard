import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Icon, type IconName } from './visual.tsx'
import { dragColumn, type MoveColumn } from './columnDrag.ts'
import { useGesture, withEdgeScroll, type Gesture, type Point } from './gestures.ts'

interface Segment {
  id: string
  name: string
  icon?: IconName
  mark?: ReactNode
}

interface Props {
  label: string
  items: Segment[]
  active: number
  choose: (index: number) => void
  columns?: boolean
  move?: MoveColumn
  edit?: (index: number) => void
}

function measure(row: HTMLElement, button: HTMLElement) {
  const box = button.getBoundingClientRect()
  const x = box.left - row.getBoundingClientRect().left + row.scrollLeft
  return { x, width: box.width, center: x + box.width / 2 }
}

function place(row: HTMLElement, x: number, width: number) {
  row.style.setProperty('--thumb-x', x + 'px')
  row.style.setProperty('--thumb-width', width + 'px')
}

// Между двумя центрами плавно меняем и положение, и ширину подложки.
// Текст остаётся на месте. До отпускания пальца значение не меняется.
function scrub(row: HTMLElement, start: Point, from: number, choose: (to: number) => void): Gesture {
  const buttons = Array.from(row.querySelectorAll('button'))
  const active = row.querySelector<HTMLButtonElement>('[aria-pressed=true]')!
  const scroll = row.scrollLeft
  if (row.scrollWidth > row.clientWidth + 1 && buttons[from] !== active) {
    return {
      move: (point) => {
        row.scrollLeft = scroll + start.x - point.x
      },
      end() {},
    }
  }
  const slots = buttons.map((button) => measure(row, button))
  const origin = slots[from].center
  row.setAttribute('data-scrubbing', '')
  let to = from
  return withEdgeScroll(row, false, {
    move(point) {
      const cursor = origin + point.x - start.x + row.scrollLeft - scroll
      const upper = slots.findIndex((slot) => slot.center >= cursor)
      const right = upper < 0 ? slots.length - 1 : upper
      const left = Math.max(0, right - 1)
      const a = slots[left]
      const b = slots[right]
      const t = left === right ? 0 : Math.min(1, (cursor - a.center) / (b.center - a.center))
      place(row, a.x + (b.x - a.x) * t, a.width + (b.width - a.width) * t)
      buttons[to].removeAttribute('data-preview')
      to = t < 0.5 ? left : right
      buttons[to].setAttribute('data-preview', '')
    },
    end(commit) {
      buttons[to].removeAttribute('data-preview')
      row.removeAttribute('data-scrubbing')
      const target = commit ? buttons[to] : active
      const { x, width } = measure(row, target)
      place(row, x, width)
      target.focus({ preventScroll: true })
      if (commit) choose(to)
      else active.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    },
  })
}

export function Segmented({ label, items, active, choose, columns, move, edit }: Props) {
  const root = useRef<HTMLElement | null>(null)
  const ignoreClick = useRef(false)
  const touch = useRef(false)
  const lastTap = useRef<{ id: string; at: number } | null>(null)
  const identity = JSON.stringify(items.map((item) => item.id))
  const start = useGesture(identity + Boolean(move))
  const Root = columns ? 'nav' : 'div'

  useLayoutEffect(() => {
    const row = root.current!
    const update = () => {
      if (!row.clientWidth || row.hasAttribute('data-scrubbing')) return
      const current = row.querySelector<HTMLButtonElement>('[aria-pressed=true]')
      if (!current) return
      const { x, width } = measure(row, current)
      if (
        row.style.getPropertyValue('--thumb-x') !== x + 'px' ||
        row.style.getPropertyValue('--thumb-width') !== width + 'px'
      ) {
        row.removeAttribute('data-glide')
        place(row, x, width)
      }
    }
    const edges = () => {
      row.toggleAttribute('data-left', row.scrollLeft > 1)
      row.toggleAttribute('data-right', row.scrollLeft + row.clientWidth < row.scrollWidth - 1)
    }
    const resize = new ResizeObserver(() => {
      update()
      edges()
    })
    resize.observe(row)
    for (const button of row.querySelectorAll('button')) resize.observe(button)
    row.addEventListener('scroll', edges, { passive: true })
    update()
    edges()
    return () => {
      resize.disconnect()
      row.removeEventListener('scroll', edges)
    }
  }, [identity])

  useLayoutEffect(() => {
    const row = root.current!
    const button = row.querySelectorAll('button')[active]
    if (!button || !row.clientWidth) return
    const { x, width } = measure(row, button)
    row.setAttribute('data-glide', '')
    place(row, x, width)
    if (columns) button.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [active, identity, columns])

  return (
    <Root
      ref={(el) => {
        root.current = el
      }}
      className={(columns ? 'column-tabs' : 'view-switch') + ' segmented'}
      aria-label={label}
      role={columns ? undefined : 'group'}
    >
      {items.map((item, index) => (
        <button
          key={item.id}
          type="button"
          title={item.name}
          aria-label={item.name}
          aria-description={move ? 'Для перемещения удерживайте и потяните в сторону.' : undefined}
          aria-pressed={index === active}
          tabIndex={index === active ? 0 : -1}
          onDragStart={(e) => e.preventDefault()}
          onContextMenu={(e) => {
            if (move) e.preventDefault()
          }}
          onPointerDown={(e) => {
            const row = root.current!
            row.removeAttribute('data-keyboard')
            ignoreClick.current = false
            // В WebKit click после касания может иметь pointerType «mouse».
            touch.current = e.isPrimary && e.pointerType === 'touch'
            if (!touch.current) lastTap.current = null
            start(
              e,
              (origin) => {
                ignoreClick.current = true
                lastTap.current = null
                return scrub(row, origin, index, choose)
              },
              move &&
                ((origin) => {
                  ignoreClick.current = true
                  lastTap.current = null
                  return dragColumn(row, index, origin, move)
                })
            )
          }}
          onPointerCancel={() => {
            lastTap.current = null
          }}
          onClick={(event) => {
            if (event.detail && ignoreClick.current) return
            event.currentTarget.focus({ preventScroll: true })
            // WebKit может выдать два одиночных click без dblclick. Мышь сохраняет системный интервал.
            const previous = lastTap.current
            lastTap.current = null
            if (edit && event.detail) {
              const twice = touch.current
                ? previous?.id === item.id && event.timeStamp - previous.at <= 380
                : event.detail === 2
              if (twice) return edit(index)
              if (touch.current) lastTap.current = { id: item.id, at: event.timeStamp }
            }
            choose(index)
          }}
          aria-keyshortcuts={edit ? 'F2' : undefined}
          onKeyDown={(e) => {
            lastTap.current = null
            if (e.key === 'F2' && edit) {
              e.preventDefault()
              edit(index)
              return
            }
            const last = items.length - 1
            const to: Record<string, number> = {
              ArrowRight: index === last ? 0 : index + 1,
              ArrowLeft: index === 0 ? last : index - 1,
              Home: 0,
              End: last,
            }
            if (!Object.hasOwn(to, e.key)) return
            e.preventDefault()
            // После касания WebKit не всегда включает :focus-visible на следующей стрелке.
            root.current?.setAttribute('data-keyboard', '')
            const next = to[e.key]
            root.current?.querySelectorAll('button')[next]?.focus({ preventScroll: true })
            choose(next)
          }}
        >
          {item.icon ? (
            <>
              <Icon name={item.icon} size={18} />
              <span>{item.name}</span>
            </>
          ) : (
            <>
              {item.mark}
              <span className="segment-name">{item.name}</span>
            </>
          )}
        </button>
      ))}
    </Root>
  )
}
