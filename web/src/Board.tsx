import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Board, Card, Column, Project, Workspace } from '../shared/model.ts'
import { DragBoard, DropLane, CardList, Tile } from './DragBoard.tsx'
import { Menu } from './Menu.tsx'
import { message } from './api.ts'
import { dragColumn, type MoveColumn } from './columnDrag.ts'
import { useGesture } from './gestures.ts'
import { CardFace, taskHint } from './CardFace.tsx'
import { ColumnJump, ColumnMenu, ColumnTabs, LayoutSwitch } from './BoardControls.tsx'
import { Sidebar } from './Sidebar.tsx'
import { useBoardScenes, useColumnScroll, useMedia } from './useBoardLayout.ts'
import {
  contains,
  finished,
  matches,
  normalizeSearch,
  scenes,
  shortcuts,
  statusIcon,
  taskCount,
} from './boardModel.ts'
import type { CardFocus, FocusCard, Open } from './views.ts'
import { Faces, Icon, Tool } from './visual.tsx'

interface BoardProps {
  data: Workspace
  project?: Project
  board?: Board
  open: Open
  choose: (projectId: string, boardId?: string) => void
  dark: boolean
  toggleTheme: () => void
  demo: boolean
  save: import('./useTeamboard.ts').Save
  notify: (text: string) => void
  focus?: CardFocus
  focusCard: FocusCard
}

export function BoardScreen({
  data,
  project,
  board,
  open,
  choose,
  dark,
  toggleTheme,
  demo,
  save,
  notify,
  focus,
  focusCard,
}: BoardProps) {
  const wide = useMedia('(min-width:1240px)')
  const roomy = useMedia('(min-width:1340px)')
  const roomyWithRail = useMedia('(min-width:1170px)')
  const mobile = useMedia('(max-width:740px)')
  const [drawer, setDrawer] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('teamboard.collapsed') === 'yes')
  const rail = !drawer && !mobile && (!wide || collapsed)
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [hiddenCard, setHiddenCard] = useState('')
  const [list, setList] = useState(() => localStorage.getItem('teamboard.layout') === 'list')
  const { sceneFor, chooseScene } = useBoardScenes(data.me.id)
  const resetButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)

  const role = project?.members.find((m) => m.id === data.me.id)?.role
  const writable = !!role && role !== 'viewer'
  const hasColumns = !!board?.columns.length
  const incoming = data.invites.filter((i) => i.person.id === data.me.id)
  const { lanes, active, jump, select, capacity, order } = useColumnScroll(board, list)
  const startColumn = useGesture(order + list + writable + mobile)
  const move: MoveColumn | undefined =
    writable && board && board.columns.length > 1
      ? async (from, to) => {
          const source = board.columns[from]
          if (!source || from === to || !board.columns[to]) return
          const others = board.columns.filter((column) => column.id !== source.id)
          try {
            await save({ type: 'moveColumn', columnId: source.id, beforeId: others[to]?.id })
            select(source.id)
          } catch (error) {
            notify(message(error))
          }
        }
      : undefined
  const activeColumn = board?.columns[active] || board?.columns[0]
  const currentScene = board && project ? sceneFor(board, project.boards.indexOf(board)) : scenes[0]
  const filters = [
    { id: 'all', text: 'Все задачи' },
    ...shortcuts.map(({ id, text }) => ({ id, text })),
    ...(project?.members.map((m, i) => ({
      id: 'person/' + m.id,
      text: m.name,
      person: m,
      divider: i === 0,
    })) || []),
  ]
  const needle = normalizeSearch(query.trim())
  const filtering = filter !== 'all' || !!needle
  const results =
    board?.columns.map((column) =>
      column.cards.filter(
        (card) => matches(card, column, filter, data.me.id) && contains(card, needle, project?.members || [])
      )
    ) || []
  const found = results.reduce((sum, cards) => sum + cards.length, 0)

  const noMatches = hasColumns && filtering && found === 0

  function toggleMenu() {
    if (wide) {
      localStorage.setItem('teamboard.collapsed', collapsed ? 'no' : 'yes')
      setCollapsed(!collapsed)
    } else {
      setDrawer(!drawer)
      requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>(drawer && mobile ? '.expand' : '.panel-toggle')
          ?.focus({ preventScroll: true })
      })
    }
  }
  useEffect(() => {
    if (!drawer) return
    if (wide) {
      setDrawer(false)
      return
    }
    function close(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented) toggleMenu()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [drawer, wide, mobile])
  function panel(view: Parameters<Open>[0]) {
    if (drawer) setDrawer(false)
    open(view)
  }

  function showTask(column: Column, card?: Card) {
    if (board && project) open({ kind: 'task', board, column, project, card })
  }
  function search() {
    if (drawer) setDrawer(false)
    setSearching(true)
    requestAnimationFrame(() => searchInput.current?.focus())
  }
  function reset() {
    setFilter('all')
    setQuery('')
    setSearching(false)
  }
  function restoreSearchFocus() {
    requestAnimationFrame(() => {
      const selector = mobile ? '.search-tool' : '.side-search'
      const trigger = document.querySelector<HTMLElement>(searching ? selector : '.filters')
      trigger?.focus({ preventScroll: true })
      trigger?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }
  function selectBoard(id: string) {
    if (!project) return
    reset()
    if (drawer) toggleMenu()
    choose(project.id, id)
  }
  function switchView(toList: boolean) {
    if (list === toList) return
    setList(toList)
    localStorage.setItem('teamboard.layout', toList ? 'list' : 'board')
  }
  useEffect(() => {
    if (!hasColumns) return
    const handle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog[open],.popup,.drag-active')) return
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyK') {
        event.preventDefault()
        search()
        searchInput.current?.select()
      } else if (event.key === 'Escape' && !drawer && searching) {
        setSearching(false)
        setQuery('')
        restoreSearchFocus()
      }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [hasColumns, drawer, mobile, searching])
  useEffect(() => {
    reset()
  }, [project?.id, board?.id])
  useEffect(() => {
    setHiddenCard('')
    if (!list && filtering && !results[active]?.length) {
      const firstMatch = results.findIndex((cards) => cards.length)
      if (firstMatch >= 0) jump(firstMatch)
    }
  }, [filter, query, board?.id])
  useEffect(() => {
    if (filter.startsWith('person/') && !project?.members.some((m) => m.id === filter.slice(7)))
      setFilter('all')
  }, [filter, project?.members])

  // При сохранении под фильтром не теряем задачу и не снимаем фильтр без спроса.
  useLayoutEffect(() => {
    if (!focus) return
    const focusId = focus.id
    const card = document.querySelector<HTMLElement>('[data-card="' + CSS.escape(focusId) + '"]')
    if (card) {
      card.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      card.focus({ preventScroll: true })
      setHiddenCard('')
    } else if (resetButton.current && board?.columns.some((c) => c.cards.some((t) => t.id === focusId))) {
      resetButton.current.focus({ preventScroll: true })
      if (focus.saved) {
        setHiddenCard(focusId)
        notify('Задача сохранена. Её скрывает фильтр.')
      }
    }
    focusCard(undefined)
  }, [focus])

  const layout = <LayoutSwitch list={list} switchView={switchView} />
  const create = writable && activeColumn && (
    <button
      className="primary create"
      aria-label="Новая задача"
      title="Новая задача"
      onClick={() => showTask(activeColumn)}
    >
      <Icon name="plus" size={19} />
      <span>Новая задача</span>
    </button>
  )
  const filterControl = (
    <Menu
      label="Фильтры"
      value={filter}
      options={filters}
      onPick={setFilter}
      className={'glass filters ' + (filter !== 'all' ? 'active' : '')}
    >
      <Icon name="filter" />
      <span>Фильтры</span>
    </Menu>
  )
  const appearance = board && (
    <Menu
      label="Фон доски"
      options={scenes}
      className="glass tool background-tool"
      value={currentScene.id}
      onPick={(id) => chooseScene(board, id)}
    >
      <Icon name="colors" />
    </Menu>
  )
  // На узком экране статусы выбирают во вкладках. На компьютере нужен
  // дополнительный переход, только когда все колонки не помещаются.
  const overflow = (board?.columns.length || 0) > Math.max(4, capacity)
  const oneLine = (roomy || (rail && roomyWithRail)) && !overflow && (board?.name.length || 0) <= 25
  const toolbar = board && activeColumn && !mobile && (
    <div className="board-tools">
      <div className="tool-group">
        {layout}
        {!noMatches && !list && overflow && <ColumnJump {...{ board, active, jump }} />}
      </div>
      <div className="tool-group">
        {appearance}
        {filterControl}
        {writable && (
          <button
            className="glass new-column"
            aria-label="Добавить колонку"
            title="Добавить колонку"
            onClick={() => open({ kind: 'createColumn', board })}
          >
            <Icon name="plus" size={18} />
            Колонка
          </button>
        )}
      </div>
    </div>
  )

  return (
    <div
      className={'workspace ' + (rail ? 'compact ' : '') + (drawer ? 'drawer-open' : '')}
      onClickCapture={(event) => {
        // WebKit сам не даёт фокус кнопке при касании. Запоминаем точку возврата до открытия формы.
        const button = (event.target as Element).closest('button')
        if (button && !button.closest('.segmented') && button !== document.activeElement)
          button.focus({ preventScroll: true })
      }}
    >
      <Sidebar
        {...{
          data,
          project,
          board,
          dark,
          toggleTheme,
          demo,
          writable,
          filter,
          search,
          drawer,
          rail,
          toggleMenu,
          sceneFor,
        }}
        open={panel}
        chooseBoard={selectBoard}
        setFilter={(id) => {
          setFilter(id)
          if (drawer) toggleMenu()
        }}
      />
      {drawer && <button className="scrim" aria-label="Закрыть меню" tabIndex={-1} onClick={toggleMenu} />}
      <main className="board-main" data-scene={currentScene.id} inert={drawer}>
        <header className="board-head" data-inline={oneLine || undefined}>
          {mobile && (
            <Tool
              className={'tool expand' + (incoming.length ? ' has-invite' : '')}
              icon="panel"
              label="Открыть меню"
              aria-description={incoming.length ? 'Есть приглашения в проект' : undefined}
              size={24}
              onClick={toggleMenu}
            />
          )}
          <div className="board-name">
            <span className="context">
              <span>{board && project ? project.name : 'Teamboard'}</span>
              {demo && ' · Демо'}
            </span>
            <div className="board-heading">
              <h1 title={board?.name}>{board?.name || project?.name || 'Проекты'}</h1>
              {project && board && project.boards.length > 1 && (
                <Menu
                  label="Выбрать доску"
                  expandedWidth={320}
                  className="tool board-picker"
                  align="start"
                  value={board.id}
                  options={project.boards.map((b, i) => ({
                    id: b.id,
                    text: b.name,
                    preview: sceneFor(b, i).preview,
                  }))}
                  onPick={selectBoard}
                >
                  <Icon name="down" size={20} />
                </Menu>
              )}
            </div>
          </div>
          {oneLine && toolbar}
          {project && !mobile && (
            <div className="team-actions">
              <button
                className="head-members"
                title="Участники проекта"
                aria-label="Участники проекта"
                onClick={() => open({ kind: 'members', project })}
              >
                <Faces people={project.members} />
              </button>
              {role === 'owner' && (
                <Tool
                  className="tool invite-tool"
                  icon="addUser"
                  label="Пригласить в проект"
                  size={18}
                  onClick={() => open({ kind: 'invite', project })}
                />
              )}
            </div>
          )}
          {mobile && hasColumns && (
            <div className="mobile-tools">
              <Tool
                className="tool search-tool"
                label="Поиск по доске"
                icon="search"
                size={23}
                onClick={search}
              />
              {filterControl}
            </div>
          )}
          {!mobile && create}
        </header>
        {!oneLine && toolbar}
        {(searching || filter !== 'all') && (
          <div className="search-bar">
            {searching && (
              <label className="search-entry">
                <Icon name="search" size={19} />
                <input
                  ref={searchInput}
                  autoFocus
                  aria-label="Поиск задач"
                  placeholder="Поиск задач"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
            {filter !== 'all' && (
              <span className="filter-token">{filters.find((o) => o.id === filter)?.text}</span>
            )}
            <span className="match-count" role="status">
              {taskCount(found)}
            </span>
            <button
              type="button"
              ref={resetButton}
              className="reset-filters"
              onClick={() => {
                reset()
                if (hiddenCard) {
                  notify('')
                  focusCard({ id: hiddenCard })
                } else restoreSearchFocus()
              }}
            >
              {hiddenCard ? 'Показать задачу' : 'Сбросить'}
            </button>
          </div>
        )}
        {noMatches && (
          <section className="empty empty-results">
            <Icon name={needle ? 'search' : 'filter'} size={36} />
            <h2>Задачи не найдены</h2>
            <p>
              {needle
                ? 'Попробуйте другой запрос или сбросьте поиск.'
                : 'Смените фильтр или сбросьте его, чтобы увидеть все задачи.'}
            </p>
          </section>
        )}
        {board && !noMatches && !list && board.columns.length > 1 && (
          <ColumnTabs {...{ board, active, move }} jump={(index) => jump(index, true)} />
        )}
        {board && activeColumn && project ? (
          <DragBoard
            key={board.id}
            board={board}
            save={save}
            notify={notify}
            focusCard={focusCard}
            render={(card) => <CardFace card={card} members={project.members} done={false} />}
          >
            {(target, dragging) => (
              <div
                className={'lanes ' + (list ? 'as-list ' : '') + (dragging ? 'drag-active' : '')}
                data-overflow={overflow || undefined}
                ref={lanes}
                tabIndex={-1}
                hidden={noMatches}
              >
                {board.columns.map((column, i) => {
                  const cards = results[i]
                  const status = statusIcon(column)
                  // На телефоне Tab после заголовка ведёт в выбранный столбец.
                  // Программный фокус после переноса всё ещё может попасть в соседний.
                  const tabIndex = mobile && !list && i !== active ? -1 : undefined
                  return (
                    <DropLane
                      key={column.id}
                      column={column}
                      receiving={target?.columnId === column.id}
                      current={i === active}
                    >
                      {(!mobile || list || board.columns.length === 1) && (
                        <header
                          className="lane-title"
                          data-status={status}
                          data-draggable={move ? '' : undefined}
                          onContextMenu={(e) => {
                            if (
                              move &&
                              e.currentTarget.contains(e.target as Node) &&
                              !(e.target as Element).closest('.column-actions')
                            )
                              e.preventDefault()
                          }}
                          onPointerDown={(e) => {
                            // Меню отрисовано в портале. Его нажатия тоже всплывают до заголовка.
                            if (
                              !move ||
                              !e.currentTarget.contains(e.target as Node) ||
                              (e.target as Element).closest('.column-actions')
                            )
                              return
                            // WebKit иначе может начать выделять текст во время повторного переноса.
                            if (e.pointerType === 'mouse' && e.button === 0) e.preventDefault()
                            startColumn(e, undefined, (point) => dragColumn(lanes.current!, i, point, move))
                          }}
                        >
                          {list && <Icon name={status} size={20} />}
                          <h2 title={column.name}>{column.name}</h2>
                          <span className="count">{cards.length}</span>
                          {writable && (
                            <div className="column-actions">
                              <ColumnMenu {...{ board, column, open, list, move }} />
                              {(!mobile || list) && (
                                <Tool
                                  label={'Добавить задачу в «' + column.name + '»'}
                                  icon="plus"
                                  size={18}
                                  onClick={() => showTask(column)}
                                />
                              )}
                            </div>
                          )}
                        </header>
                      )}
                      <CardList>
                        {!cards.length &&
                          !noMatches &&
                          (writable && !filtering ? (
                            <button
                              className="lane-placeholder"
                              tabIndex={tabIndex}
                              onClick={() => showTask(column)}
                            >
                              <Icon name="plus" size={20} /> Добавить задачу
                            </button>
                          ) : (
                            <span className="lane-placeholder">
                              {filtering ? 'Нет совпадений' : 'Нет задач'}
                            </span>
                          ))}
                        {cards.map((card) => (
                          <Tile
                            key={card.id}
                            card={card}
                            readonly={!writable}
                            tabIndex={tabIndex}
                            before={target?.beforeId === card.id}
                            hint={taskHint(card, project.members)}
                            onOpen={() => showTask(column, card)}
                          >
                            <CardFace
                              card={card}
                              members={project.members}
                              done={finished(column)}
                              list={list}
                            />
                          </Tile>
                        ))}
                        {target?.columnId === column.id && !target.beforeId && (
                          <div className="insert-line" aria-hidden="true" />
                        )}
                      </CardList>
                      {!list && writable && cards.length > 0 && (
                        <button
                          type="button"
                          className="lane-add"
                          tabIndex={tabIndex}
                          aria-description={column.name}
                          onClick={() => showTask(column)}
                        >
                          <Icon name="plus" size={20} /> Добавить задачу
                        </button>
                      )}
                    </DropLane>
                  )
                })}
              </div>
            )}
          </DragBoard>
        ) : (
          <div className="empty empty-workspace">
            <div className="empty-mark">
              <Icon name={project ? 'boards' : 'members'} size={34} />
            </div>
            <h2>
              {!project ? 'Нет проектов' : !board ? 'В проекте пока нет досок' : 'На доске пока нет колонок'}
            </h2>
            {!project && incoming.length > 0 ? (
              <button type="button" className="glass" onClick={() => open({ kind: 'invitations' })}>
                <Icon name="addUser" />
                Открыть приглашения
              </button>
            ) : !project ? (
              <p>Создайте первый проект или дождитесь приглашения от команды.</p>
            ) : writable ? (
              <p>
                {!board
                  ? 'Здесь появятся доски с задачами команды.'
                  : 'Назовите первую колонку, например «В работе».'}
              </p>
            ) : (
              <p>У вас есть доступ только к просмотру проекта.</p>
            )}
            {(!project || writable) && (
              <button
                className="primary"
                onClick={() =>
                  open(
                    !project
                      ? { kind: 'createProject' }
                      : !board
                        ? { kind: 'createBoard', project }
                        : { kind: 'createColumn', board }
                  )
                }
              >
                {!project ? 'Создать проект' : !board ? 'Создать доску' : 'Добавить колонку'}
              </button>
            )}
          </div>
        )}
        {mobile && board && activeColumn && (
          <div className="dock">
            <div className="dock-controls">
              {layout}
              {!list && !noMatches && board.columns.length > 1 ? (
                <>
                  <ColumnJump {...{ board, active, jump }} count={results[active]?.length || 0} />
                  {writable && <ColumnMenu column={activeColumn} {...{ board, open, list, move }} />}
                </>
              ) : (
                <span className="all-count">{taskCount(found)}</span>
              )}
              {appearance}
            </div>
            {create}
          </div>
        )}
      </main>
    </div>
  )
}
