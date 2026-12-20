import { useEffect, useState } from 'react'
import { ApiError, type InvitePreview, type Workspace } from '../shared/model.ts'
import { api, message, type Session } from './api.ts'
import { roles } from './Members.tsx'
import { SwitchProfile } from './Account.tsx'
import { Sheet, Notice, useSubmit } from './Sheet.tsx'
import { ProjectAvatar } from './visual.tsx'
import type { Save } from './useTeamboard.ts'

// Фрагмент ссылки не отправляется вместе с запросом страницы. Проверяем его
// через API после входа и убираем из адреса при принятии или закрытии.
export function inviteToken() {
  if (!location.hash.startsWith('#invite=')) return
  const token = location.hash.slice('#invite='.length)
  return /^[\w-]{43}$/.test(token) ? token : ''
}

interface Props {
  token: string
  session: Session
  data: Workspace
  save: Save
  connect: (id?: string) => Promise<void>
  close: () => void
  joined: (projectId: string) => void
}

export function JoinProject({ token, session, data, save, connect, close, joined }: Props) {
  const [preview, setPreview] = useState<InvitePreview>()
  const [issue, setIssue] = useState('')
  const [retry, setRetry] = useState(0)
  const [invalid, setInvalid] = useState(false)
  const [switching, setSwitching] = useState(false)
  const { busy, submit, error } = useSubmit()

  function showIssue(reason: unknown) {
    setIssue(message(reason))
    setInvalid(reason instanceof ApiError && [400, 404, 410].includes(reason.status))
    setPreview(undefined)
  }
  useEffect(() => {
    let current = true
    api.previewInvite(token, data.me.id).then(
      (value) => {
        if (current) setPreview(value)
      },
      (reason) => {
        if (current) showIssue(reason)
      }
    )
    return () => {
      current = false
    }
  }, [token, data.me.id, retry])

  const existing = data.projects.find((p) => p.id === preview?.projectId)
  if (switching)
    return (
      <SwitchProfile
        exit={close}
        me={data.me}
        session={session}
        changeUser={connect}
        close={() => setSwitching(false)}
      />
    )

  return (
    <Sheet title="Приглашение" className="people-sheet join-sheet" close={close} busy={busy}>
      {preview ? (
        <>
          <div className="profile-intro">
            <ProjectAvatar id={preview.projectId} name={preview.projectName} />
            <b>{preview.projectName}</b>
            <span className="subtle">
              {existing ? 'Вы уже в проекте' : 'Ваша роль — ' + roles[preview.role].toLowerCase()}
            </span>
          </div>
          <p className="form-tip">Вы вошли как {data.me.name}.</p>
          <Notice error={error} />
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              if (existing) return joined(existing.id)
              void submit(async () => {
                try {
                  const id = await save({ type: 'joinByLink', token, expectedRole: preview.role })
                  joined(id)
                } catch (reason) {
                  // Владелец мог отозвать ссылку или поменять права, пока открыт предпросмотр.
                  if (reason instanceof ApiError && [400, 404, 409, 410].includes(reason.status)) {
                    showIssue(reason)
                  } else throw reason
                }
              })
            }}
          >
            {existing ? 'Открыть проект' : 'Принять приглашение'}
          </button>
          {session.mode === 'demo' && (
            <button className="text-button" disabled={busy} onClick={() => setSwitching(true)}>
              Сменить аккаунт
            </button>
          )}
        </>
      ) : issue ? (
        <>
          <Notice error={issue} />
          {invalid ? (
            <button className="primary" onClick={close}>
              Понятно
            </button>
          ) : (
            <button
              className="primary"
              onClick={() => {
                setIssue('')
                setRetry(retry + 1)
              }}
            >
              Повторить
            </button>
          )}
        </>
      ) : (
        <p className="form-tip" role="status">
          Проверяем приглашение…
        </p>
      )}
    </Sheet>
  )
}
