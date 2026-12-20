import { useEffect, useState } from 'react'
import { request, type Session } from './api.ts'
import { Sheet, Notice, useSubmit } from './Sheet.tsx'
import { Avatar, Brand, Icon, demoProfile } from './visual.tsx'
import type { Person } from '../shared/model.ts'

interface LoginProps {
  session: Session
  connect: (id?: string) => Promise<void>
  loading: boolean
  error: string
}

function Providers({ newTab = false }: { newTab?: boolean }) {
  const target = newTab ? '_blank' : undefined
  return (
    <>
      <a tabIndex={0} className="primary" target={target} rel="noopener" href="/login/github">
        Войти через GitHub
      </a>
      <a tabIndex={0} className="glass" target={target} rel="noopener" href="/login/yandex">
        Войти через Яндекс ID
      </a>
    </>
  )
}

const errors: Record<string, string> = {
  state: 'Не удалось подтвердить запрос на вход. Попробуйте ещё раз.',
  denied: 'Вы отменили вход.',
  unavailable: 'Сервер авторизации временно недоступен.',
  invalid: 'Не удалось войти. Начните вход заново.',
  demo: 'В деморежиме доступны только учебные аккаунты.',
}

function DemoUsers({
  session,
  current,
  select,
  busy,
}: {
  session: Session
  current?: string
  select: (id: string) => void
  busy: boolean
}) {
  return (
    <div className="group demo-users">
      {session.users.map((person) => {
        const status = demoProfile(person)?.status
        const selected = current === person.id
        return (
          <button
            type="button"
            className={'person-button ' + (selected ? 'current' : '')}
            disabled={busy}
            aria-label={person.name}
            aria-current={selected || undefined}
            aria-description={status}
            key={person.id}
            onClick={() => select(person.id)}
          >
            <Avatar person={person} size={40} />
            <span className="identity">
              <b>{person.name}</b>
              {status && <small>{status}</small>}
            </span>
            <Icon name={selected ? 'check' : 'right'} size={20} />
          </button>
        )
      })}
    </div>
  )
}

export function Login({ session, connect, loading, error }: LoginProps) {
  const code = new URLSearchParams(location.search).get('loginError')
  useEffect(() => {
    if (location.pathname === '/oauth2/device/confirm')
      sessionStorage.setItem('deviceReturn', location.pathname + location.search)
  }, [])
  return (
    <main className="screen">
      <section className={session.mode === 'demo' ? 'demo-login' : undefined}>
        <Brand size={session.mode === 'demo' ? 30 : 54} />
        {session.mode === 'demo' ? (
          <>
            <h1>Войти в демо</h1>
            <p className="subtle">Выберите, от чьего имени войти.</p>
            <DemoUsers session={session} select={(id) => void connect(id)} busy={loading} />
          </>
        ) : (
          <Providers />
        )}
        <Notice error={error || (code && Object.hasOwn(errors, code) ? errors[code] : '')} />
      </section>
    </main>
  )
}

export function Reauth({
  session,
  connect,
  loading,
  error,
  person,
  signOut,
  recheck,
}: LoginProps & { person: Person; signOut: () => void; recheck: () => Promise<void> }) {
  return (
    <Sheet title="Сессия истекла" close={() => {}} locked className="compact-sheet">
      {session.mode === 'demo' ? (
        <button className="primary" disabled={loading} onClick={() => connect(person.id)}>
          Продолжить как {person.name}
        </button>
      ) : (
        <>
          <p className="form-tip">
            Войдите как {person.name} в новой вкладке и вернитесь сюда. Черновик останется в этой вкладке.
          </p>
          <Providers newTab />
          <button className="text-button" onClick={recheck}>
            Проверить вход
          </button>
        </>
      )}
      <Notice error={error} />
      <button className="text-button" onClick={signOut}>
        Выйти
      </button>
    </Sheet>
  )
}

interface ProfileProps {
  me: Person
  close: () => void
  session: Session
  device: () => void
  signOut: () => Promise<void>
  changeUser: (id: string) => Promise<void>
}

export function Profile({ me, close, session, device, signOut, changeUser }: ProfileProps) {
  const { busy, submit, error } = useSubmit()
  return (
    <Sheet title="Аккаунт" close={close} busy={busy} className="profile-sheet">
      <div className="profile-intro">
        <Avatar person={me} size={100} />
        <b>{me.name}</b>
        {session.mode === 'demo' && <span className="subtle">Демо-режим</span>}
      </div>
      {session.mode === 'demo' && (
        <div>
          <h3 className="field-label">Сменить аккаунт</h3>
          <DemoUsers
            session={session}
            current={me.id}
            busy={busy}
            select={(id) =>
              submit(async () => {
                if (id !== me.id) await changeUser(id)
                close()
              })
            }
          />
        </div>
      )}
      <div className="group">
        <button type="button" className="row" onClick={device}>
          <Icon name="devices" />
          Подключить устройство
          <Icon name="right" size={16} />
        </button>
        <button type="button" className="row danger" disabled={busy} onClick={() => submit(signOut)}>
          <Icon name="logout" />
          Выйти
        </button>
      </div>
      <Notice error={error} />
    </Sheet>
  )
}

type Result =
  | { status: 'pending'; client_name: string; resource: string; scope: string }
  | { status: 'approved' | 'denied' | 'already_approved' | 'already_denied' }
const stateText = {
  approved: 'Вход одобрен. Вернитесь на устройство.',
  denied: 'Вход отклонён.',
  already_approved: 'Вход уже одобрен. Вернитесь на устройство.',
  already_denied: 'Вход уже отклонён. Запросите новый код на устройстве.',
}

export function Device({ close, demo, userId }: { close: () => void; demo: boolean; userId: string }) {
  const supplied =
    location.pathname === '/oauth2/device/confirm'
      ? new URLSearchParams(location.search).get('user_code')
      : null
  const [code, setCode] = useState(supplied || '')
  const [result, setResult] = useState<Result>()
  const [checkedCode, setCheckedCode] = useState('')
  const { busy, submit, error, setError } = useSubmit()
  function check() {
    return submit(async () => {
      const normalized = code.trim().toUpperCase()
      const response = await request<Result>(
        '/api/device?user_code=' + encodeURIComponent(normalized),
        undefined,
        userId
      )
      setCheckedCode(normalized)
      setResult(response)
    })
  }
  useEffect(() => {
    if (supplied) void check()
  }, [])
  const decide = (action: 'approve' | 'deny') =>
    submit(async () => {
      setResult(await request<Result>('/api/device', { user_code: checkedCode, action }, userId))
    })
  return (
    <Sheet title="Подключение устройства" close={close} busy={busy}>
      {demo && <p className="form-tip">Демонстрационный код — W7KD-Q3RT</p>}
      {!result && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            void check()
          }}
        >
          <input
            className="field"
            placeholder="XXXX-XXXX"
            name="user_code"
            maxLength={9}
            aria-label="Код устройства"
            disabled={busy}
            data-first
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase())
              setError('')
            }}
          />
          <button className="primary" disabled={busy || !code.trim()}>
            {busy ? 'Проверяем…' : 'Проверить код'}
          </button>
        </form>
      )}
      {result?.status === 'pending' && (
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          <input type="hidden" name="user_code" value={checkedCode} />
          <div className="profile-intro">
            <b>{result.client_name}</b>
            <span>{checkedCode}</span>
          </div>
          <p className="form-tip">
            Разрешить доступ к {result.resource} с правами {result.scope}? Подтверждайте только свой запрос.
          </p>
          <button type="button" className="primary" disabled={busy} onClick={() => decide('approve')}>
            Одобрить
          </button>
          <button type="button" className="text-button danger" disabled={busy} onClick={() => decide('deny')}>
            Отклонить
          </button>
        </form>
      )}
      {result && result.status !== 'pending' && (
        <>
          <p role="status">{stateText[result.status]}</p>
          <button className="primary" onClick={close}>
            Готово
          </button>
        </>
      )}
      <Notice error={error} />
    </Sheet>
  )
}
