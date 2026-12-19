import { expect, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import type { Command, Workspace, Changed } from '../shared/model.ts'

export const primary = 'http://127.0.0.1:' + process.env.PRIMARY_PORT
export const secondary = 'http://127.0.0.1:' + process.env.SECOND_PORT
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const option = (page: Page, name: string) => page.getByRole('option', { name, exact: true })
export const action = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })
export const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

export async function connect(page: Page, user: string, base = primary) {
  const response = await page.request.post(base + '/api/demo/login', {
    headers: { Origin: base },
    data: { userId: user },
  })
  expect(response.status()).toBe(204)
  await page.goto(base)
  await expect(page.locator('.workspace')).toBeVisible()
}

export async function command(page: Page, input: Command, requestId = crypto.randomUUID()): Promise<Changed> {
  const res = await page.request.post(primary + '/api/changes', {
    headers: { Origin: primary },
    data: { command: input, requestId },
  })
  expect(res.status()).toBe(200)
  return res.json()
}

export async function workspace(page: Page): Promise<Workspace> {
  const res = await page.request.get(primary + '/api/workspace')
  expect(res.status()).toBe(200)
  return res.json()
}

// Снимаем размеры после фактического завершения движения. Уменьшенная
// анимация и разные скорости браузеров не требуют отдельного таймера.
export async function settleSheet(page: Page) {
  await page
    .locator('.sheet-inner')
    .last()
    .evaluate(async (panel) => {
      await Promise.allSettled(panel.getAnimations().map((a) => a.finished))
      await new Promise(requestAnimationFrame)
    })
}

export async function capture(page: Page, name: string) {
  const dir = process.env.EVIDENCE_DIR
  if (!dir) return
  await mkdir(dir, { recursive: true })
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].map((image) => image.decode().catch(() => {})))
  })
  await page.waitForTimeout(100)
  await page.screenshot({ path: dir + '/' + name + '.png', animations: 'disabled' })
}

export async function boxCheck(page: Page) {
  const bounds = await page.locator('.popup').boundingBox()
  expect(bounds).toBeTruthy()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.y).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1)
  expect(await page.locator('.popup').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
}

// Меняем только ответ, который видит отдельный браузер. Демодоска в PostgreSQL остаётся прежней.
export async function fixture(page: Page, prepare: (data: Workspace) => void) {
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch()
    const data: Workspace = await response.json()
    prepare(data)
    await route.fulfill({ response, json: data })
  })
}
