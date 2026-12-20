import { useState } from 'react'
import { Menu } from './Menu.tsx'
import { SearchField } from './SearchField.tsx'
import { Sheet, Notice, useSubmit } from './Sheet.tsx'
import { normalizeSearch } from './search.ts'
import { Avatar, Icon, Tool } from './visual.tsx'
import type { Save } from './useTeamboard.ts'
import type { InviteLink, Person, Project, Role, Workspace } from '../shared/model.ts'

export const roles = { owner: 'Владелец', editor: 'Участник', viewer: 'Наблюдатель' }
export const accessOptions = [
  { id: 'editor', text: roles.editor, hint: 'Может менять доски и задачи' },
  { id: 'viewer', text: roles.viewer, hint: 'Может только просматривать' },
]

export function linkDeadline(link: InviteLink) {
  return new Date(link.expiresAt).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export interface TeamProps {
  project: Project
  data: Workspace
  save: Save
  close: () => void
  notify: (text: string) => void
}

interface Props extends TeamProps {
  initialSearch?: string
  invite: (search: string) => void
}

export function Members({ project, data, save, close, notify, initialSearch, invite }: Props) {
  const { busy, submit, error } = useSubmit()
  const [search, setSearch] = useState(initialSearch ?? '')
  const [removeId, setRemoveId] = useState('')
  const owner = project.members.some((m) => m.id === data.me.id && m.role === 'owner')
  const removing = project.members.find((m) => m.id === removeId)
  const pending = data.invites.filter((i) => i.projectId === project.id && owner)
  const links = (data.inviteLinks ?? []).filter((link) => owner && link.projectId === project.id)
  const words = normalizeSearch(search).trim().split(/\s+/)
  function matches(person: Person) {
    const text = normalizeSearch(person.name + ' ' + person.id)
    return words.every((word) => text.includes(word))
  }
  const members = project.members.filter(matches)
  const waiting = pending.filter((i) => matches(i.person))
  const changeRole = (userId: string, role: Exclude<Role, 'owner'> | 'remove') =>
    submit(async () => {
      await save({ type: 'access', projectId: project.id, userId, role })
      setRemoveId('')
      notify(role === 'remove' ? 'Доступ закрыт' : 'Роль изменена')
    })

  // Резервируем высоту по исходному списку. На низком экране flex сжимает
  // область до доступного места, и пустой результат остаётся в центре.
  const rows = project.members.length + pending.length + links.length
  const height = rows * 60 + (pending.length ? 43 : 0) + (links.length ? 43 : 0)
  return (
    <Sheet
      title="Участники"
      close={close}
      busy={busy}
      className="people-sheet team-sheet"
      toolbar={
        <div className="member-tools">
          <SearchField aria-label="Найти участника" placeholder="Поиск" value={search} change={setSearch} />
          {owner && (
            <Tool
              icon="addUser"
              label="Пригласить участника"
              className="tool invite-member"
              size={24}
              data-first={initialSearch !== undefined || undefined}
              disabled={busy}
              onClick={() => invite(search)}
            />
          )}
        </div>
      }
    >
      <div className="team-results" style={{ flexBasis: height }}>
        {!!members.length && (
          <div className="person-list" role="list" aria-label="В проекте">
            {members.map((m) => (
              <div className="person-row" key={m.id} role="listitem">
                <Avatar person={m} size={40} />
                <span className="identity">
                  <b title={m.name}>{m.name}</b>
                  <small>
                    {roles[m.role]}
                    {m.id === data.me.id && ' · Вы'}
                  </small>
                </span>
                {owner && m.role !== 'owner' && (
                  <Menu
                    label={'Роль — ' + m.name}
                    value={m.role}
                    disabled={busy}
                    expandedWidth={180}
                    onPick={(id) => {
                      if (id === m.role) return
                      if (id === 'remove') setRemoveId(m.id)
                      else if (id === 'editor' || id === 'viewer') void changeRole(m.id, id)
                    }}
                    options={[
                      ...accessOptions.map((o) => ({ id: o.id, text: o.text })),
                      { id: 'remove', text: 'Удалить', icon: 'remove', divider: true, danger: true },
                    ]}
                  >
                    <Icon name="right" size={16} />
                  </Menu>
                )}
              </div>
            ))}
          </div>
        )}
        {!!waiting.length && (
          <section>
            <h3 className="field-label">Ожидают ответа</h3>
            <div className="person-list">
              {waiting.map((i) => (
                <div className="person-row" key={i.id}>
                  <Avatar person={i.person} size={40} />
                  <span className="identity">
                    <b title={i.person.name}>{i.person.name}</b>
                    <small>{roles[i.role]}</small>
                  </span>
                  <button
                    className="text-button"
                    disabled={busy}
                    aria-description={'Приглашение для ' + i.person.name}
                    onClick={() =>
                      submit(async () => {
                        await save({ type: 'cancelInvite', inviteId: i.id })
                        notify('Приглашение отменено')
                      })
                    }
                  >
                    Отменить
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
        {!!links.length && !search.trim() && (
          <section>
            <h3 className="field-label">Активные ссылки</h3>
            <div className="person-list">
              {links.map((link) => (
                <div className="person-row" key={link.id}>
                  <span className="link-symbol">
                    <Icon name="link" size={22} />
                  </span>
                  <span className="identity">
                    <b>{roles[link.role]}</b>
                    <small>До {linkDeadline(link)}</small>
                  </span>
                  <button
                    className="text-button danger"
                    disabled={busy}
                    aria-description={roles[link.role] + ', до ' + linkDeadline(link)}
                    onClick={() =>
                      submit(async () => {
                        await save({ type: 'revokeInviteLink', linkId: link.id })
                        notify('Ссылка отозвана')
                      })
                    }
                  >
                    Отозвать
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
        {!members.length && !waiting.length && (
          <div className="no-people" role="status">
            <Icon name="search" size={28} />
            <b>Никого не нашли</b>
            <span>Введите другое имя или ID.</span>
          </div>
        )}
      </div>
      <Notice error={error} />
      {owner && removing && (
        <Sheet
          title="Удалить из проекта?"
          busy={busy}
          className="compact-sheet"
          close={() => setRemoveId('')}
        >
          <p className="form-tip">
            {removing.name} потеряет доступ к доскам и больше не будет исполнителем задач этого проекта.
          </p>
          <button className="primary" data-first disabled={busy} onClick={() => setRemoveId('')}>
            Оставить
          </button>
          <button
            className="text-button danger"
            disabled={busy}
            onClick={() => changeRole(removing.id, 'remove')}
          >
            Удалить из проекта
          </button>
          <Notice error={error} />
        </Sheet>
      )}
    </Sheet>
  )
}
