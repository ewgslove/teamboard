import { useLayoutEffect, useRef, type PointerEvent as ReactPointer } from 'react'

export interface Point {
  x: number
  y: number
}
export interface Gesture {
  move: (point: Point) => void
  end: (commit: boolean) => void
}
type Start = (point: Point) => Gesture

// Короткое касание остаётся обычным click. Движение до удержания переключает
// вкладку, после удержания — меняет порядок. Заголовок на ПК можно тянуть сразу.
export function useGesture(identity: string) {
  const cleanup = useRef<() => void>(undefined)
  useLayoutEffect(() => () => cleanup.current?.(), [identity])

  return (e: ReactPointer<HTMLElement>, slide?: Start, lift?: Start) => {
    if (!e.isPrimary || e.button !== 0 || (!slide && !lift)) return
    cleanup.current?.()
    const target = e.currentTarget
    const id = e.pointerId
    const origin = { x: e.clientX, y: e.clientY }
    const mouse = e.pointerType === 'mouse'
    let gesture: Gesture | undefined
    const timer =
      lift && (!mouse || slide)
        ? window.setTimeout(() => {
            gesture = lift(origin)
          }, 360)
        : 0
    const events = new AbortController()
    const options = { signal: events.signal }
    target.setPointerCapture(id)

    function finish(commit = false) {
      window.clearTimeout(timer)
      events.abort()
      cleanup.current = undefined
      if (target.hasPointerCapture(id)) target.releasePointerCapture(id)
      gesture?.end(commit)
    }
    function move(event: PointerEvent) {
      if (event.pointerId !== id) return
      if (!gesture) {
        const dx = Math.abs(event.clientX - origin.x)
        const dy = Math.abs(event.clientY - origin.y)
        if (Math.max(dx, dy) < (mouse ? 4 : 7)) return
        window.clearTimeout(timer)
        if (slide && dx > dy) gesture = slide(origin)
        else if (!slide && mouse && lift) gesture = lift(origin)
        else return finish()
      }
      gesture.move({ x: event.clientX, y: event.clientY })
    }
    const cancel = () => finish()
    cleanup.current = cancel
    target.addEventListener('pointermove', move, options)
    target.addEventListener(
      'pointerup',
      (event) => {
        if ((event as PointerEvent).pointerId === id) finish(true)
      },
      options
    )
    for (const type of ['lostpointercapture', 'pointercancel']) {
      target.addEventListener(
        type,
        (event) => {
          if ((event as PointerEvent).pointerId === id) cancel()
        },
        options
      )
    }
    window.addEventListener('blur', cancel, options)
    window.addEventListener('resize', cancel, options)
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          cancel()
        }
      },
      { capture: true, signal: events.signal }
    )
  }
}

// Удерживаем у края — открываем скрытые колонки даже без новых pointermove.
export function withEdgeScroll(track: HTMLElement, vertical: boolean, gesture: Gesture): Gesture {
  let frame = 0
  function move(point: Point) {
    cancelAnimationFrame(frame)
    gesture.move(point)
    const bounds = track.getBoundingClientRect()
    const distance = vertical ? point.y - bounds.top : point.x - bounds.left
    const length = vertical ? bounds.height : bounds.width
    const edge = Math.min(42, length * 0.1)
    if (distance < -16 || distance > length + 16) return
    const speed = Math.max(0, distance - length + edge) - Math.max(0, edge - distance)
    if (!speed) return
    frame = requestAnimationFrame(() => {
      const axis = vertical ? 'scrollTop' : 'scrollLeft'
      const before = track[axis]
      track[axis] += Math.sign(speed) * Math.max(1, Math.abs(speed) * 0.22)
      if (track[axis] !== before) move(point)
    })
  }
  return {
    move,
    end: (commit) => {
      cancelAnimationFrame(frame)
      gesture.end(commit)
    },
  }
}
