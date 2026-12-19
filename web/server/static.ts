import { existsSync } from 'node:fs'
import express from 'express'

export function serveBuild(app: express.Express) {
  if (!existsSync('dist/index.html')) throw new Error('Сначала запустите npm run build')
  app.use((_req, res, next) => {
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    )
    next()
  })
  app.use(express.static('dist'))
  // Express проверяет скрытые каталоги только в пути внутри dist, а не в пути к проекту.
  app.get('/oauth2/device/confirm', (_req, res) => res.sendFile('index.html', { root: 'dist' }))
}
