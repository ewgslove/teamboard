import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { Card } from '../shared/model.ts'
import { taskFiles } from './CardFace.tsx'
import { Icon, Label, labelStyle } from './visual.tsx'

export function ListLabels({ card }: { card: Card }) {
  const { labels } = card
  const { extraFiles } = taskFiles(card)
  const id = useId()
  const summary = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(labels.length)
  const [expanded, setExpanded] = useState(false)
  const remaining = Math.max(0, labels.length - visible)
  const noun = remaining === 1 ? 'метку' : remaining < 5 ? 'метки' : 'меток'
  const action = expanded ? 'Свернуть метки' : `Показать ещё ${remaining} ${noun}`

  useLayoutEffect(() => {
    const row = summary.current
    if (!row || !labels.length) return
    const chips = Array.from(row.querySelectorAll<HTMLElement>('.label'))
    const files = row.querySelector('.file-count')
    const more = row.querySelector('button')!

    // Сначала проверяем всю строку без счётчика. Резервируем место под +N
    // только при переполнении, чтобы последняя метка не исчезала зря.
    const measure = () => {
      const gap = parseFloat(getComputedStyle(row).columnGap)
      const fileSpace = files ? files.getBoundingClientRect().width + gap : 0
      const available = row.getBoundingClientRect().width - fileSpace
      let width = 0
      const edges = chips.map((chip, i) => {
        width += chip.getBoundingClientRect().width + (i ? gap : 0)
        return width
      })
      if (width <= available) {
        if (document.activeElement === more) {
          row.parentElement?.querySelector<HTMLElement>('[data-card]')?.focus({ preventScroll: true })
        }
        setVisible(labels.length)
        setExpanded(false)
      } else {
        const limit = available - more.getBoundingClientRect().width - gap
        setVisible(edges.findIndex((end) => end > limit))
      }
    }
    const observer = new ResizeObserver(measure)
    for (const el of [row, more, ...chips]) observer.observe(el)
    if (files) observer.observe(files)
    measure()
    return () => observer.disconnect()
  }, [labels, extraFiles])

  useLayoutEffect(() => {
    if (!expanded) return
    const item = summary.current?.closest('.list-item')
    const list = item?.closest('.lanes')
    if (!item || !list) return
    // Не прячем новые метки за нижней панелью. У очень длинной задачи
    // оставляем видимым начало строки вместе с кнопкой сворачивания.
    const row = item.getBoundingClientRect()
    const area = list.getBoundingClientRect()
    const hidden = row.bottom - area.bottom + parseFloat(getComputedStyle(list).scrollPaddingBottom)
    if (hidden > 0) list.scrollTop += Math.min(hidden, Math.max(0, row.top - area.top))
  }, [expanded])

  if (!labels.length && !extraFiles) return null
  return (
    <>
      <span className="list-summary" ref={summary}>
        {labels.length > 0 && (
          <>
            <span className="list-chips" aria-hidden="true" data-empty={!visible || undefined}>
              {labels.map((text, i) => (
                <span key={text} className={labelStyle(text)} data-overflow={i >= visible || undefined}>
                  {text}
                </span>
              ))}
            </span>
            <button
              type="button"
              className="more-labels"
              hidden={!remaining}
              aria-label={action + ' задачи «' + card.title + '»'}
              aria-expanded={expanded}
              aria-controls={id}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true })
                setExpanded(!expanded)
              }}
              onKeyDown={(event) => {
                if (expanded && event.key === 'Escape') {
                  event.stopPropagation()
                  setExpanded(false)
                }
              }}
            >
              {expanded ? <Icon name="down" size={14} /> : '+' + remaining}
            </button>
          </>
        )}
        {!!extraFiles && (
          <span className="file-count">
            <Icon name="link" size={15} />
            {extraFiles}
          </span>
        )}
      </span>
      <span className="extra-labels" id={id} hidden={!expanded}>
        {expanded && labels.slice(visible).map((text) => <Label text={text} key={text} />)}
      </span>
    </>
  )
}
