import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMedia } from './useBoardLayout.ts'

const ease = 'cubic-bezier(.22,.80,.24,1)'

// Одинаковые элементы остаются на экране при смене подписей и расстояний.
function positions(panel: HTMLElement) {
  const anchors = panel.querySelectorAll<HTMLElement>(
    '.project-id, .nav-row > img, .nav-row > .glyph, .profile .avatar'
  )
  return Array.from(anchors, (node) => ({ node, rect: node.getBoundingClientRect() }))
}

// Только на телефоне панель выезжает поверх доски. На остальных экранах
// раздвигаем колонки. До первого выбора на небольшом экране показываем значки.
export function useNavigation(mobile: boolean) {
  const narrow = useMedia('(max-width:1239px)')
  const reduce = useMedia('(prefers-reduced-motion: reduce)')
  const [drawer, setDrawer] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('teamboard.collapsed'))
  const rail = !mobile && (collapsed === null ? narrow : collapsed === 'yes')
  const width = useRef<number | null>(null)
  const before = useRef<ReturnType<typeof positions>>([])
  const returnFocus = useRef(false)
  const leaving = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const start = width.current
    width.current = null
    if (mobile || reduce || start === null) return
    const panel = document.getElementById('navigation')!
    const finish = panel.getBoundingClientRect().width
    if (Math.abs(finish - start) < 1) return
    panel.dataset.slide = rail ? 'out' : 'in'
    const options = { duration: rail ? 285 : 320, easing: ease }
    const slide = panel.animate({ width: [start + 'px', finish + 'px'] }, options)
    // Изменяем только смещение, текст и изображения не растягиваем.
    const icons = before.current.flatMap(({ node, rect }) => {
      if (!node.isConnected) return []
      const next = node.getBoundingClientRect()
      const x = rect.x - next.x + (rect.width - next.width) / 2
      const y = rect.y - next.y + (rect.height - next.height) / 2
      return node.closest('button')!.animate({ translate: [`${x}px ${y}px`, '0px 0px'] }, options)
    })
    before.current = []
    slide.onfinish = () => {
      delete panel.dataset.slide
    }
    return () => {
      slide.cancel()
      icons.forEach((icon) => icon.cancel())
      delete panel.dataset.slide
    }
  }, [mobile, rail, reduce])

  function toggleMenu() {
    const panel = document.getElementById('navigation')!
    if (!mobile) {
      // Повторное нажатие начинает обратный ход с видимого положения.
      width.current = panel.getBoundingClientRect().width
      before.current = reduce ? [] : positions(panel)
      const next = rail ? 'no' : 'yes'
      localStorage.setItem('teamboard.collapsed', next)
      setCollapsed(next)
      return
    }
    const finish = () => {
      returnFocus.current = true
      setDrawer(!drawer)
    }
    if (!drawer || reduce) return finish()
    if (leaving.current) return
    const options = { duration: 215, easing: 'cubic-bezier(.32,0,.65,.25)', fill: 'forwards' as const }
    // Берём текущую координату и при закрытии до конца анимации входа.
    const slide = panel.animate(
      { transform: [getComputedStyle(panel).transform, 'translateX(calc(-100% - 24px))'] },
      options
    )
    const scrim = document.querySelector<HTMLElement>('.scrim')
    const shade = scrim?.animate({ opacity: [getComputedStyle(scrim).opacity, '0'] }, options)
    leaving.current = slide
    slide.oncancel = () => shade?.cancel()
    slide.onfinish = () => {
      shade?.cancel()
      finish()
    }
  }

  useLayoutEffect(() => {
    if (returnFocus.current) {
      returnFocus.current = false
      document
        .querySelector<HTMLElement>(!drawer && mobile ? '.expand' : '.panel-toggle')
        ?.focus({ preventScroll: true })
    }
    if (!drawer || !mobile) {
      leaving.current?.cancel()
      leaving.current = null
      if (drawer) setDrawer(false)
    }
  }, [drawer, mobile])

  useEffect(() => {
    if (!drawer) return
    function close(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented) toggleMenu()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [drawer, mobile, reduce])

  return { drawer, rail, toggleMenu, dismiss: () => setDrawer(false) }
}
