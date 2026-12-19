import { defineConfig } from '@playwright/test'

if (!process.env.TEST_DATABASE_URL || !process.env.PRIMARY_PORT)
  throw new Error('Запустите npm run test:browser')
const url = (port: string) => 'http://127.0.0.1:' + port
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  reporter: 'list',
  timeout: 45000,
  use: {
    baseURL: url(process.env.PRIMARY_PORT),
    browserName: 'chromium',
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
    screenshot: 'only-on-failure',
  },
  expect: { timeout: 6000 },
  webServer: [process.env.PRIMARY_PORT, process.env.SECOND_PORT!].map((port) => ({
    command: 'node --import tsx server/start.ts',
    url: url(port) + '/api/session',
    reuseExistingServer: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL!,
      APP_ORIGIN: url(port),
      WEB_MODE: 'demo',
      PORT: port,
    },
  })),
})
