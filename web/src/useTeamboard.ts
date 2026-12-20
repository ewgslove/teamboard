import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Change, type Command, type Workspace } from '../shared/model.ts'
import { api, message, type Session } from './api.ts'

export type Save = (command: Command, files?: Change['files']) => Promise<string>
type User = { mode: Session['mode']; id: string }

export function useTeamboard() {
  const [session, setSession] = useState<Session>()
  const [data, setData] = useState<Workspace>()
  const [problem, setProblem] = useState('')
  const [expired, setExpired] = useState(false)
  const [loading, setLoading] = useState(true)
  // Запоздалый ответ опроса не должен откатить более свежую запись.
  const revision = useRef(0)
  const reading = useRef(false)
  const writing = useRef(false)
  const identity = useRef<User | null>(null)
  const failed = useRef<Change | undefined>(undefined)
  const differentUser = 'Аккаунт изменился в другой вкладке. Войдите в исходный аккаунт, чтобы продолжить.'

  function setUser(next: Session, workspace?: Workspace) {
    document.documentElement.dataset.mode = next.mode
    if (identity.current?.id !== workspace?.me.id) failed.current = undefined
    identity.current = workspace ? { mode: next.mode, id: workspace.me.id } : null
    setSession(next)
    setData(workspace)
    setExpired(false)
    setProblem('')
  }

  const connect = useCallback(async (loginId?: string) => {
    const current = ++revision.current
    setLoading(true)
    let info: Session | undefined
    try {
      info = await api.session()
      if (current !== revision.current) return
      // По ссылке человек сначала выбирает личность. Нельзя входить владельцем автоматически.
      const firstDemo = info.mode === 'demo' && !info.signedIn && !localStorage.getItem('teamboard.visited')
      if (firstDemo && location.hash.startsWith('#invite=')) {
        localStorage.setItem('teamboard.visited', '1')
        setUser(info)
        return
      }
      if (loginId || firstDemo) {
        await api.login(loginId || 'member-1')
        info.signedIn = true
      }
      if (info.mode === 'demo' && info.signedIn) localStorage.setItem('teamboard.visited', '1')
      const next = info.signedIn ? await api.read() : undefined
      if (current === revision.current) setUser(info, next)
    } catch (e) {
      if (current !== revision.current) return
      if (e instanceof ApiError && e.status === 401 && info && !identity.current) {
        setUser({ ...info, signedIn: false })
      }
      setProblem(message(e))
    } finally {
      if (current === revision.current) setLoading(false)
    }
  }, [])
  useEffect(() => {
    void connect()
  }, [connect])

  const read = useCallback(async () => {
    if (!identity.current || reading.current || writing.current) return
    const current = revision.current
    reading.current = true
    try {
      const next = await api.read()
      if (current !== revision.current) return
      if (next.me.id !== identity.current?.id) {
        setProblem(differentUser)
        setExpired(true)
        return
      }
      setData((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
      setProblem('')
      setExpired(false)
    } catch (e) {
      if (current !== revision.current) return
      if (e instanceof ApiError && e.status === 401) setExpired(true)
      else setProblem(message(e))
    } finally {
      reading.current = false
    }
  }, [])

  useEffect(() => {
    if (!session?.signedIn || loading) return
    if (expired) {
      // После входа в соседней вкладке форма и выбранные файлы остаются здесь.
      window.addEventListener('focus', read)
      return () => window.removeEventListener('focus', read)
    }
    const timer = setInterval(read, 1800)
    window.addEventListener('focus', read)
    window.addEventListener('online', read)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', read)
      window.removeEventListener('online', read)
    }
  }, [session, expired, loading, read])

  const save: Save = async (command, files) => {
    if (writing.current) throw new Error('Дождитесь сохранения предыдущего изменения.')
    if (expired || !identity.current) throw new ApiError(401, 'Сессия истекла. Войдите снова.')
    writing.current = true
    const current = ++revision.current
    // Если пропал именно ответ, повторяем запрос с прежним ID.
    const previous = failed.current
    const same =
      previous && JSON.stringify([previous.command, previous.files]) === JSON.stringify([command, files])
    const change = { command, files, requestId: same ? previous.requestId : crypto.randomUUID() }
    try {
      const result = await api.change(change, identity.current.id)
      failed.current = undefined
      if (current === revision.current) {
        setData(result.workspace)
        setProblem('')
      }
      return result.id
    } catch (e) {
      failed.current = e instanceof ApiError && (e.status === 0 || e.status >= 500) ? change : undefined
      if (e instanceof ApiError && e.status === 401) {
        setProblem(e.message)
        setExpired(true)
      }
      throw e
    } finally {
      writing.current = false
    }
  }

  async function logout() {
    await api.logout()
    revision.current++
    failed.current = undefined
    if (session) setUser({ ...session, signedIn: false })
  }
  return { session, data, connect, read, loading, expired, problem, save, logout }
}
