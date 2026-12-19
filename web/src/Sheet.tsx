import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { message } from './api.ts'
import { Tool } from './visual.tsx'

interface Props {
  title: string
  close: () => void
  footer?: ReactNode
  children: ReactNode
  className?: string
  busy?: boolean
  locked?: boolean
}

// Экранная клавиатура может уменьшить только видимую часть окна.
// Учитываем её границы, не ограничивая масштабирование страницы пользователем.
function followViewport(dialog: HTMLDialogElement) {
  const view = window.visualViewport
  if (!view) return
  const body = dialog.querySelector<HTMLElement>('.sheet-body')!
  const fit = () => {
    const hidden = innerHeight - view.height
    if (hidden < 80 || Math.abs(view.scale - 1) > 0.01) {
      delete dialog.dataset.keyboard
      return
    }
    const top = Math.max(0, Math.min(hidden, view.offsetTop))
    dialog.dataset.keyboard = view.height < 220 ? 'small' : 'open'
    dialog.style.setProperty('--visible-top', top + 'px')
    dialog.style.setProperty('--visible-height', view.height + 'px')
    dialog.style.setProperty('--hidden-bottom', hidden - top + 'px')
    const field = document.activeElement
    if (!field || !body.contains(field) || !field.matches('input,textarea')) return
    const bounds = body.getBoundingClientRect()
    const input = field.getBoundingClientRect()
    if (view.height < 220) field.scrollIntoView({ block: 'nearest' })
    else if (input.bottom > bounds.bottom - 8) body.scrollTop += input.bottom - bounds.bottom + 8
    else if (input.top < bounds.top + 8) body.scrollTop += input.top - bounds.top - 8
  }
  fit()
  view.addEventListener('resize', fit)
  view.addEventListener('scroll', fit)
  dialog.addEventListener('focusin', fit)
  return () => {
    view.removeEventListener('resize', fit)
    view.removeEventListener('scroll', fit)
    dialog.removeEventListener('focusin', fit)
  }
}

// Нативный dialog удерживает фокус и возвращает его кнопке, открывшей окно.
// Меню размещаем внутри dialog, за пределами прокручиваемого блока.
export function Sheet({ title, close, children, footer, className = '', busy, locked }: Props) {
  const box = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = box.current!
    if (document.activeElement?.matches('button:focus-visible')) dialog.dataset.tabbing = ''
    dialog.showModal()
    const first = dialog.querySelector<HTMLElement>('[data-first]')
    first?.focus({ preventScroll: true })
    const stop = followViewport(dialog)
    return () => {
      stop?.()
      dialog.close()
    }
  }, [])
  const dismiss = () => {
    if (!locked && !busy) close()
  }
  return (
    <dialog
      className={'sheet ' + className}
      ref={box}
      aria-label={title}
      onKeyDownCapture={(e) => {
        if (e.key === 'Tab') e.currentTarget.dataset.tabbing = ''
      }}
      onPointerDownCapture={(e) => {
        delete e.currentTarget.dataset.tabbing
      }}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        if (e.target === box.current) dismiss()
      }}
    >
      <div className="sheet-inner">
        <header className="sheet-head">
          <span aria-hidden="true" />
          <h2>{title}</h2>
          {!locked && (
            <Tool
              className="tool sheet-close"
              label="Закрыть"
              icon="close"
              size={32}
              onClick={dismiss}
              disabled={busy}
            />
          )}
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </dialog>
  )
}

export function useSubmit() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, submit }
}

export function Notice({ error }: { error: string }) {
  const notice = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (error) notice.current?.scrollIntoView({ block: 'nearest' })
  }, [error])
  return error ? (
    <p ref={notice} className="warning" role="alert">
      {error}
    </p>
  ) : null
}
