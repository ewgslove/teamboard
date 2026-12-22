import { useEffect, useRef, useState } from 'react'
import { BoardScreen } from './Board.tsx'
import { Device, Login, Profile, Reauth } from './Account.tsx'
import { inviteToken, JoinProject } from './JoinProject.tsx'
import { TaskEditor } from './TaskEditor.tsx'
import { ProjectPanels } from './ProjectPanels.tsx'
import { Brand } from './visual.tsx'
import { useTeamboard } from './useTeamboard.ts'
import type { CardFocus, View } from './views.ts'

function initialView(): View | undefined {
  if (inviteToken() !== undefined) return
  const pending = sessionStorage.getItem('deviceReturn')
  if (new URLSearchParams(location.search).has('loginError')) return
  if (pending && pending.split('?')[0] === '/oauth2/device/confirm' && location.pathname === '/') {
    history.replaceState(null, '', pending)
  }
  sessionStorage.removeItem('deviceReturn')
  if (location.pathname === '/oauth2/device/confirm') return { kind: 'device' }
}

export function App() {
  const [invitation, setInvitation] = useState(inviteToken)
  const { data, session, expired, problem, connect, save, read, logout, loading } = useTeamboard()
  useEffect(() => {
    const changed = () => setInvitation(inviteToken())
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  function dismissInvitation() {
    setInvitation(undefined)
    history.replaceState(null, '', '/')
  }
  const [view, open] = useState<View | undefined>(initialView)
  const [selection, setSelection] = useState({ p: '', b: '' })
  const [toast, setToast] = useState('')
  const [focus, focusCard] = useState<CardFocus>()
  const [dark, setDark] = useState(() => {
    const theme = localStorage.getItem('teamboard.theme')
    return theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  })
  const timer = useRef<number>(0)
  const lastUser = useRef('')
  const opener = useRef<HTMLElement | null>(null)
  function show(view: View) {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    open(view)
  }
  const key = 'teamboard.last.' + data?.me.id
  const remembered = localStorage.getItem(key)?.split('/') || []
  const project = data?.projects.find((p) => p.id === (selection.p || remembered[0])) || data?.projects[0]
  const board = project?.boards.find((b) => b.id === (selection.b || remembered[1])) || project?.boards[0]

  useEffect(() => {
    const preference = matchMedia('(prefers-color-scheme: dark)')
    const sync = () => {
      if (!localStorage.getItem('teamboard.theme')) setDark(preference.matches)
    }
    preference.addEventListener('change', sync)
    return () => preference.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    const theme = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    document.querySelector('link[rel=icon]')?.setAttribute('href', '/icons/teamboard.svg#' + theme)
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#141414' : '#f2f2f6')
  }, [dark])
  useEffect(() => {
    document.title = board ? board.name + ' · Tandem' : 'Tandem'
  }, [board?.name])
  useEffect(() => {
    if (!data) return
    if (lastUser.current && lastUser.current !== data.me.id) {
      open(undefined)
      setSelection({ p: '', b: '' })
    }
    lastUser.current = data.me.id
  }, [data?.me.id])

  function choose(p: string, b = '') {
    setSelection({ p, b })
    localStorage.setItem(key, p + '/' + b)
  }
  function notify(text: string) {
    setToast(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3600)
  }
  // Ждём, пока React уберёт dialog. К этому моменту кнопка в мобильной
  // панели может быть скрыта — тогда возвращаемся к кнопке открытия меню.
  useEffect(() => {
    if (view || !opener.current) return
    const previous = opener.current
    opener.current = null
    const frame = requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return
      if (previous?.isConnected && previous.getClientRects().length) previous.focus({ preventScroll: true })
      else {
        const button =
          document.querySelector<HTMLElement>('.expand') ||
          document.querySelector<HTMLElement>('.panel-toggle')
        button?.focus({ preventScroll: true })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [view])

  function close() {
    open(undefined)
    if (location.pathname !== '/' || location.search) history.replaceState(null, '', '/')
    sessionStorage.removeItem('deviceReturn')
  }
  async function signOut() {
    await logout()
    setInvitation(undefined)
    close()
    setToast('')
    setSelection({ p: '', b: '' })
    history.replaceState(null, '', '/')
  }

  if (!session)
    return (
      <main className="screen">
        <section>
          <Brand size={54} />
          {problem ? (
            <>
              <p role="alert">{problem}</p>
              <button className="primary" onClick={() => connect()}>
                Повторить
              </button>
            </>
          ) : (
            <p role="status">Открываем доску…</p>
          )}
        </section>
      </main>
    )
  const login = { session, loading, error: problem, connect }
  if (invitation === '')
    return (
      <main className="screen">
        <section>
          <Brand size={40} />
          <h1>Неполная ссылка</h1>
          <p className="subtle">Скопируйте ссылку целиком или попросите новую у владельца проекта.</p>
          <button className="primary" onClick={dismissInvitation}>
            Закрыть приглашение
          </button>
        </section>
      </main>
    )
  if (!data) return <Login key={invitation} {...login} invited={!!invitation} dismiss={dismissInvitation} />
  const demo = session.mode === 'demo'
  return (
    <>
      <BoardScreen
        key={data.me.id}
        data={data}
        project={project}
        board={board}
        open={show}
        choose={choose}
        save={save}
        focus={view ? undefined : focus}
        focusCard={focusCard}
        notify={notify}
        dark={dark}
        toggleTheme={() => {
          localStorage.setItem('teamboard.theme', dark ? 'light' : 'dark')
          setDark(!dark)
        }}
      />
      {view?.kind === 'profile' ? (
        <Profile
          session={session}
          me={data.me}
          close={close}
          signOut={signOut}
          changeUser={connect}
          device={() => (demo ? open({ kind: 'device' }) : location.assign('/login/device'))}
        />
      ) : view?.kind === 'device' ? (
        <Device close={close} demo={demo} userId={data.me.id} />
      ) : view?.kind === 'task' ? (
        <TaskEditor
          view={view}
          data={data}
          save={save}
          close={close}
          saved={(id) => {
            close()
            notify(view.card ? 'Задача сохранена' : 'Задача создана')
            focusCard({ id, saved: true })
          }}
        />
      ) : view ? (
        <ProjectPanels
          key={view.kind}
          view={view}
          open={open}
          close={close}
          data={data}
          save={save}
          selected={project}
          choose={choose}
          notify={notify}
        />
      ) : null}
      {invitation && !view && !expired && (
        <JoinProject
          key={data.me.id + invitation}
          token={invitation}
          data={data}
          session={session}
          connect={connect}
          save={save}
          close={dismissInvitation}
          joined={(id) => {
            choose(id)
            dismissInvitation()
            notify('Проект открыт')
          }}
        />
      )}
      {expired && (
        <Reauth
          {...login}
          person={data.me}
          recheck={read}
          signOut={() => signOut().catch(() => notify('Не удалось выйти'))}
        />
      )}
      {!view && !invitation && !expired && (problem || toast) && (
        <div className="toast" role="status">
          {problem ? (
            <>
              {problem}{' '}
              <button type="button" onClick={read}>
                Повторить
              </button>
            </>
          ) : (
            toast
          )}
        </div>
      )}
    </>
  )
}
