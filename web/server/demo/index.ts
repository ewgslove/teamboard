import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { ApiError, type Core, type Person } from '../../shared/model.ts'
import { initialProjectName, initialStandTitle, people, seedFiles, seedProjects } from '../seed.ts'
import { resolveLink } from './links.ts'
import { apply, currentUser, editable, view, type State } from './workspace.ts'

interface Receipt {
  fingerprint: string
  project_id: string | null
  result_id: string
}

export async function transaction<T>(pool: Pool, run: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await run(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

function findAttachment({ projects }: Pick<State, 'projects'>, id: string) {
  return projects
    .flatMap((p) => p.boards)
    .flatMap((b) => b.columns)
    .flatMap((c) => c.cards)
    .flatMap((c) => c.attachments)
    .find((a) => a.id === id)
}

// В существующем демо заменяем только точную копию прежнего примера.
// Файл мог быть удалён, а саму карточку могли переименовать или перенести.
async function updateCardExample(db: PoolClient) {
  const id = 'file-api'
  const previous = Buffer.from(
    JSON.stringify(
      { id: 'card-1', title: 'Подготовить отчёт', columnId: 'doing', assigneeId: 'member-1' },
      null,
      2
    )
  )
  const { rows } = await db.query<{ document: State }>(
    `SELECT s.document FROM web_demo_state s
     JOIN web_demo_files f ON f.id = $1 AND f.content = $2
     WHERE s.id = 1 FOR UPDATE OF s`,
    [id, previous]
  )
  const state = rows[0]?.document
  if (!state) return
  const attachment = findAttachment(state, id)
  if (!attachment || attachment.name !== seedFiles[id].name) return
  const bytes = Buffer.from(seedFiles[id].base64, 'base64')
  attachment.size = bytes.length
  await db.query('UPDATE web_demo_files SET content = $1 WHERE id = $2', [bytes, id])
  await db.query('UPDATE web_demo_state SET document = $1 WHERE id = 1', [state])
}

async function setup(db: PoolClient) {
  // Два экземпляра Web могут стартовать одновременно на чистой базе.
  await db.query("SELECT pg_advisory_xact_lock(hashtext(current_schema() || '.web_demo_state'))")
  await db.query(`
    CREATE TABLE IF NOT EXISTS web_demo_state (
      id int PRIMARY KEY CHECK (id = 1), document jsonb NOT NULL
    );
    CREATE TABLE IF NOT EXISTS web_demo_profiles (
      id text PRIMARY KEY, name text NOT NULL, browser_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE web_demo_profiles ADD COLUMN IF NOT EXISTS request_id uuid;
    CREATE UNIQUE INDEX IF NOT EXISTS web_demo_profiles_request ON web_demo_profiles (request_id);
    CREATE INDEX IF NOT EXISTS web_demo_profiles_browser ON web_demo_profiles (browser_hash);
    CREATE TABLE IF NOT EXISTS web_demo_browsers (
      browser_hash text PRIMARY KEY, expires_at timestamptz NOT NULL
    );
    -- Сохраняем оставшийся срок действия cookie старых профилей.
    INSERT INTO web_demo_browsers (browser_hash, expires_at)
      SELECT browser_hash, MAX(created_at) + interval '90 days' FROM web_demo_profiles
      WHERE request_id IS NULL GROUP BY browser_hash
      ON CONFLICT DO NOTHING;
    DELETE FROM web_demo_browsers WHERE expires_at <= now();
    CREATE TABLE IF NOT EXISTS web_demo_files (
      id text PRIMARY KEY, content bytea NOT NULL
    );
    CREATE TABLE IF NOT EXISTS web_demo_requests (
      user_id text NOT NULL, request_id uuid NOT NULL, fingerprint text NOT NULL,
      project_id text, result_id text NOT NULL, PRIMARY KEY (user_id, request_id)
    );
  `)
  const seeded = await db.query('INSERT INTO web_demo_state VALUES (1, $1) ON CONFLICT DO NOTHING', [
    { projects: seedProjects(), invites: [] },
  ])
  if (!seeded.rowCount) return updateCardExample(db)
  for (const [id, file] of Object.entries(seedFiles)) {
    await db.query('INSERT INTO web_demo_files VALUES ($1, $2)', [id, Buffer.from(file.base64, 'base64')])
  }
}

// Дополнительные профили доступны только по точному ID. Они не попадают в общий список people.
async function profiles(db: Pool | PoolClient, ...ids: string[]) {
  const extra = ids.filter((id) => !people.some((p) => p.id === id))
  if (!extra.length) return people
  const result = await db.query<Person>('SELECT id, name FROM web_demo_profiles WHERE id = ANY($1)', [extra])
  return [...people, ...result.rows]
}

// Меняем только подписи на копии из PostgreSQL, когда запись уже завершена или не нужна.
// Так старые доски и приглашения показывают те же названия, что и при первом запуске.
function displaySnapshot(state: State) {
  const project = state.projects.find((p) => p.id === 'project-1')
  if (project?.name === 'Учебная команда') {
    project.name = initialProjectName
    for (const invite of state.invites) {
      if (invite.projectId === project.id && invite.projectName === 'Учебная команда') {
        invite.projectName = initialProjectName
      }
    }
  }
  const board = project?.boards.find((b) => b.id === 'board-1')
  for (const column of board?.columns ?? []) {
    const card = column.cards.find((c) => c.id === 'card-12')
    if (card?.title === 'Подготовить стенд для демо') card.title = initialStandTitle
  }
  return state
}

// Один снимок с FOR UPDATE упрощает атомарный перенос между колонками. Файлы хранятся отдельно.
export async function createDemoCore(pool: Pool): Promise<Core> {
  await transaction(pool, setup)
  async function snapshotFor(userId: string) {
    const me = currentUser(userId, await profiles(pool, userId))
    const result = await pool.query<{ document: State }>('SELECT document FROM web_demo_state')
    return { me, state: displaySnapshot(result.rows[0].document) }
  }

  return {
    async read(actor) {
      const { state, me } = await snapshotFor(actor.userId)
      return view(state, me)
    },

    async preview(actor, token) {
      const { state, me } = await snapshotFor(actor.userId)
      return resolveLink(state, me, token).preview
    },

    async change(actor, { requestId, command, files = [] }) {
      // Один requestId обязан означать одну команду, включая содержимое файлов.
      const fingerprint = createHash('sha256')
        .update(JSON.stringify([command, files]))
        .digest('hex')
      return transaction(pool, async (db) => {
        const users =
          command.type === 'invite'
            ? await profiles(db, actor.userId, command.userId)
            : await profiles(db, actor.userId)
        const me = currentUser(actor.userId, users)
        const snapshot = await db.query<{ document: State }>('SELECT document FROM web_demo_state FOR UPDATE')
        const state = snapshot.rows[0].document
        const seen = await db.query<Receipt>(
          'SELECT fingerprint, project_id, result_id FROM web_demo_requests WHERE user_id = $1 AND request_id = $2',
          [me.id, requestId]
        )
        const previous = seen.rows[0]
        if (previous) {
          if (previous.fingerprint !== fingerprint) {
            throw new ApiError(409, 'Этот идентификатор уже использован для другого запроса.')
          }
          // Повтор после сетевой ошибки возвращает свежий снимок с текущими правами.
          if (previous.project_id) editable(state, me, previous.project_id, command)
          return { id: previous.result_id, workspace: view(displaySnapshot(state), me) }
        }

        const uploads = files.map((file) => ({
          id: randomUUID(),
          name: file.name,
          size: Buffer.byteLength(file.base64, 'base64'),
        }))
        const result = apply(state, me, command, uploads, users)
        for (const [i, file] of uploads.entries()) {
          await db.query('INSERT INTO web_demo_files VALUES ($1, $2)', [
            file.id,
            Buffer.from(files[i].base64, 'base64'),
          ])
        }
        if (command.type === 'updateCard' && command.removeFiles.length) {
          await db.query('DELETE FROM web_demo_files WHERE id = ANY($1)', [command.removeFiles])
        }
        await db.query('UPDATE web_demo_state SET document = $1', [state])
        await db.query(
          `INSERT INTO web_demo_requests (user_id, request_id, fingerprint, project_id, result_id)
                        VALUES ($1, $2, $3, $4, $5)`,
          [me.id, requestId, fingerprint, result.projectId, result.id]
        )
        return { id: result.id, workspace: view(displaySnapshot(state), me) }
      })
    },

    async attachment(actor, id) {
      const me = currentUser(actor.userId, await profiles(pool, actor.userId))
      // Права и содержимое читаем в одном снимке. Самого ID недостаточно для доступа.
      const result = await pool.query<{ document: State; content: Buffer }>(
        'SELECT document, content FROM web_demo_state CROSS JOIN web_demo_files AS f WHERE f.id = $1',
        [id]
      )
      const row = result.rows[0]
      const file = row && findAttachment(view(row.document, me), id)
      if (!file) throw new ApiError(404, 'Вложение недоступно.')
      return { name: file.name, base64: row.content.toString('base64') }
    },
  }
}
