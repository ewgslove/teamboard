import { useLayoutEffect, useRef, useState } from 'react'
import { SearchField } from './SearchField.tsx'
import { normalizeSearch } from './search.ts'
import { Avatar, Icon, Tool, ProjectAvatar } from './visual.tsx'
import { Menu } from './Menu.tsx'
import { Sheet, Notice, useSubmit } from './Sheet.tsx'
import type { Open, View } from './views.ts'
import type { Save } from './useTeamboard.ts'
import type { Project, Role, Workspace } from '../shared/model.ts'

const roles = { owner: 'Владелец', editor: 'Участник', viewer: 'Наблюдатель' }
const accessOptions = [
  { id: 'editor', text: roles.editor, hint: 'Может менять доски и задачи' },
  { id: 'viewer', text: roles.viewer, hint: 'Может только просматривать' },
]
type Props = {
  view: View
  data: Workspace
  open: Open
  close: () => void
  save: Save
  selected?: Project
  choose: (p: string, b?: string) => void
  notify: (text: string) => void
}

export function ProjectPanels({ view, data, open, close, save, selected, choose, notify }: Props) {
  const rename = view.kind === 'renameColumn' ? view : undefined
  const { busy, submit, error, setError } = useSubmit(rename?.error)
  const field = useRef<HTMLInputElement>(null)
  const [expectedName, setExpectedName] = useState(rename?.column.name ?? '')
  const [name, setName] = useState(rename?.draft ?? expectedName)
  useLayoutEffect(() => {
    if (rename && !rename.draft) field.current?.select()
  }, [rename])
  const [newUser, setNewUser] = useState('')
  const [role, setRole] = useState<'editor' | 'viewer'>('editor')
  const [search, setSearch] = useState('memberSearch' in view ? view.memberSearch || '' : '')
  const [removeId, setRemoveId] = useState('')

  const original = 'project' in view ? view.project : selected
  const project = data.projects.find((p) => p.id === original?.id)
  const owner = project?.members.some((m) => m.id === data.me.id && m.role === 'owner')
  const pending = data.invites.filter((i) => i.projectId === project?.id)
  const incoming = data.invites.filter((i) => i.person.id === data.me.id)
  const available = data.people.filter(
    (person) =>
      !project?.members.some((m) => m.id === person.id) && !pending.some((i) => i.person.id === person.id)
  )
  const back = () => {
    if (view.kind === 'invite' && project && view.memberSearch !== undefined) {
      open({ kind: 'members', project, memberSearch: view.memberSearch })
    } else close()
  }

  if (view.kind === 'projects')
    return (
      <Sheet title="Проекты" close={close} className="projects-sheet">
        {data.projects.length ? (
          <div className="group">
            {data.projects.map((p) => {
              const current = p.id === selected?.id
              const membership = p.members.find((m) => m.id === data.me.id)
              if (!membership) return null
              return (
                <button
                  key={p.id}
                  className={'person-button ' + (current ? 'current' : '')}
                  onClick={() => {
                    if (!current) choose(p.id)
                    close()
                  }}
                >
                  <ProjectAvatar id={p.id} name={p.name} />
                  <span className="identity">
                    <b>{p.name}</b>
                    <small>
                      {roles[membership.role]} · Досок {p.boards.length}
                    </small>
                  </span>
                  <Icon name={current ? 'check' : 'right'} size={20} />
                </button>
              )
            })}
          </div>
        ) : (
          <p className="form-tip">Создайте первый проект или примите приглашение команды.</p>
        )}
        {!!incoming.length && (
          <button className="row blue-action" onClick={() => open({ kind: 'invitations' })}>
            Приглашения <small>{incoming.length}</small>
          </button>
        )}
        <button className="bottom" onClick={() => open({ kind: 'createProject' })}>
          <Icon name="plus" size={19} /> Новый проект
        </button>
      </Sheet>
    )

  if (view.kind === 'invitations')
    return (
      <Sheet title="Приглашения" close={close} busy={busy} className="compact-sheet invitation-sheet">
        {incoming.length ? (
          incoming.map((i) => (
            <div key={i.id} className="form">
              <div className="profile-intro">
                <ProjectAvatar id={i.projectId} name={i.projectName} />
                <b>{i.projectName}</b>
                <span className="subtle">Ваша роль — {roles[i.role].toLowerCase()}</span>
              </div>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  submit(async () => {
                    const id = await save({ type: 'respond', inviteId: i.id, accept: true })
                    choose(id)
                    close()
                    notify('Вы присоединились к проекту')
                  })
                }
              >
                Принять приглашение
              </button>
              <button
                className="text-button danger"
                disabled={busy}
                onClick={() =>
                  submit(async () => {
                    await save({ type: 'respond', inviteId: i.id, accept: false })
                    notify('Приглашение отклонено')
                  })
                }
              >
                Отклонить
              </button>
            </div>
          ))
        ) : (
          <p className="form-tip">Новых приглашений нет.</p>
        )}
        <Notice error={error} />
      </Sheet>
    )

  if (view.kind === 'members' || view.kind === 'invite') {
    if (!project)
      return (
        <Sheet title="Участники" close={close}>
          <Notice error="У вас больше нет доступа к проекту." />
        </Sheet>
      )
    if (view.kind === 'invite')
      return (
        <Sheet title="Пригласить" close={back} busy={busy}>
          {owner && available.length ? (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                void submit(async () => {
                  await save({ type: 'invite', projectId: project.id, userId: newUser, role })
                  back()
                  notify('Приглашение отправлено')
                })
              }}
            >
              <div className="group">
                <Menu
                  name="userId"
                  value={newUser}
                  label="Участник"
                  onPick={setNewUser}
                  options={available.map((p) => ({ id: p.id, text: p.name, person: p }))}
                  expandedWidth={288}
                />
                <Menu
                  name="role"
                  value={role}
                  label="Роль"
                  onPick={(v) => setRole(v as typeof role)}
                  options={accessOptions}
                  expandedWidth={280}
                />
              </div>
              <p className="form-tip">Приглашение появится в Teamboard у выбранного человека.</p>
              <Notice error={error} />
              <button className="primary" disabled={busy || !available.some((p) => p.id === newUser)}>
                Отправить приглашение
              </button>
            </form>
          ) : (
            <p className="form-tip">
              {owner
                ? 'Все доступные пользователи уже в проекте или получили приглашение.'
                : 'Приглашать может только владелец проекта.'}
            </p>
          )}
        </Sheet>
      )
    const words = normalizeSearch(search).trim().split(/\s+/)
    const results = project.members.filter((m) =>
      words.every((word) => normalizeSearch(m.name).includes(word))
    )
    const removing = project.members.find((m) => m.id === removeId)
    return (
      <Sheet
        title="Участники"
        close={close}
        busy={busy}
        className="team-sheet"
        footer={
          <div className="member-tools">
            <SearchField aria-label="Найти участника" placeholder="Поиск" value={search} change={setSearch} />
            {owner && (
              <Tool
                icon="addUser"
                label="Пригласить участника"
                className="tool invite-member"
                size={24}
                data-first={view.memberSearch !== undefined || undefined}
                onClick={() => open({ kind: 'invite', project, memberSearch: search })}
              />
            )}
          </div>
        }
      >
        {/* Поиск не сдвигает заголовок и строки короткого списка при каждом вводе. */}
        <div className="person-list" style={{ minHeight: Math.min(project.members.length, 6) * 60 }}>
          {results.map((m) => (
            <div className="person-row" key={m.id}>
              <Avatar person={m} size={40} />
              <span className="identity">
                <b>
                  {m.name}
                  {m.id === data.me.id ? ' · Вы' : ''}
                </b>
                <small>{roles[m.role]}</small>
              </span>
              {owner && m.role !== 'owner' && (
                <Menu
                  label={'Роль — ' + m.name}
                  value={m.role}
                  disabled={busy}
                  expandedWidth={180}
                  onPick={(id) => {
                    if (id === m.role) return
                    if (id === 'remove') {
                      setRemoveId(m.id)
                      return
                    }
                    void submit(async () => {
                      await save({
                        type: 'access',
                        projectId: project.id,
                        userId: m.id,
                        role: id as Exclude<Role, 'owner'>,
                      })
                      notify('Роль изменена')
                    })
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
          {!results.length && <p className="form-tip">Никого не нашли. Проверьте имя.</p>}
        </div>
        {!!pending.length && owner && (
          <div>
            <h3 className="field-label">Ожидают ответа</h3>
            {pending.map((i) => (
              <div className="person-row" key={i.id}>
                <Avatar person={i.person} size={40} />
                <span className="identity">
                  <b>{i.person.name}</b>
                  <small>{roles[i.role]}</small>
                </span>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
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
        )}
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
            <button
              type="button"
              className="primary"
              data-first
              disabled={busy}
              onClick={() => setRemoveId('')}
            >
              Оставить
            </button>
            <button
              type="button"
              disabled={busy}
              className="text-button danger"
              onClick={() =>
                submit(async () => {
                  await save({ type: 'access', projectId: project.id, userId: removing.id, role: 'remove' })
                  setRemoveId('')
                  notify('Доступ закрыт')
                })
              }
            >
              Удалить из проекта
            </button>
            <Notice error={error} />
          </Sheet>
        )}
      </Sheet>
    )
  }

  const latest =
    view.kind === 'renameColumn'
      ? project?.boards.flatMap((b) => b.columns).find((c) => c.id === view.column.id)
      : undefined
  const lost =
    view.kind === 'renameColumn' &&
    (!latest || !project?.members.some((m) => m.id === data.me.id && m.role !== 'viewer'))
  const conflict = !lost && latest && latest.name !== expectedName
  const edited = name.trim() !== expectedName && name.trim() !== latest?.name
  const disabled = busy || lost || conflict || !name.trim() || !edited
  const caption =
    view.kind === 'createProject'
      ? 'Новый проект'
      : view.kind === 'createBoard'
        ? 'Новая доска'
        : view.kind === 'createColumn'
          ? 'Новая колонка'
          : 'Название колонки'
  return (
    <Sheet title={caption} close={close} busy={busy} className={rename ? 'rename-sheet' : ''}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (disabled) return
          void submit(async () => {
            if (view.kind === 'createProject') choose(await save({ type: 'createProject', name }))
            if (view.kind === 'createBoard')
              choose(view.project.id, await save({ type: 'createBoard', projectId: view.project.id, name }))
            if (view.kind === 'createColumn') {
              const id = await save({ type: 'createColumn', boardId: view.board.id, name })
              requestAnimationFrame(() =>
                document
                  .querySelector('[data-column="' + CSS.escape(id) + '"]')
                  ?.scrollIntoView({ inline: 'end', block: 'nearest' })
              )
            }
            if (view.kind === 'renameColumn')
              await save({ type: 'renameColumn', columnId: view.column.id, expectedName, name })
            close()
          })
        }}
      >
        <input
          ref={field}
          className="field"
          placeholder="Название"
          aria-label="Название"
          data-first
          name="name"
          required
          maxLength={80}
          readOnly={busy || lost}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {lost ? (
          <Notice error="Доступ к редактированию отозван. Введённый текст можно скопировать." />
        ) : conflict ? (
          <>
            <Notice error={'Колонку уже переименовали в «' + latest.name + '».'} />
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => {
                // Сверка с новым названием не отправляет черновик. Для записи нужно ещё одно действие.
                setExpectedName(latest.name)
                if (!edited) setName(latest.name)
                setError('')
                field.current?.focus()
              }}
            >
              {edited ? 'Продолжить со своим вариантом' : 'Взять текущее название'}
            </button>
          </>
        ) : (
          <Notice error={error} />
        )}
        <button className="primary" disabled={disabled}>
          {view.kind === 'renameColumn' ? 'Сохранить' : 'Создать'}
        </button>
      </form>
    </Sheet>
  )
}
