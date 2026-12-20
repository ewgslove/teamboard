import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Board } from '../shared/model.ts'
import { scenes } from './boardModel.ts'

// Оформление принадлежит участнику. В общие данные проекта его не отправляем.
export function useBoardScenes(userId: string) {
  const [picked, setPicked] = useState<Record<string, string>>({})
  const key = (board: Board) => 'teamboard.scene.' + userId + '.' + board.id
  function sceneFor(board: Board, index: number) {
    const id = picked[key(board)] ?? localStorage.getItem(key(board))
    return scenes.find((scene) => scene.id === id) || scenes[index % (scenes.length - 1)]
  }
  function chooseScene(board: Board, id: string) {
    localStorage.setItem(key(board), id)
    setPicked((previous) => ({ ...previous, [key(board)]: id }))
  }
  return { sceneFor, chooseScene }
}

export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

// Подсвечиваем край списка только там, где есть продолжение.
export function markScrollEdges(list: HTMLElement) {
  list.toggleAttribute('data-above', list.scrollTop > 1)
  list.toggleAttribute('data-below', list.scrollTop + list.clientHeight < list.scrollHeight - 1)
}

// Измеряем шаг по двум колонкам. В него уже входят зазор и дробные пиксели.
export function laneStep(track: Element) {
  const first = track.children[0]?.getBoundingClientRect()
  const next = track.children[1]?.getBoundingClientRect()
  return first && next ? Math.max(1, next.left - first.left) : track.clientWidth || 1
}

function laneOffset(track: Element, lane: Element) {
  return lane.getBoundingClientRect().left - track.firstElementChild!.getBoundingClientRect().left
}

export function useColumnScroll(board: Board | undefined, list: boolean, rail: boolean) {
  const boardId = board?.id
  const ids = board?.columns.map((column) => column.id) || []
  const count = ids.length
  const order = JSON.stringify(ids)
  const lanes = useRef<HTMLDivElement>(null)
  // После перестановки у той же колонки будет другой номер.
  const [selected, select] = useState<string>()
  const active = Math.max(0, ids.indexOf(selected ?? ''))
  const glideTo = useRef<number | null>(null)
  const [capacity, setCapacity] = useState(4)
  const [fullCapacity, setFullCapacity] = useState(4)
  const snapTimer = useRef(0)

  function jump(index: number, animate = false) {
    // Старая доводка свайпа не должна отменять более свежий переход с клавиатуры.
    window.clearTimeout(snapTimer.current)
    glideTo.current = null
    select(ids[index])
    const track = lanes.current
    const next = track?.children[index]
    if (track && next) {
      if (list) next.scrollIntoView({ block: 'start', inline: 'nearest' })
      else {
        const left = Math.min(laneOffset(track, next), track.scrollWidth - track.clientWidth)
        const smooth =
          animate &&
          !matchMedia('(prefers-reduced-motion: reduce)').matches &&
          left >= 0 &&
          Math.abs(track.scrollLeft - left) > 2
        if (smooth) glideTo.current = left
        track.scrollTo({ left, behavior: smooth ? 'smooth' : 'instant' })
      }
    }
  }

  // После смены вида раскладка уже рассчитана, а пользователь ещё не начал новую прокрутку.
  useLayoutEffect(() => {
    const track = lanes.current
    if (!track) return
    glideTo.current = null
    if (list) track.children[active]?.scrollIntoView({ block: 'start', inline: 'nearest' })
    else if (matchMedia('(max-width:740px)').matches)
      track.scrollTo({ top: 0, left: active * laneStep(track), behavior: 'instant' })
    else {
      track.scrollTop = 0
      track.children[active]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [list, order])

  useLayoutEffect(() => {
    select(ids[0])
    lanes.current?.scrollTo(0, 0)
  }, [boardId])

  // Высота панели действий одинакова в обоих видах. Считаем, сколько
  // колонок поместится при открытой панели и при текущей ширине панели.
  useLayoutEffect(() => {
    const track = lanes.current
    if (!track || !count) return
    function fitColumns(node: HTMLElement) {
      if (matchMedia('(max-width:740px)').matches) return
      const style = getComputedStyle(node)
      const px = (name: string) => parseFloat(style.getPropertyValue(name))
      const gap = px('--gutter')
      const space = document.documentElement.clientWidth - px('--frame') - 2 * px('--pad')
      const stepMin = px('--lane-min') + gap
      const fit = (width: number) => Math.max(1, Math.floor((width + gap) / stepMin))
      setFullCapacity(fit(space - px('--side')))
      const target = space - px(rail ? '--rail' : '--side')
      const slots = fit(target)
      setCapacity(slots)
      if (list) return
      // Округляем общие границы, а не каждую ширину отдельно. Любые N колонок
      // вместе с зазорами заполняют ленту ровно, включая последний экран.
      const step = (target + gap) / Math.min(slots, count)
      node.querySelectorAll<HTMLElement>(':scope > .lane').forEach((lane, i) => {
        const size = Math.round((i + 1) * step) - Math.round(i * step) - gap
        lane.style.setProperty('--lane-width', size + 'px')
      })
    }
    fitColumns(track)
    const resize = new ResizeObserver(() => fitColumns(track))
    resize.observe(document.documentElement)
    return () => resize.disconnect()
  }, [boardId, order, list, rail])

  useLayoutEffect(() => {
    const track = lanes.current
    if (!track || !count) return
    if (list) {
      // В списке кнопка создания и возврат на доску относятся к видимой группе.
      // Переход из доски сам прокручивает список до выбранной группы.
      // Если дальше прокрутить нельзя, это ещё не выбор последней колонки.
      let position = track.scrollTop
      const trackList = () => {
        if (position === track.scrollTop || track.hasAttribute('data-moving')) return
        position = track.scrollTop
        if (track.scrollTop + track.clientHeight >= track.scrollHeight - 1 && track.scrollTop > 1) {
          select(ids[count - 1])
          return
        }
        const viewport = track.getBoundingClientRect()
        const point = viewport.top + Math.min(viewport.height / 3, 110)
        const index = Array.from(track.children).findIndex(
          (row) => row.getBoundingClientRect().bottom > point
        )
        if (index >= 0) select(ids[index])
      }
      track.addEventListener('scroll', trackList, { passive: true })
      return () => track.removeEventListener('scroll', trackList)
    }
    let touching = false
    const navigation = document.getElementById('navigation')
    let width = 0
    let viewport = innerWidth
    // При повороте телефона меняются и ширина, и число видимых колонок.
    // Браузер может оставить прежний scrollLeft или сам выбрать первую колонку.
    function alignAfterResize() {
      if (!track || (width === track.clientWidth && viewport === innerWidth)) return false
      width = track.clientWidth
      viewport = innerWidth
      glideTo.current = null
      window.clearTimeout(snapTimer.current)
      const current = track.querySelector<HTMLElement>('[data-current]')
      if (width && current) {
        track.scrollTo({ left: laneOffset(track, current), behavior: 'instant' })
      }
      return true
    }
    // При смене режима панели эффект запускается заново уже с новой шириной.
    // Сразу прерываем прежнюю прокрутку и выравниваем выбранную колонку по ID.
    alignAfterResize()
    const resize = new ResizeObserver(alignAfterResize)
    resize.observe(track)
    // При смене отступов ширина ленты может сохраниться, а зазор уже изменился.
    resize.observe(document.documentElement)

    // При остановке между колонками доводим только после жеста и инерции.
    function settle() {
      if (
        !track ||
        !track.firstElementChild ||
        alignAfterResize() ||
        !width ||
        track.hasAttribute('data-moving') ||
        navigation?.hasAttribute('data-slide')
      )
        return
      // Во время программного скольжения не выбираем промежуточные вкладки.
      if (glideTo.current !== null) {
        if (Math.abs(track.scrollLeft - glideTo.current) > 2) return
        glideTo.current = null
      }
      const step = laneStep(track)
      const index = Math.max(0, Math.min(count - 1, Math.round(track.scrollLeft / step)))
      // Последняя группа может быть видна справа даже при предельной прокрутке.
      const bounds = track.getBoundingClientRect()
      const current = track.querySelector('[data-current]')?.getBoundingClientRect()
      select((id) => {
        return current && current.left >= bounds.left - 1 && current.right <= bounds.right + 1
          ? id
          : ids[index]
      })
      window.clearTimeout(snapTimer.current)
      const position = track.scrollLeft
      if (touching || Math.abs(position - index * step) <= 2 || !matchMedia('(max-width:740px)').matches)
        return
      snapTimer.current = window.setTimeout(() => {
        if (touching || track.classList.contains('drag-active') || track.scrollLeft !== position) return
        track.scrollTo({ left: index * step, behavior: 'instant' })
      }, 160)
    }
    function interrupt() {
      glideTo.current = null
    }
    function start() {
      interrupt()
      touching = true
    }
    function end() {
      touching = false
      settle()
    }
    track.addEventListener('scroll', settle, { passive: true })
    track.addEventListener('wheel', interrupt, { passive: true })
    track.addEventListener('pointerdown', interrupt)
    track.addEventListener('touchstart', start, { passive: true })
    track.addEventListener('touchend', end)
    track.addEventListener('touchcancel', end)
    return () => {
      window.clearTimeout(snapTimer.current)
      resize.disconnect()
      track.removeEventListener('scroll', settle)
      track.removeEventListener('wheel', interrupt)
      track.removeEventListener('pointerdown', interrupt)
      track.removeEventListener('touchstart', start)
      track.removeEventListener('touchend', end)
      track.removeEventListener('touchcancel', end)
    }
  }, [boardId, order, list, rail])

  return { lanes, active, jump, select, capacity, fullCapacity, order }
}
