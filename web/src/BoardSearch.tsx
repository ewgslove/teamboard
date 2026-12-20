import { memo, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Board, Card, Column, Member } from '../shared/model.ts'
import { columnSettings } from '../shared/columnSettings.ts'
import { ColumnMark } from './ColumnMark.tsx'
import { matches, taskCount } from './boardModel.ts'
import { findTasks, highlightParts, type SearchHit } from './search.ts'
import { SearchField } from './SearchField.tsx'
import { followViewport } from './Sheet.tsx'
import { Faces, Icon } from './visual.tsx'

interface Props {
  board: Board
  members: Member[]
  userId: string
  initialQuery: string
  filter: string
  filterName: string
  close: () => void
  apply: (query: string, filter: string) => void
  open: (column: Column, card: Card) => void
}

function highlight(text: string, terms: string[]) {
  if (!terms.length) return text
  return highlightParts(text, terms).map((part, i) =>
    part.match ? <mark key={i}>{part.text}</mark> : part.text
  )
}

const Result = memo(function Result({ hit }: { hit: SearchHit }) {
  const { card, column, people, terms, detail } = hit
  const names = people.map((person) => person.name.split(' ')[0]).join(', ')
  const extraLine = detail && !people.some((person) => person.name === detail) && !detail.startsWith('#')
  const info = extraLine ? names : detail || names
  return (
    <>
      <ColumnMark settings={columnSettings(column)} />
      <span className="hit-label">
        <b>{highlight(card.title, terms)}</b>
        <small>
          <span>{column.name}</span>
          {info && <span>{highlight(info, terms)}</span>}
        </small>
        {extraLine && <span className="hit-detail">{highlight(detail, terms)}</span>}
      </span>
      {!!people.length && <Faces people={people} limit={2} size={26} />}
    </>
  )
})

// Черновик запроса живёт в окне. При вводе и отмене карточки под ним остаются на месте.
export function BoardSearch({
  board,
  members,
  userId,
  initialQuery,
  filter,
  filterName,
  close,
  apply,
  open,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const [query, setQuery] = useState(initialQuery)
  const [ignoreFilter, setIgnoreFilter] = useState(false)
  const [activeId, setActiveId] = useState('')
  const byKeys = useRef(false)
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined)
  const scope = ignoreFilter ? 'all' : filter
  const hits = useMemo(() => findTasks(board, members, query), [board, members, query])
  const rows =
    scope === 'all' ? hits : hits.filter(({ card, column }) => matches(card, column, scope, userId))
  const index = Math.max(
    0,
    rows.findIndex((hit) => hit.card.id === activeId)
  )
  const current = rows[index]
  const draft = query.trim()
  const input = () => dialog.current?.querySelector('input')

  useLayoutEffect(() => {
    const box = dialog.current!
    box.showModal()
    const field = box.querySelector('input')!
    field.focus({ preventScroll: true })
    field.select()
    const stop = followViewport(box, list.current!)
    return () => {
      stop?.()
      box.close()
    }
  }, [])

  // При повороте и открытии клавиатуры не теряем выбранную строку.
  useLayoutEffect(() => {
    const node = list.current!
    const reveal = () => {
      if (byKeys.current) node.children[index]?.scrollIntoView({ block: 'nearest' })
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(node)
    reveal()
    return () => observer.disconnect()
  }, [index, current?.card.id])

  function scrolled() {
    const box = list.current
    if (!box || byKeys.current || !current) return
    const mouse = pointer.current
    const hit = mouse && document.elementFromPoint(mouse.x, mouse.y)?.closest<HTMLElement>('[role=option]')
    if (hit && box.contains(hit)) {
      setActiveId(hit.dataset.id!)
      return
    }
    const frame = box.getBoundingClientRect()
    const active = box.children[index].getBoundingClientRect()
    if (active.bottom > frame.top && active.top < frame.bottom) return
    const first = Array.from(box.children).find((row) => row.getBoundingClientRect().top >= frame.top)
    if (first instanceof HTMLElement) setActiveId(first.dataset.id!)
  }

  function change(text: string) {
    setQuery(text)
    setActiveId('')
    byKeys.current = true
    list.current?.scrollTo(0, 0)
  }
  function showAll() {
    setIgnoreFilter(true)
    change(query)
    input()?.focus({ preventScroll: true })
  }
  function visit(hit: SearchHit) {
    setActiveId(hit.card.id)
    input()?.focus({ preventScroll: true })
    open(hit.column, hit.card)
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !current) return
    if (event.key === 'Enter') {
      event.preventDefault()
      visit(current)
      return
    }
    const arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp'
    // Home и End в непустой строке перемещают курсор. С Ctrl они выбирают крайние результаты.
    const edge = (event.key === 'Home' || event.key === 'End') && (!query || event.ctrlKey)
    if (!arrow && !edge) return
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    const next = edge
      ? event.key === 'Home'
        ? 0
        : rows.length - 1
      : (index + step + rows.length) % rows.length
    byKeys.current = true
    setActiveId(rows[next].card.id)
  }

  return (
    <dialog
      className="board-search"
      aria-label="Поиск по доске"
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === dialog.current) close()
      }}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.code === 'KeyK') {
          event.preventDefault()
          input()?.focus({ preventScroll: true })
          input()?.select()
        }
      }}
    >
      <div className="search-panel">
        <div className="search-top">
          <SearchField
            role="combobox"
            aria-label="Поиск задач"
            placeholder="Поиск задач"
            value={query}
            change={change}
            aria-autocomplete="list"
            aria-controls={id}
            aria-expanded="true"
            aria-activedescendant={current ? id + '-' + index : undefined}
            onKeyDown={navigate}
          />
          <button className="search-action cancel-search" onClick={close}>
            Отмена
          </button>
        </div>
        <div className="search-context" data-empty={!rows.length || undefined}>
          {scope !== 'all' ? (
            <button
              className="search-scope"
              aria-label={'Снять фильтр «' + filterName + '»'}
              onClick={showAll}
            >
              <span>{filterName}</span>
              <Icon name="close" size={20} />
            </button>
          ) : !draft && rows.length ? (
            <span className="search-board-name">{board.name}</span>
          ) : null}
          {rows.length > 0 && (
            <span className="match-count" role="status">
              {taskCount(rows.length)}
            </span>
          )}
          {rows.length > 0 && (draft || initialQuery || ignoreFilter) && (
            <button className="search-action apply-search" onClick={() => apply(draft, scope)}>
              Показать на доске
            </button>
          )}
        </div>
        <div
          id={id}
          ref={list}
          role="listbox"
          aria-label="Найденные задачи"
          className="search-results"
          onScroll={scrolled}
          onWheel={(event) => {
            byKeys.current = false
            pointer.current = { x: event.clientX, y: event.clientY }
          }}
          onPointerDown={() => {
            byKeys.current = false
            pointer.current = undefined
          }}
        >
          {rows.map((hit, i) => (
            <div
              key={hit.card.id}
              role="option"
              id={id + '-' + i}
              aria-label={[
                hit.card.title,
                hit.column.name,
                ...hit.people.map((person) => person.name),
                hit.people.some((person) => person.name === hit.detail) ? null : hit.detail,
              ]
                .filter(Boolean)
                .join(', ')}
              aria-selected={i === index}
              data-id={hit.card.id}
              className="search-hit"
              onPointerMove={(event) => {
                // WebKit повторяет pointermove после прокрутки даже у неподвижной мыши.
                const { clientX: x, clientY: y } = event
                if (event.pointerType !== 'mouse' || (x === pointer.current?.x && y === pointer.current.y))
                  return
                pointer.current = { x, y }
                byKeys.current = false
                setActiveId(hit.card.id)
              }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => visit(hit)}
            >
              <Result hit={hit} />
            </div>
          ))}
        </div>
        {!rows.length && (
          <section className="search-none empty-results" role="status">
            {hits.length ? (
              <>
                <h2>Фильтр скрывает {taskCount(hits.length, 'задачу')}</h2>
                <button className="search-action" onClick={showAll}>
                  Показать без фильтра
                </button>
              </>
            ) : draft ? (
              <>
                <h2>Задачи не найдены</h2>
                <p>Попробуйте искать по части названия, исполнителю или метке</p>
              </>
            ) : (
              <h2>На доске пока нет задач</h2>
            )}
          </section>
        )}
      </div>
    </dialog>
  )
}
