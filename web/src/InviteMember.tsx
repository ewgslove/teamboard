import { useId, useState } from 'react'
import { CopyButton } from './CopyButton.tsx'
import { Menu } from './Menu.tsx'
import { accessOptions, linkDeadline, roles, type TeamProps } from './Members.tsx'
import { SearchField } from './SearchField.tsx'
import { Segmented } from './Segmented.tsx'
import { Sheet, Notice, useSubmit } from './Sheet.tsx'
import { normalizeSearch } from './search.ts'
import { Icon, Avatar, ProjectAvatar } from './visual.tsx'
import { ApiError, type Invite, type Person } from '../shared/model.ts'

interface Props extends TeamProps {
  back: () => void
  fromMembers: boolean
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

export function InviteMember({ data, project, save, notify, back, close, fromMembers }: Props) {
  const { busy, submit, error, setError } = useSubmit()
  const [direct, setDirect] = useState(!data.inviteLinks)
  const formId = useId()
  const [role, setRole] = useState<Invite['role']>('viewer')
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<Person>()
  const [unknown, setUnknown] = useState('')
  const [token, setToken] = useState(newToken)
  const [issued, setIssued] = useState('')
  const owner = project.members.some((p) => p.id === data.me.id && p.role === 'owner')
  const pending = data.invites.filter((i) => i.projectId === project.id)
  const target = chosen?.id || query.trim()
  const excluded = new Set([...project.members.map((p) => p.id), ...pending.map((i) => i.person.id)])
  const inProject = project.members.some((p) => p.id === target)
  const sent = pending.some((i) => i.person.id === target)
  const words = normalizeSearch(query).trim().split(/\s+/)
  const candidates = data.people.filter((person) => !excluded.has(person.id))
  const known = candidates.filter((person) => {
    const text = normalizeSearch(person.name + ' ' + person.id)
    return words.every((word) => text.includes(word))
  })
  const names = new Map<string, number>()
  for (const person of known) names.set(person.name, (names.get(person.name) || 0) + 1)
  const exactId = /^[a-zA-Z0-9_-]{1,128}$/.test(target)
  const canSend =
    !unknown && exactId && !inProject && !sent && (!known.length || known.some((p) => p.id === target))
  const warning = direct && unknown ? unknown : error
  const link = data.inviteLinks?.find((item) => item.id === issued)
  const url = location.origin + '/#invite=' + token

  function select(index: number) {
    if (busy || index === Number(direct)) return
    setError('')
    setDirect(index === 1)
  }

  async function send() {
    if (direct) {
      if (!canSend) return
      try {
        await save({ type: 'invite', projectId: project.id, userId: target, role })
      } catch (reason) {
        if (!(reason instanceof ApiError) || reason.status !== 404) throw reason
        setUnknown(reason.message)
        return
      }
      back()
      notify('Приглашение отправлено')
    } else {
      const id = await save({ type: 'createInviteLink', projectId: project.id, role, token })
      setIssued(id)
    }
  }

  if (!owner) {
    return (
      <Sheet title="Пригласить" close={back}>
        <p className="form-tip">Приглашать может только владелец проекта.</p>
      </Sheet>
    )
  }
  return (
    <Sheet
      title="Пригласить"
      className="people-sheet invite-sheet"
      back={fromMembers ? back : undefined}
      busy={busy}
      close={close}
      footer={
        (direct || !issued) && (
          <button type="submit" form={formId} className="primary" disabled={busy || (direct && !canSend)}>
            {direct ? 'Отправить приглашение' : 'Создать ссылку'}
          </button>
        )
      }
      toolbar={
        data.inviteLinks && (
          <Segmented
            label="Способ приглашения"
            items={[
              { id: 'link', name: 'По ссылке', icon: 'link' },
              { id: 'direct', name: 'Лично', icon: 'user' },
            ]}
            active={Number(direct)}
            choose={select}
          />
        )
      }
    >
      {!direct && issued ? (
        <div className="form created-link">
          {link ? (
            <>
              <div className="group link-details">
                <div className="person-row">
                  <ProjectAvatar id={project.id} name={project.name} />
                  <span className="identity">
                    <b>{project.name}</b>
                    <small>
                      {roles[link.role]} · до {linkDeadline(link)}
                    </small>
                  </span>
                </div>
                <input
                  aria-label="Ссылка на проект"
                  readOnly
                  value={url}
                  onFocus={(event) => event.target.select()}
                />
              </div>
              <p className="form-tip">
                Скопируйте ссылку сейчас. После закрытия окна её можно будет только отозвать.
              </p>
              <CopyButton label="Скопировать ссылку" value={url} />
              <button
                type="button"
                className="text-button danger"
                disabled={busy}
                onClick={() =>
                  submit(async () => {
                    await save({ type: 'revokeInviteLink', linkId: issued })
                    setToken(newToken())
                    setIssued('')
                  })
                }
              >
                Отозвать ссылку
              </button>
            </>
          ) : (
            <>
              <p className="form-tip">Ссылка уже использована или больше не действует.</p>
              <button
                className="primary"
                onClick={() => {
                  setToken(newToken())
                  setIssued('')
                }}
              >
                Новое приглашение
              </button>
            </>
          )}
          <Notice error={error} />
        </div>
      ) : (
        <form
          className="form"
          id={formId}
          onSubmit={(event) => {
            event.preventDefault()
            void submit(send)
          }}
        >
          <div className="group invite-settings">
            <div className="person-row">
              <ProjectAvatar id={project.id} name={project.name} />
              <span className="identity">
                <b>{project.name}</b>
              </span>
            </div>
            <Menu
              name="role"
              value={role}
              label="Роль"
              onPick={(value) => {
                if (value === 'viewer' || value === 'editor') {
                  setRole(value)
                  setError('')
                }
              }}
              options={accessOptions}
              expandedWidth={280}
              disabled={busy}
            />
          </div>
          {direct ? (
            <>
              <SearchField
                aria-label="Имя или ID участника"
                placeholder={candidates.length ? 'Имя или ID Teamboard' : 'ID Teamboard'}
                value={query}
                maxLength={128}
                disabled={busy}
                change={(text) => {
                  setQuery(text)
                  setChosen(undefined)
                  setUnknown('')
                  setError('')
                }}
              />
              {!!known.length && (
                <div className="person-list candidates">
                  {known.map((person) => (
                    <button
                      type="button"
                      className="person-row"
                      key={person.id}
                      aria-label={person.name}
                      aria-description={names.get(person.name)! > 1 ? person.id : undefined}
                      aria-pressed={chosen?.id === person.id}
                      disabled={busy}
                      onClick={() => {
                        setChosen(chosen?.id === person.id ? undefined : person)
                        setUnknown('')
                        setError('')
                      }}
                    >
                      <Avatar person={person} size={36} />
                      <span className="identity">
                        <b title={person.name}>{person.name}</b>
                        {names.get(person.name)! > 1 && <small title={person.id}>{person.id}</small>}
                      </span>
                      {person.id === chosen?.id && <Icon name="check" size={20} />}
                    </button>
                  ))}
                </div>
              )}
              {!warning && (!known.length || inProject || sent) && (
                <p className="form-tip">
                  {inProject
                    ? 'Этот человек уже в проекте.'
                    : sent
                      ? 'Приглашение уже отправлено.'
                      : !target
                        ? 'Попросите человека прислать свой ID из раздела «Аккаунт».'
                        : !exactId
                          ? 'Никого не нашли. Проверьте имя или вставьте точный ID Teamboard.'
                          : 'Приглашение получит владелец этого ID.'}
                </p>
              )}
            </>
          ) : (
            <div className="invite-lifetime">
              <Icon name="link" size={26} />
              <div>
                <b>Одноразовая ссылка</b>
                <p>Действует 7 дней для одного человека. Отозвать можно в разделе «Участники».</p>
              </div>
            </div>
          )}
          <Notice error={warning} />
        </form>
      )}
    </Sheet>
  )
}
