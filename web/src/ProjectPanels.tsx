import { useState } from 'react'
import { ColumnEditor } from './ColumnEditor.tsx'
import { Members, roles } from './Members.tsx'
import { InviteMember } from './InviteMember.tsx'
import { Icon, ProjectAvatar } from './visual.tsx'
import { Sheet, Notice, useSubmit } from './Sheet.tsx'
import type { Open, View } from './views.ts'
import type { Save } from './useTeamboard.ts'
import type { Project, Workspace } from '../shared/model.ts'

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
  const { busy, submit, error } = useSubmit()
  const [name, setName] = useState('')
  const original = 'project' in view ? view.project : selected
  const project = data.projects.find((p) => p.id === original?.id)
  const incoming = data.invites.filter((i) => i.person.id === data.me.id)
  if (view.kind === 'projects')
    return (
      <Sheet
        title="Проекты"
        close={close}
        className="projects-sheet"
        footer={
          <button className="bottom" onClick={() => open({ kind: 'createProject' })}>
            <Icon name="plus" size={19} /> Новый проект
          </button>
        }
      >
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
    const props = { project, data, close, save, notify }
    if (view.kind === 'invite') {
      const back =
        view.memberSearch === undefined
          ? close
          : () => open({ kind: 'members', project, memberSearch: view.memberSearch })
      return <InviteMember {...props} back={back} fromMembers={view.memberSearch !== undefined} />
    }
    return (
      <Members
        {...props}
        initialSearch={view.memberSearch}
        invite={(memberSearch) => open({ kind: 'invite', project, memberSearch })}
      />
    )
  }

  if (view.kind === 'createColumn' || view.kind === 'editColumn') {
    return <ColumnEditor view={view} project={project} userId={data.me.id} close={close} save={save} />
  }

  const disabled = busy || !name.trim()
  return (
    <Sheet title={view.kind === 'createProject' ? 'Новый проект' : 'Новая доска'} close={close} busy={busy}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (disabled) return
          void submit(async () => {
            if (view.kind === 'createProject') choose(await save({ type: 'createProject', name }))
            if (view.kind === 'createBoard')
              choose(view.project.id, await save({ type: 'createBoard', projectId: view.project.id, name }))
            close()
          })
        }}
      >
        <input
          className="field"
          placeholder="Название"
          aria-label="Название"
          data-first
          name="name"
          required
          maxLength={80}
          readOnly={busy}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Notice error={error} />
        <button className="primary" disabled={disabled}>
          Создать
        </button>
      </form>
    </Sheet>
  )
}
