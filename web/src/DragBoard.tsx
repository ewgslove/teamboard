import { useLayoutEffect, useId, useState, useRef, type ReactNode } from 'react'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Modifier,
} from '@dnd-kit/core'
import type { Board, Card, Column } from '../shared/model.ts'
import type { Save } from './useTeamboard.ts'
import { message } from './api.ts'
import { ListLabels } from './ListLabels.tsx'
import { columnSettings } from '../shared/columnSettings.ts'
import { statusNames } from './ColumnMark.tsx'
import { laneStep, markScrollEdges } from './useBoardLayout.ts'
import type { FocusCard } from './views.ts'

type Drop = { columnId: string; beforeId?: string; unchanged: boolean }
interface Props {
  board: Board
  children: (target: Drop | undefined, dragging: boolean) => ReactNode
  render: (card: Card) => ReactNode
  notify: (text: string) => void
  focusCard: FocusCard
  save: Save
}

// Быстрый жест может дойти до края за одно событие. Прокручиваем по положению
// указателя, даже если он остановился, и прекращаем сразу после сброса или Escape.
function edgeSpeed(position: number, start: number, end: number) {
  const margin = Math.min(54, (end - start) / 4)
  if (position < start + margin) return -(start + margin - position) / margin
  if (position > end - margin) return (position - end + margin) / margin
  return 0
}

function scrollEdges(pointer: { current: { x: number; y: number } | null }, updateTarget: () => void) {
  const strip = document.querySelector<HTMLElement>('.lanes')!
  // При неподвижном указателе под ним меняются и карточки, и сами колонки.
  // Перехватываем прокрутку как всей доски, так и списка внутри каждой колонки.
  strip.addEventListener('scroll', updateTarget, true)
  const mobile = matchMedia('(max-width:740px)')
  let last = performance.now()
  let frame = requestAnimationFrame(tick)
  function tick(now: number) {
    frame = requestAnimationFrame(tick)
    const step = Math.min(24, Math.max(0, now - last)) * 0.9
    last = now
    if (!pointer.current) return
    const { x, y } = pointer.current
    const bounds = strip.getBoundingClientRect()
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return

    const list = strip.classList.contains('as-list')
    const area = list ? strip : strip.querySelector<HTMLElement>('.drop-zone .card-list')
    if (area && area.scrollHeight > area.clientHeight) {
      const { top, bottom } = area.getBoundingClientRect()
      const dy = edgeSpeed(y, top, bottom)
      if (dy) area.scrollBy(0, dy * step)
    }
    // На телефоне соседнюю колонку показывает move() по одному шагу за жест.
    if (!list && !mobile.matches && strip.scrollWidth > strip.clientWidth) {
      const dx = edgeSpeed(x, bounds.left, bounds.right)
      if (dx) strip.scrollBy(dx * step, 0)
    }
  }
  return () => {
    strip.removeEventListener('scroll', updateTarget, true)
    cancelAnimationFrame(frame)
  }
}

// Защищаем прокрутку телефона. Короткое касание открывает задачу, удержание начинает перенос.
export function DragBoard({ board, children, render, notify, focusCard, save }: Props) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 260, tolerance: 7 } })
  )
  const [picked, setPicked] = useState<Card>()
  const [target, setTarget] = useState<Drop>()
  const pointer = useRef<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    if (picked) return scrollEdges(pointer, updateTarget)
  }, [picked])

  function destination(): Drop | undefined {
    if (!picked || !pointer.current) return
    const { x, y } = pointer.current
    const lane = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-column]')
    const list = lane?.querySelector('.card-list')
    if (!list || !lane?.dataset.column) return
    // В канбане можно отпустить карточку под короткой колонкой.
    // В списке ограничиваемся видимой частью группы, без её заголовка.
    const bounds = list.getBoundingClientRect()
    const strip = lane.parentElement!
    const area = strip.getBoundingClientRect()
    const bottom = strip.classList.contains('as-list') ? bounds.bottom : lane.getBoundingClientRect().bottom
    if (
      x < bounds.left ||
      x > bounds.right ||
      y < Math.max(bounds.top, area.top) ||
      y > Math.min(bottom, area.bottom)
    )
      return
    const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-card]'))
    const next = rows.findIndex((row) => {
      if (row.dataset.card === picked.id) return false
      const rect = row.getBoundingClientRect()
      return y < rect.top + rect.height / 2
    })
    // Сравниваем позиции в одном видимом списке. Под фильтром между соседями
    // могут быть скрытые задачи, которые не должны менять место при возврате.
    const slot = next < 0 ? rows.length : next
    return {
      columnId: lane.dataset.column,
      beforeId: rows[slot]?.dataset.card,
      unchanged: rows[slot - 1]?.dataset.card === picked.id,
    }
  }
  function updateTarget() {
    setTarget(destination())
  }
  // На телефоне одно приближение к краю переводит ровно на одну колонку.
  // Чтобы пройти дальше, верните палец в центр и снова подведите к краю.
  const edge = useRef(0)
  function move() {
    updateTarget()
    const strip = document.querySelector<HTMLElement>('.lanes')
    if (
      !strip?.firstElementChild ||
      strip.classList.contains('as-list') ||
      !pointer.current ||
      !matchMedia('(max-width:740px)').matches
    )
      return
    const { x } = pointer.current
    const direction = x < 36 ? -1 : x > innerWidth - 36 ? 1 : 0
    if (direction && edge.current !== direction) {
      const step = laneStep(strip)
      const next = Math.round(strip.scrollLeft / step) + direction
      strip.scrollTo({
        left: step * next,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    }
    edge.current = direction
  }
  // Новая линия появляется только после отрисовки карточек. Считываем её
  // положение до показа кадра, включая смену колонки и автопрокрутку.
  const [boundary, setBoundary] = useState<number>()
  useLayoutEffect(() => {
    const line = target && document.querySelector('.insert-line')?.getBoundingClientRect()
    setBoundary(line ? line.top + line.height / 2 : undefined)
  }, [target])
  // Превью висит рядом с пальцем и остаётся внутри видимой области.
  const preview: Modifier = ({ transform, overlayNodeRect: rect }) => {
    if (!pointer.current) return transform
    const { x, y } = pointer.current
    if (!rect) return { ...transform, x, y }
    const left = Math.max(12, Math.min(x - rect.width / 2, innerWidth - rect.width - 12))
    // Сохраняем видимой и точку касания, и границу между карточками.
    const nearLine = boundary !== undefined && Math.abs(y - boundary) < rect.height + 28
    const limit = nearLine ? boundary : y
    const above = Math.min(y, limit) - rect.height - 20
    const below = Math.max(y, limit) + 20
    const top = above >= 10 ? above : Math.min(below, innerHeight - rect.height - 10)
    // Слой начинается в (0, 0). Если указатель успел переместиться до измерения,
    // позиция первого кадра не сдвинет следующие. Нужен только размер превью.
    return { ...transform, x: left, y: top }
  }
  function stop() {
    edge.current = 0
    setPicked(undefined)
    setTarget(undefined)
  }
  async function drop() {
    // Указатель можно отпустить до события scroll, поэтому ещё раз измеряем карточки.
    const to = destination()
    stop()
    if (!picked) return
    if (!to) {
      notify('Перенос отменён')
      focusCard({ id: picked.id })
      return
    }
    const { columnId, beforeId, unchanged } = to
    const column = board.columns.find((c) => c.id === columnId)
    if (!column || unchanged) return
    try {
      await save({ type: 'moveCard', cardId: picked.id, version: picked.version, columnId, beforeId })
      notify('Задача перемещена в «' + column.name + '»')
      focusCard({ id: picked.id, saved: true })
    } catch (e) {
      // До ответа оставляем исходный порядок. При отказе откатывать данные не нужно.
      notify(message(e))
      focusCard({ id: picked.id })
    }
  }
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={(args) => {
        pointer.current = args.pointerCoordinates
        return pointerWithin(args)
      }}
      autoScroll={false}
      accessibility={{
        screenReaderInstructions: { draggable: 'Откройте задачу клавишей Enter и выберите «Переместить».' },
        announcements: {
          onDragStart: () => 'Перенос задачи',
          onDragOver: (e) =>
            e.over ? 'Колонка ' + board.columns.find((c) => c.id === e.over?.id)?.name : undefined,
          onDragEnd: () => 'Перенос завершён',
          onDragCancel: () => 'Перенос отменён',
        },
      }}
      onDragStart={(e) => {
        notify('')
        setPicked(e.active.data.current?.card)
      }}
      onDragMove={move}
      onDragOver={updateTarget}
      onDragCancel={(e) => {
        stop()
        notify('Перенос отменён')
        focusCard({ id: String(e.active.id) })
      }}
      onDragEnd={drop}
    >
      {children(target, !!picked)}
      <DragOverlay
        modifiers={[preview]}
        dropAnimation={null}
        style={{ pointerEvents: 'none', left: 0, top: 0, width: 'min(246px, 72vw)', height: 'auto' }}
      >
        {picked && <div className="task dragged">{render(picked)}</div>}
      </DragOverlay>
    </DndContext>
  )
}

interface LaneProps {
  column: Column
  receiving: boolean
  current: boolean
  children: ReactNode
}

// Область сброса занимает всю высоту. Серая подложка заканчивается под задачами.
export function DropLane({ column, receiving, current, children }: LaneProps) {
  const { setNodeRef } = useDroppable({ id: column.id })
  return (
    <section
      ref={setNodeRef}
      className={'lane' + (receiving ? ' drop-zone' : '')}
      aria-label={column.name}
      aria-description={'Статус задач — ' + statusNames[columnSettings(column).status]}
      data-column={column.id}
      data-current={current || undefined}
    >
      <div className="lane-panel">{children}</div>
    </section>
  )
}

export function CardList({ children }: { children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = list.current!
    const observer = new ResizeObserver(() => markScrollEdges(node))
    observer.observe(node)
    observer.observe(node.firstElementChild!)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="card-list" tabIndex={-1} ref={list} onScroll={(e) => markScrollEdges(e.currentTarget)}>
      <div className="drop-area">{children}</div>
    </div>
  )
}

interface TileProps {
  card: Card
  list?: boolean
  readonly: boolean
  hint: string
  children: ReactNode
  before: boolean
  tabIndex?: number
  onOpen: () => void
}
export function Tile({ card, list, readonly, hint, children, before, tabIndex, onOpen }: TileProps) {
  const hintId = useId()
  const { setNodeRef, listeners, isDragging, attributes } = useDraggable({
    id: card.id,
    data: { card },
    disabled: readonly,
  })
  const task = (
    <>
      {before && <div className="insert-line" aria-hidden="true" />}
      <button
        type="button"
        ref={setNodeRef}
        {...listeners}
        className={'task' + (isDragging ? ' picked' : '')}
        data-card={card.id}
        tabIndex={tabIndex}
        data-readonly={readonly || undefined}
        aria-label={card.title}
        aria-describedby={readonly ? hintId : hintId + ' ' + attributes['aria-describedby']}
        onClick={onOpen}
      >
        {children}
      </button>
      <span hidden id={hintId}>
        {hint}
      </span>
    </>
  )
  if (!list) return task
  return (
    <div className="list-item">
      {task}
      <ListLabels card={card} />
    </div>
  )
}
