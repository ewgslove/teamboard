import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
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
  app.get('/oauth2/device/confirm', (_req, res) => res.sendFile(resolve('dist/index.html')))
}
