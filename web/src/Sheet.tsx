import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { message } from './api.ts'
import { markScrollEdges } from './useBoardLayout.ts'
import { useSheetMotion } from './useSheetMotion.ts'
import { Tool } from './visual.tsx'

interface Props {
  title: string
  close: () => void
  toolbar?: ReactNode
  back?: () => void
  footer?: ReactNode
  children: ReactNode
  className?: string
  busy?: boolean
  locked?: boolean
  confirmClose?: () => void
}

// Экранная клавиатура может уменьшить только видимую часть окна.
// Учитываем её границы, не ограничивая масштабирование страницы пользователем.
export function followViewport(dialog: HTMLDialogElement, body: HTMLElement) {
  const view = window.visualViewport
  if (!view) return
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
export function Sheet({
  title,
  close,
  children,
  toolbar,
  back,
  footer,
  className = '',
  busy,
  locked,
  confirmClose,
}: Props) {
  const box = useRef<HTMLDialogElement>(null)
  const pressedBackdrop = useRef(false)
  useLayoutEffect(() => {
    const dialog = box.current!
    dialog.showModal()
    const first = dialog.querySelector<HTMLElement>('[data-first]')
    first?.focus({ preventScroll: true })
    const body = dialog.querySelector<HTMLElement>('.sheet-body')!
    const stop = followViewport(dialog, body)
    const updateEdges = () => markScrollEdges(body)
    const observer = new ResizeObserver(updateEdges)
    observer.observe(body)
    for (const child of body.children) observer.observe(child)
    body.addEventListener('scroll', updateEdges, { passive: true })
    return () => {
      observer.disconnect()
      body.removeEventListener('scroll', updateEdges)
      stop?.()
      dialog.close()
    }
  }, [])
  const { panel, dismiss, handle } = useSheetMotion(close, !!(locked || busy), confirmClose)
  return (
    <dialog
      className={'sheet ' + className}
      ref={box}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (back && !busy && !locked) back()
        else dismiss()
      }}
      onPointerDownCapture={(e) => {
        pressedBackdrop.current = e.target === box.current
      }}
      onPointerUpCapture={(e) => {
        if (e.target !== box.current) pressedBackdrop.current = false
      }}
      onClick={(e) => {
        // При уходе с нажатой кнопки браузер отправляет click общему предку — диалогу.
        if (e.target === box.current && (pressedBackdrop.current || !e.detail)) dismiss()
        pressedBackdrop.current = false
      }}
    >
      <div className="sheet-inner" ref={panel}>
        <header className="sheet-head" {...handle}>
          {back ? (
            <Tool
              className="tool sheet-back"
              label="Назад"
              icon="left"
              size={22}
              onClick={back}
              disabled={busy}
            />
          ) : (
            <span aria-hidden="true" />
          )}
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
        {toolbar}
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </dialog>
  )
}

export function useSubmit(initialError = '') {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError)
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
