import { useEffect, useRef, useState } from 'react'
import { api, request, type Session } from './api.ts'
import { Sheet, Notice, useSubmit } from './Sheet.tsx'
import { CopyButton } from './CopyButton.tsx'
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
  demo: 'Вход через внешние сервисы отключён. Выберите профиль или создайте новый.',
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
        const status = demoProfile(person)?.status || 'В этом браузере'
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
            {selected && <Icon name="check" size={20} />}
          </button>
        )
      })}
    </div>
  )
}

interface NewProfileProps {
  created: () => Promise<void>
  cancel?: () => void
  form: ReturnType<typeof useSubmit>
  invited?: boolean
}

function NewProfile({ created, cancel, form, invited }: NewProfileProps) {
  const [name, setName] = useState('')
  const { busy, submit, error, setError } = form
  const attempt = useRef<{ name: string; id: string } | undefined>(undefined)
  return (
    <form
      className="form new-profile"
      onSubmit={(event) => {
        event.preventDefault()
        if (!name.trim()) return
        void submit(async () => {
          const value = name.trim()
          // Если ответ потерялся, повторяем создание с прежним идентификатором.
          if (attempt.current?.name !== value) attempt.current = { name: value, id: crypto.randomUUID() }
          await api.createProfile(value, attempt.current.id)
          await created()
        })
      }}
    >
      <input
        className="field"
        name="name"
        aria-label="Ваше имя"
        placeholder="Ваше имя"
        autoComplete="name"
        maxLength={64}
        required
        data-first
        readOnly={busy}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setError('')
        }}
      />
      <p className="form-tip">Войти в этот профиль можно только из этого браузера.</p>
      <Notice error={error} />
      <button className="primary" disabled={!name.trim() || busy}>
        Создать профиль
      </button>
      {cancel && (
        <button type="button" className="text-button" disabled={busy} onClick={cancel}>
          {invited ? 'Выбрать готовый профиль' : 'Отмена'}
        </button>
      )}
    </form>
  )
}

interface LoginView extends LoginProps {
  invited: boolean
  dismiss: () => void
}

export function Login({ session, connect, loading, error, invited, dismiss }: LoginView) {
  const [creating, setCreating] = useState(invited && session.mode === 'demo')
  const profile = useSubmit()
  useEffect(() => {
    if (!invited || session.mode !== 'live') return
    const refresh = () => void connect()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [invited, session.mode, connect])
  const code = new URLSearchParams(location.search).get('loginError')
  useEffect(() => {
    if (location.pathname === '/oauth2/device/confirm')
      sessionStorage.setItem('deviceReturn', location.pathname + location.search)
  }, [])
  return (
    <main className="screen">
      <section className={session.mode === 'demo' ? 'demo-login' : undefined}>
        <Brand size={session.mode === 'demo' ? 38 : 44} />
        {session.mode === 'demo' ? (
          <>
            <h1>{invited ? 'Приглашение в проект' : creating ? 'Новый профиль' : 'Выберите профиль'}</h1>
            {creating ? (
              <>
                {invited && <p className="subtle">Укажите имя, чтобы посмотреть приглашение.</p>}
                <NewProfile
                  form={profile}
                  invited={invited}
                  created={connect}
                  cancel={() => {
                    profile.setError('')
                    setCreating(false)
                  }}
                />
              </>
            ) : (
              <>
                {invited && <p className="subtle">Выберите, от чьего имени войти.</p>}
                <DemoUsers session={session} select={(id) => void connect(id)} busy={loading} />
              </>
            )}
            {!creating && (
              <button
                className="text-button add-profile"
                onClick={() => setCreating(true)}
                disabled={loading}
              >
                <Icon name="plus" size={18} /> Создать профиль
              </button>
            )}
          </>
        ) : invited ? (
          <>
            <h1>Приглашение в проект</h1>
            <p className="subtle">
              Войдите в новой вкладке и вернитесь сюда, чтобы увидеть проект и свою роль.
            </p>
            <Providers newTab />
            <button className="text-button" onClick={() => connect()} disabled={loading}>
              Проверить вход
            </button>
          </>
        ) : (
          <Providers />
        )}
        {invited && (
          <button className="text-button dismiss-invite" disabled={profile.busy || loading} onClick={dismiss}>
            Закрыть приглашение
          </button>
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
  changeUser: (id?: string) => Promise<void>
}

type SwitchProps = Pick<ProfileProps, 'session' | 'me' | 'close' | 'changeUser'> & { exit: () => void }

export function SwitchProfile({ session, me, close, exit, changeUser }: SwitchProps) {
  const form = useSubmit()
  const { busy, submit, error } = form
  const [creating, setCreating] = useState(false)
  const back = () => {
    form.setError('')
    setCreating(false)
  }
  if (creating) {
    return (
      <Sheet key="new" title="Новый профиль" close={exit} back={back} busy={busy} className="people-sheet">
        <NewProfile form={form} created={() => changeUser()} />
      </Sheet>
    )
  }
  return (
    <Sheet
      title="Сменить аккаунт"
      back={close}
      close={exit}
      busy={busy}
      className="people-sheet switch-profile"
    >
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
      <button className="row add-profile blue-action" disabled={busy} onClick={() => setCreating(true)}>
        <Icon name="plus" size={20} /> Создать профиль
      </button>
      <Notice error={error} />
    </Sheet>
  )
}

export function Profile({ me, close, session, device, signOut, changeUser }: ProfileProps) {
  const { busy, submit, error } = useSubmit()
  const [switching, setSwitching] = useState(false)
  const demo = session.mode === 'demo'
  const other = session.users.filter((p) => p.id !== me.id).slice(0, 3)
  if (switching) {
    return (
      <SwitchProfile
        exit={close}
        session={session}
        me={me}
        changeUser={changeUser}
        close={() => setSwitching(false)}
      />
    )
  }
  return (
    <Sheet title="Аккаунт" close={close} busy={busy} className="people-sheet profile-sheet">
      <div className="profile-intro">
        <Avatar person={me} size={84} />
        <b>{me.name}</b>
        {demo && <span className="subtle">{demoProfile(me)?.status || 'В этом браузере'}</span>}
        <CopyButton label="Скопировать ID" value={me.id} compact />
      </div>
      <div className="group account-actions">
        {demo && (
          <button
            type="button"
            aria-label="Сменить аккаунт"
            className="row"
            data-first
            onClick={() => setSwitching(true)}
          >
            <Icon name="members" size={22} />
            <span>Сменить аккаунт</span>
            <span className="faces" aria-hidden="true">
              {other.map((p) => (
                <Avatar key={p.id} person={p} size={24} />
              ))}
            </span>
            <Icon name="right" size={16} />
          </button>
        )}
        <button type="button" className="row" onClick={device} disabled={busy}>
          <Icon name="devices" size={22} />
          <span>Подключить устройство</span>
          <Icon name="right" size={16} />
        </button>
      </div>
      <button type="button" className="row sign-out danger" disabled={busy} onClick={() => submit(signOut)}>
        <Icon name="logout" size={22} /> Выйти
      </button>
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
      {demo && !result && <p className="form-tip">Код для проверки — W7KD-Q3RT</p>}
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
          {demo && (
            <p className="form-tip">Решение сохранится только в этой сессии. Устройство не подключится.</p>
          )}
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
          <p role="status">
            {demo && (result.status === 'approved' || result.status === 'already_approved')
              ? 'Вход одобрен только в этой сессии.'
              : stateText[result.status]}
          </p>
          <button className="primary" onClick={close}>
            Готово
          </button>
        </>
      )}
      <Notice error={error} />
    </Sheet>
  )
}
