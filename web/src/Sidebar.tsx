import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { autoUpdate, offset, shift, useFloating } from '@floating-ui/react'
import type { Board, Project, Workspace } from '../shared/model.ts'
import { matches, shortcuts } from './boardModel.ts'
import { markScrollEdges, useMedia } from './useBoardLayout.ts'
import type { Open } from './views.ts'
import { Avatar, Brand, Icon, ProjectAvatar, Tool } from './visual.tsx'

// В свёрнутом меню названия нужны и при наведении, и при переходе Tab.
// Та же библиотека, что в меню выбора, удерживает подпись у края экрана.
function RailHint({ anchor }: { anchor: HTMLButtonElement }) {
  const { refs, floatingStyles, isPositioned } = useFloating({
    elements: { reference: anchor },
    strategy: 'fixed',
    placement: 'right',
    middleware: [offset(14), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  })
  const text = anchor.getAttribute('aria-description') || anchor.getAttribute('aria-label')
  return createPortal(
    <div
      ref={refs.setFloating}
      className="rail-hint"
      style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }}
      aria-hidden="true"
    >
      {text}
    </div>,
    document.body
  )
}

interface Props {
  data: Workspace
  project?: Project
  board?: Board
  open: Open
  chooseBoard: (id: string) => void
  dark: boolean
  toggleTheme: () => void
  demo: boolean
  writable: boolean
  filter: string
  setFilter: (id: string) => void
  search: () => void
  drawer: boolean
  rail: boolean
  toggleMenu: () => void
  sceneFor: (board: Board, index: number) => { preview: string }
}

export function Sidebar({
  data,
  project,
  board,
  open,
  chooseBoard,
  dark,
  toggleTheme,
  demo,
  writable,
  filter,
  setFilter,
  search,
  drawer,
  rail,
  toggleMenu,
  sceneFor,
}: Props) {
  const [hint, setHint] = useState<HTMLButtonElement | null>(null)
  useLayoutEffect(() => setHint(null), [rail, board?.id])
  useEffect(() => {
    if (!hint) return
    const hide = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHint(null)
    }
    document.addEventListener('keydown', hide)
    return () => document.removeEventListener('keydown', hide)
  }, [hint])
  const short = useMedia('(max-height: 689px)')
  const [expanded, setExpanded] = useState<boolean>()
  const unfolded = expanded ?? (filter !== 'all' || (!short && (project?.boards.length || 0) <= 6))
  const boardLinks = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const list = boardLinks.current
    const current = list?.querySelector<HTMLElement>('[aria-current=page]')
    if (!list || !current) return
    const edges = () => markScrollEdges(list)
    const reveal = () => {
      if (current.getClientRects().length) {
        // У длинного названия оставляем столько свободного места, сколько помещается.
        const space = Math.max(0, list.clientHeight - current.offsetHeight) / 2
        list.style.setProperty('--reveal', Math.min(16, space) + 'px')
        current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
      edges()
    }
    reveal()
    const reposition = new ResizeObserver(reveal)
    reposition.observe(list)
    list.addEventListener('scroll', edges, { passive: true })
    return () => {
      reposition.disconnect()
      list.removeEventListener('scroll', edges)
    }
  }, [drawer, rail, board?.id, project?.boards.length])
  const member = project?.members.find((m) => m.id === data.me.id)
  const roleNames = { owner: 'Владелец проекта', editor: 'Участник проекта', viewer: 'Наблюдатель' }
  const invites = data.invites.filter((i) => i.person.id === data.me.id)
  // В узкой панели порядок Tab совпадает с видимым порядком сверху вниз.
  const boardTitle = project && (
    <div className="section-title">
      <span>Доски{project.boards.length > 6 && ' · ' + project.boards.length}</span>
      {writable && (
        <Tool
          label="Новая доска"
          title={rail ? undefined : 'Новая доска'}
          icon="plus"
          size={18}
          onClick={() => open({ kind: 'createBoard', project })}
        />
      )}
    </div>
  )
  const themeButton = (
    <Tool
      icon={dark ? 'sun' : 'moon'}
      size={21}
      label={dark ? 'Светлая тема' : 'Тёмная тема'}
      title={rail ? undefined : dark ? 'Светлая тема' : 'Тёмная тема'}
      onClick={toggleTheme}
    />
  )
  return (
    <aside
      className="sidebar"
      role={drawer ? 'dialog' : undefined}
      aria-modal={drawer || undefined}
      aria-label="Навигация"
      id="navigation"
      onPointerOver={(event) => {
        if (rail && event.pointerType === 'mouse') setHint((event.target as Element).closest('button'))
      }}
      onPointerLeave={() => setHint(null)}
      onFocus={(event) => {
        if (rail && event.target.matches(':focus-visible')) setHint(event.target.closest('button'))
      }}
      onBlur={() => setHint(null)}
      onScrollCapture={() => setHint(null)}
      onClick={() => setHint(null)}
    >
      <div className="brand-row">
        {!rail && <Brand />}
        <button
          type="button"
          className="panel-toggle"
          aria-expanded={!rail}
          onClick={toggleMenu}
          aria-label={rail ? 'Открыть меню' : 'Скрыть меню'}
          data-dismiss={drawer || undefined}
          title={rail || drawer ? undefined : 'Скрыть меню'}
        >
          <Icon name={drawer ? 'close' : 'panel'} size={drawer ? 34 : rail ? 23 : 22} />
        </button>
      </div>
      <button
        className="workspace-button"
        aria-label="Выбрать проект"
        aria-description={project?.name}
        title={rail ? undefined : project?.name || 'Проекты'}
        onClick={() => open({ kind: 'projects' })}
      >
        <ProjectAvatar id={project?.id} name={project?.name} />
        <span className="identity">
          <b>{project?.name || 'Проекты'}</b>
          <small>{member ? roleNames[member.role] : 'Выбрать проект'}</small>
        </span>
        <Icon name="down" size={16} />
      </button>
      <div className="nav-scroll">
        <nav aria-label="Меню проекта" className="project-tools">
          {!!board?.columns.length && (
            <button
              type="button"
              className="nav-row side-search"
              aria-label="Поиск по доске"
              aria-keyshortcuts="Control+k Meta+k"
              title={rail ? undefined : 'Поиск по доске'}
              onClick={search}
            >
              <Icon name="search" size={21} />
              <span>Поиск задач</span>
              <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl'} K</kbd>
            </button>
          )}
          {project && (
            <button
              className="nav-row"
              aria-label="Участники"
              title={rail ? undefined : 'Участники'}
              onClick={() => open({ kind: 'members', project })}
            >
              <Icon name="members" size={22} />
              <span>Участники</span>
              <small>{project.members.length}</small>
            </button>
          )}
          {invites.length > 0 && (
            <button
              className="nav-row"
              aria-label="Приглашения"
              title={rail ? undefined : 'Приглашения'}
              onClick={() => open({ kind: 'invitations' })}
            >
              <Icon name="addUser" />
              <span>Приглашения</span>
              <small className="unread">{invites.length}</small>
            </button>
          )}
        </nav>
        {project && (
          <nav aria-label="Доски" className="board-links">
            {!rail && boardTitle}
            <div className="board-options" ref={boardLinks}>
              {project.boards.map((b, i) => {
                const scene = sceneFor(b, i)
                const current = board?.id === b.id
                return (
                  <button
                    key={b.id}
                    className="nav-row board-link"
                    title={rail ? undefined : b.name}
                    aria-label={b.name}
                    aria-current={current ? 'page' : undefined}
                    onClick={() => chooseBoard(b.id)}
                  >
                    {scene.preview ? <img src={scene.preview} alt="" /> : <Icon name="boards" />}
                    <span>{b.name}</span>
                  </button>
                )
              })}
            </div>
            {rail && boardTitle}
          </nav>
        )}
        {!!board?.columns.length && !rail && (
          <nav aria-label="Быстрые фильтры">
            <button
              className="section-title"
              aria-expanded={unfolded}
              onClick={(event) => {
                const group = event.currentTarget.parentElement
                setExpanded(!unfolded)
                if (!unfolded) requestAnimationFrame(() => group?.scrollIntoView({ block: 'nearest' }))
              }}
            >
              Быстрые фильтры
              <Icon name="down" size={14} />
            </button>
            {unfolded &&
              shortcuts.map(({ id, text, icon }) => {
                const count = board.columns.reduce(
                  (sum, c) => sum + c.cards.filter((card) => matches(card, c, id, data.me.id)).length,
                  0
                )
                return (
                  <button
                    key={id}
                    aria-label={text}
                    className="nav-row shortcut"
                    data-filter={id}
                    aria-pressed={filter === id}
                    onClick={() => setFilter(filter === id ? 'all' : id)}
                  >
                    <span className="filter-mark" aria-hidden="true">
                      <Icon name={icon} />
                    </span>
                    <span>{text}</span>
                    <small className={id === 'late' && count ? 'overdue' : ''}>{count}</small>
                  </button>
                )
              })}
          </nav>
        )}
      </div>
      <div className="account-row">
        {rail && themeButton}
        <button
          className="profile"
          title={rail ? undefined : data.me.name}
          aria-label={'Аккаунт · ' + data.me.name}
          onClick={() => open({ kind: 'profile' })}
        >
          <Avatar person={data.me} size={rail ? 30 : 36} />
          <span className="identity">
            <b>{data.me.name}</b>
            <small>{demo ? 'Демо-режим' : 'Мой аккаунт'}</small>
          </span>
        </button>
        {!rail && themeButton}
      </div>
      {rail && hint && <RailHint anchor={hint} />}
    </aside>
  )
}
