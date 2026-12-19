import { useLayoutEffect, useRef, type PointerEvent } from 'react'

type Drag = { id: number; start: number; origin: number; offset: number }

const mobile = () => matchMedia('(max-width: 600px)').matches
const animate = () => mobile() && !matchMedia('(prefers-reduced-motion: reduce)').matches

// Перемещаем только содержимое окна. Сам dialog держит фокус и служит
// неподвижной точкой отсчёта для всплывающих меню.
export function useSheetMotion(close: () => void, blocked: boolean, confirmClose?: () => void) {
  const panel = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const exit = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const header = panel.current!.querySelector('header')!
    // После быстрой протяжки Chromium может принять следующий тап за
    // остановку инерции. Блокируем прокрутку только пока тянут шапку.
    function preventFling(event: TouchEvent) {
      if (drag.current && event.touches.length === 1 && event.cancelable) event.preventDefault()
    }
    header.addEventListener('touchmove', preventFling, { passive: false })
    return () => {
      header.removeEventListener('touchmove', preventFling)
      exit.current?.cancel()
    }
  }, [])

  function restore() {
    const node = panel.current!
    const from = node.style.transform
    node.style.transform = ''
    if (from && from !== 'translateY(0px)' && animate()) {
      node.animate({ transform: [from, 'none'] }, { duration: 230, easing: 'cubic-bezier(.2,.8,.2,1)' })
    }
  }

  function dismiss() {
    if (exit.current) return
    drag.current = null
    if (blocked || confirmClose) {
      restore()
      if (!blocked) confirmClose?.()
      return
    }
    if (!animate()) return close()
    const node = panel.current!
    const dialog = node.closest('dialog')!
    // Пока форма уезжает, Tab и Enter уже не должны активировать её кнопки.
    const field = document.activeElement
    if (field instanceof HTMLElement && node.contains(field)) field.blur()
    node.inert = true
    dialog.dataset.closing = ''
    const motion = node.animate(
      { transform: [getComputedStyle(node).transform, 'translateY(calc(100% + 24px))'] },
      { duration: 210, easing: 'cubic-bezier(.32,0,.68,.3)', fill: 'forwards' }
    )
    exit.current = motion
    motion.onfinish = () => {
      if (node.isConnected) close()
    }
  }

  function start(event: PointerEvent<HTMLElement>) {
    if (blocked || exit.current || !event.isPrimary || event.button !== 0 || !mobile()) return
    if ((event.target as Element).closest('button')) return
    // Сохраняем фокус поля при перетаскивании мышью.
    if (event.pointerType === 'mouse') event.preventDefault()
    const node = panel.current!
    const offset = node.getBoundingClientRect().top - node.closest('dialog')!.getBoundingClientRect().top
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, start: event.clientY, origin: offset, offset }
    node.getAnimations().forEach((a) => a.cancel())
    node.style.transform = 'translateY(' + offset + 'px)'
  }

  function move(event: PointerEvent<HTMLElement>) {
    const active = drag.current
    if (!active || active.id !== event.pointerId) return
    active.offset = Math.max(0, active.origin + event.clientY - active.start)
    panel.current!.style.transform = 'translateY(' + active.offset + 'px)'
  }

  function end(event: PointerEvent<HTMLElement>) {
    const active = drag.current
    if (!active || active.id !== event.pointerId) return
    drag.current = null
    const threshold = Math.min(88, panel.current!.clientHeight * 0.22)
    if (event.type === 'pointerup' && active.offset - active.origin >= threshold) dismiss()
    else restore()
  }

  return {
    panel,
    dismiss,
    handle: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  }
}
