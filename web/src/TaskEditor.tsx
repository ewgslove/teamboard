import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { Board, CardFields, Member, Workspace } from '../shared/model.ts'
import type { View } from './views.ts'
import type { Save } from './useTeamboard.ts'
import { Sheet, Notice, useSubmit } from './Sheet.tsx'
import { asDate, asText, Deadline } from './Deadline.tsx'
import { Menu } from './Menu.tsx'
import { Faces, Icon, Label, Tool, isImageName, labelStyle } from './visual.tsx'

function encode(file: File): Promise<{ name: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ name: file.name, base64: String(reader.result).split(',')[1] })
    reader.onerror = () => reject(new Error('Не удалось прочитать файл ' + file.name))
    reader.readAsDataURL(file)
  })
}

// По мере ввода растут и заголовок, и описание. В браузерах без field-sizing высоту задаём вручную.
function useGrowingField(text: string) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const field = ref.current
    if (!field || CSS.supports('field-sizing', 'content')) return
    const resize = () => {
      const top = field.scrollTop
      field.style.height = 'auto'
      field.style.height = field.scrollHeight + 'px'
      field.scrollTop = top
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [text])
  return ref
}

function Assignees({
  members,
  ids,
  set,
  disabled,
}: {
  members: Member[]
  ids: string[]
  set: (ids: string[]) => void
  disabled: boolean
}) {
  const people = members.filter((m) => ids.includes(m.id))
  const firstName = people[0]?.name.split(' ')[0]
  const value = disabled
    ? people.map((person) => person.name).join(', ')
    : people.length > 1
      ? firstName + ' и ещё ' + (people.length - 1)
      : firstName
  return (
    <Menu
      label="Исполнители"
      options={members.map((m) => ({
        id: m.id,
        text: m.name,
        checked: ids.includes(m.id),
        person: m,
      }))}
      onPick={(id) => set(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id])}
      disabled={disabled}
      expandedWidth={280}
    >
      <span className="property">
        <Icon name="members" />
        Исполнители
      </span>
      <span className="choice-value">{value || 'Не выбраны'}</span>
      {!disabled && !!people.length && <Faces people={people} size={24} limit={2} />}
      <Icon name="down" size={16} />
    </Menu>
  )
}

function fileSize(bytes: number) {
  return bytes < 1024
    ? bytes + ' Б'
    : bytes < 1048576
      ? Math.ceil(bytes / 1024) + ' КБ'
      : (bytes / 1048576).toFixed(1) + ' МБ'
}

interface Props {
  view: Extract<View, { kind: 'task' }>
  data: Workspace
  close: () => void
  save: Save
  saved: (id: string, columnId: string) => void
}

export function TaskEditor({ view, data, close, save, saved }: Props) {
  const { card, board, project, column } = view
  const { busy, submit, error, setError } = useSubmit()
  const id = useId()
  const [title, setTitle] = useState(card?.title || '')
  const [description, setDescription] = useState(card?.description || '')
  const titleField = useGrowingField(title)
  const descriptionField = useGrowingField(description)
  const [assignees, setAssignees] = useState(card?.assigneeIds || [])
  const [due, setDue] = useState(asText(card?.dueDate))
  const [to, setTo] = useState(column.id)
  const [labels, setLabels] = useState(card?.labels || [])
  const [label, setLabel] = useState('')
  const tagList = useRef<HTMLDivElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const field = chips.current
    if (!field || !tagList.current?.childElementCount) return
    const selected = field.querySelectorAll<HTMLElement>('.label')
    const last = selected[selected.length - 1]
    if (last) field.scrollTop = Math.max(0, last.offsetTop + last.offsetHeight - field.clientHeight)
  }, [labels])
  const [files, setFiles] = useState<File[]>([])
  const [removed, setRemoved] = useState<string[]>([])
  const [confirm, setConfirm] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const current = data.projects.find((p) => p.id === project.id)
  const currentBoard: Board | undefined = current?.boards.find((b) => b.id === board.id)
  const latest = currentBoard?.columns.flatMap((c) => c.cards).find((c) => c.id === card?.id)
  const conflict = latest && latest.version !== card?.version
  const canWrite = (members: Member[]) => members.some((m) => m.id === data.me.id && m.role !== 'viewer')
  const readOnly = !canWrite(project.members)
  const lost = !readOnly && (!current || !canWrite(current.members))
  const locked = readOnly || lost || busy
  const validIds = assignees.filter((id) => current?.members.some((m) => m.id === id))
  const kept = (card?.attachments || []).filter((f) => !removed.includes(f.id))
  const attachmentCount = kept.length + files.length
  const suggestions = [
    ...new Set((currentBoard || board).columns.flatMap((c) => c.cards.flatMap((t) => t.labels))),
  ]

  // Введённая вручную метка попадёт в запрос даже без нажатия Enter.
  // Резервируем для неё место до выбора следующей метки из меню.
  const tags = [...new Set([...labels, label.trim()].filter(Boolean))]
  const canPick = (text: string) => tags.length < 10 || tags.includes(text)
  const dirty =
    !readOnly &&
    (title !== (card?.title || '') ||
      description !== (card?.description || '') ||
      assignees.join(',') !== (card?.assigneeIds || []).join(',') ||
      due !== asText(card?.dueDate) ||
      to !== column.id ||
      label.trim() ||
      files.length ||
      removed.length ||
      labels.join('\n') !== (card?.labels || []).join('\n'))

  function add(text: string) {
    if (!text.trim() || !canPick(text.trim())) return
    if (!labels.includes(text.trim())) setLabels([...labels, text.trim()])
    setLabel('')
  }
  async function send() {
    if (!title.trim()) throw new Error('Укажите название задачи.')
    if (tags.length > 10) throw new Error('Оставьте до 10 меток.')
    const fields: CardFields = {
      title: title.trim(),
      description,
      assigneeIds: validIds,
      labels: tags,
      dueDate: asDate(due),
    }
    const attached = await Promise.all(files.map(encode))
    const result = await save(
      card
        ? {
            type: 'updateCard',
            cardId: card.id,
            version: card.version,
            columnId: to,
            fields,
            removeFiles: removed,
          }
        : { type: 'createCard', columnId: to, fields },
      attached
    )
    saved(result, to)
  }
  return (
    <>
      <Sheet
        title={card ? 'Задача' : 'Новая задача'}
        close={close}
        confirmClose={dirty ? () => setConfirm(true) : undefined}
        busy={busy}
        className="task-sheet"
        footer={
          !readOnly && (
            <button className="primary" type="submit" form={id} disabled={locked || !!conflict || confirm}>
              {busy ? 'Сохраняем…' : card ? 'Сохранить' : 'Создать задачу'}
            </button>
          )
        }
      >
        <form
          id={id}
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!locked && !confirm && !conflict) void submit(send)
          }}
        >
          {readOnly && <p className="form-tip">У вас доступ только для просмотра.</p>}
          {lost && <Notice error="Доступ к редактированию отозван. Введённый текст можно скопировать." />}
          {current && validIds.length < assignees.length && (
            <p role="status" className="form-tip">
              Один из исполнителей больше не в проекте. Задача сохранится без него.
            </p>
          )}
          {conflict && (
            <Notice
              error={
                'Задачу уже изменили. Ваш текст остался в форме. На доске сейчас «' +
                latest.title +
                '». Откройте задачу заново, чтобы увидеть изменения.'
              }
            />
          )}
          <fieldset className="group task-inputs" disabled={busy}>
            <textarea
              ref={titleField}
              rows={1}
              aria-label="Название задачи"
              data-first={!card || undefined}
              placeholder="Название задачи"
              className="field title-input"
              name="title"
              value={title}
              onChange={(e) => setTitle(e.target.value.replace(/[\r\n]+/g, ' '))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  e.currentTarget.form?.requestSubmit()
                }
              }}
              maxLength={200}
              required={!readOnly}
              readOnly={readOnly || lost}
            />
            {(!readOnly || description) && (
              <textarea
                className="field"
                ref={descriptionField}
                placeholder="Описание"
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    e.currentTarget.form?.requestSubmit()
                  }
                }}
                aria-label="Описание"
                name="description"
                value={description}
                maxLength={5000}
                onChange={(e) => setDescription(e.target.value)}
                readOnly={readOnly || lost}
                rows={1}
              />
            )}
          </fieldset>
          <div className="group properties">
            <Menu
              label={card && !readOnly ? 'Переместить' : 'Колонка'}
              name="columnId"
              value={to}
              options={(currentBoard || board).columns.map((c) => ({ id: c.id, text: c.name }))}
              disabled={locked}
              onPick={setTo}
            >
              <span className="property">
                <Icon name="boards" />
                {card && !readOnly ? 'Переместить' : 'Колонка'}
              </span>
              <span className="choice-value">
                {(currentBoard || board).columns.find((c) => c.id === to)?.name}
              </span>
              <Icon name="down" size={16} />
            </Menu>
            <Assignees
              members={current?.members || project.members}
              ids={validIds}
              set={setAssignees}
              disabled={locked}
            />
            <Deadline value={due} set={setDue} disabled={locked} />
          </div>
          <div className="group labels-group">
            <div className="tag-heading">
              <label htmlFor={id + '-labels'} className="property">
                <Icon name="tag" />
                Метки
              </label>
              {tags.length >= 9 && <span className="tag-count">{tags.length} из 10</span>}
              {!readOnly && !lost && !!suggestions.length && (
                <Menu
                  label="Выбрать метки"
                  className="tag-picker"
                  inlineContainer={tagList}
                  disabled={locked}
                  options={suggestions.map((text) => ({
                    id: text,
                    text,
                    tag: true,
                    checked: labels.includes(text),
                    disabled: !canPick(text),
                  }))}
                  onPick={(text) => {
                    if (text === label.trim() || labels.includes(label.trim())) setLabel('')
                    setLabels(labels.includes(text) ? labels.filter((t) => t !== text) : [...labels, text])
                  }}
                >
                  Выбрать
                  <Icon name="down" size={16} />
                </Menu>
              )}
            </div>
            <div className="labels-input" ref={chips} tabIndex={-1}>
              {labels.map((tag) =>
                readOnly || lost ? (
                  <Label key={tag} text={tag} />
                ) : (
                  <button
                    type="button"
                    aria-label={'Убрать метку ' + tag}
                    className={labelStyle(tag)}
                    disabled={locked}
                    key={tag}
                    onClick={() => setLabels(labels.filter((t) => t !== tag))}
                  >
                    <span>{tag}</span>
                    <Icon name="close" size={23} />
                  </button>
                )
              )}
              {!readOnly && (!lost || !!label) && labels.length < 10 && (
                <input
                  readOnly={lost}
                  disabled={busy}
                  id={id + '-labels'}
                  maxLength={32}
                  placeholder="Добавить метку"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (!locked && (e.key === 'Enter' || e.key === ',')) {
                      e.preventDefault()
                      add(label)
                    }
                  }}
                />
              )}
              {!lost && label.trim() && (
                <Tool label="Добавить метку" disabled={locked} icon="add" onClick={() => add(label)} />
              )}
              {!labels.length && !label && (readOnly || lost) && <span className="subtle">Нет меток</span>}
            </div>
            <div className="tag-list" ref={tagList} />
          </div>
          <div className="group files-group">
            <div className="file-heading">
              <span className="property">
                <Icon name="link" />
                {attachmentCount ? 'Вложения · ' + attachmentCount : 'Вложения'}
              </span>
              {!readOnly && (
                <button
                  type="button"
                  className="add-file"
                  aria-label="Прикрепить файл"
                  onClick={() => picker.current?.click()}
                  disabled={locked || attachmentCount >= 5}
                >
                  <Icon name="plus" size={17} />
                  Добавить файл
                </button>
              )}
            </div>
            {kept.map((f) => (
              <div className="file-row" key={f.id}>
                {isImageName(f.name) ? (
                  <img className="file-preview" src={'/api/files/' + f.id} alt="" />
                ) : (
                  <Icon name="file" />
                )}
                <a
                  tabIndex={0}
                  href={'/api/files/' + f.id}
                  download={isImageName(f.name) ? undefined : f.name}
                  target={isImageName(f.name) ? '_blank' : undefined}
                  rel="noreferrer"
                >
                  {f.name}
                </a>
                <small>{fileSize(f.size)}</small>
                {!readOnly && (
                  <Tool
                    disabled={locked}
                    label={'Убрать ' + f.name}
                    icon="close"
                    onClick={() => setRemoved([...removed, f.id])}
                  />
                )}
              </div>
            ))}
            {files.map((f, i) => (
              <div className="file-row" key={i}>
                <Icon name="file" />
                <span>{f.name}</span>
                <small>{fileSize(f.size)}</small>
                <Tool
                  disabled={locked}
                  label={'Убрать ' + f.name}
                  icon="close"
                  onClick={() => setFiles(files.filter((_, k) => k !== i))}
                />
              </div>
            ))}
            {!readOnly && (
              <input
                ref={picker}
                disabled={locked}
                type="file"
                multiple
                hidden
                aria-label="Выбрать файлы"
                onChange={(e) => {
                  const added = Array.from(e.target.files || [])
                  e.target.value = ''
                  if (added.length + attachmentCount > 5 || added.some((f) => f.size > 5 * 1024 * 1024)) {
                    setError('Можно добавить до 5 файлов по 5 МиБ каждый.')
                  } else {
                    setFiles([...files, ...added])
                    setError('')
                  }
                }}
              />
            )}
            {!kept.length && readOnly && <span className="row subtle">Нет вложений</span>}
          </div>
          <Notice error={error} />
        </form>
      </Sheet>
      {confirm && (
        <Sheet
          title="Закрыть без сохранения?"
          className="compact-sheet confirm-task"
          close={() => setConfirm(false)}
        >
          <button type="button" className="primary" data-first onClick={() => setConfirm(false)}>
            Вернуться к задаче
          </button>
          <button type="button" className="text-button danger" onClick={close}>
            Закрыть без сохранения
          </button>
        </Sheet>
      )}
    </>
  )
}
