import { withEdgeScroll, type Gesture, type Point } from './gestures.ts'

export type MoveColumn = (from: number, to: number) => void

// Во время жеста не перестраиваем список в DOM. Переносится одна компактная
// копия заголовка, а место вставки отмечается на неподвижном соседе.
export function dragColumn(track: HTMLElement, from: number, start: Point, move: MoveColumn): Gesture {
  const tabs = track.classList.contains('column-tabs')
  const vertical = track.classList.contains('as-list')
  const items = Array.from(track.querySelectorAll<HTMLElement>(tabs ? 'button' : ':scope > .lane'))
  const source = items[from]
  const original = { left: track.scrollLeft, top: track.scrollTop }
  const title = source.querySelector('h2') ?? source
  const rect = source.getBoundingClientRect()
  const preview = document.createElement('div')
  preview.className = 'column-preview'
  preview.setAttribute('aria-hidden', 'true')
  const mark = source.querySelector('.column-mark')
  if (mark) preview.append(mark.cloneNode(true))
  const name = document.createElement('span')
  name.className = 'column-preview-name'
  name.textContent = title.textContent
  preview.append(name)
  preview.dataset.mode = tabs ? 'tab' : vertical ? 'list' : 'board'
  if (!tabs) {
    const count = source.querySelector('.count')
    if (count) preview.append(count.cloneNode(true))
  }
  track.closest('.workspace')!.append(preview)
  const maxWidth = Math.min(280, window.innerWidth - 24)
  const width = Math.min(maxWidth, Math.ceil(preview.getBoundingClientRect().width) + 1)
  preview.style.width = width + 'px'
  const height = preview.offsetHeight
  const grip = Math.max(12, Math.min(width - 12, start.x - rect.left + (tabs ? (width - rect.width) / 2 : 0)))
  track.setAttribute('data-moving', '')
  source.setAttribute('data-lifted', '')
  let to = from
  function position(point: Point) {
    const x = Math.max(8, Math.min(window.innerWidth - width - 8, point.x - grip))
    const offset = vertical ? 18 : tabs ? 30 : 36
    const y = Math.max(8, Math.min(window.innerHeight - height - 8, point.y - height - offset))
    preview.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
    const bounds = track.getBoundingClientRect()
    const margin = tabs ? 32 : 0
    const inside =
      point.x >= bounds.left - 4 &&
      point.x <= bounds.right + 4 &&
      point.y >= bounds.top - margin &&
      point.y <= bounds.bottom + margin
    const next = inside
      ? items.findIndex((el) => {
          const box = el.getBoundingClientRect()
          return vertical ? box.bottom >= point.y : box.right >= point.x
        })
      : from
    const index = next === -1 ? items.length - 1 : next
    if (index === to) return
    items[to].removeAttribute('data-insert')
    to = index
    if (from !== to) items[to].dataset.insert = from < to ? 'after' : 'before'
  }
  position(start)
  return withEdgeScroll(track, vertical, {
    move: position,
    end(commit) {
      preview.remove()
      source.removeAttribute('data-lifted')
      items[to].removeAttribute('data-insert')
      track.removeAttribute('data-moving')
      if (commit && from !== to) move(from, to)
      else track.scrollTo({ ...original, behavior: 'instant' })
    },
  })
}
