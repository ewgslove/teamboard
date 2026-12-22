export type AuthPage =
  | { kind: 'login' }
  | { kind: 'code'; userCode: string; verificationUri: string; interval: number }
  | { kind: 'device'; code: string; error?: string }
  | { kind: 'confirm'; code: string; client: string; scope: string; resource: string }
  | { kind: 'message'; title: string; message: string; href: string; label: string }

function escapeHtml(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function content(page: AuthPage) {
  switch (page.kind) {
    case 'login':
      return {
        title: 'Вход',
        body: `
          <p role="alert" id="login-error" hidden></p>
          <a class="primary" href="/login?type=github">Войти через GitHub</a>
          <a class="secondary" href="/login?type=yandex">Войти через Яндекс ID</a>
          <a href="/login?type=code">Войти по коду</a>`,
      }
    case 'code':
      // Адрес из ответа сервера проверен при выдаче кода. В браузере сохраняем только путь Web.
      return {
        title: 'Вход по коду',
        body: `
          <p>На устройстве, где вы уже вошли в Tandem, откройте «Мой аккаунт» и выберите «Подключить устройство».</p>
          <output class="code" aria-label="Код для входа">${escapeHtml(page.userCode)}</output>
          <p role="status" data-interval="${Number(page.interval)}">Ждём подтверждения…</p>
          <noscript>Для проверки подтверждения включите JavaScript и обновите страницу.</noscript>
          <a class="secondary" href="/login/device${escapeHtml(new URL(page.verificationUri).search)}" target="_blank" rel="noopener noreferrer">Открыть ссылку с кодом</a>
          <a href="/login">Другой способ входа</a>`,
      }
    case 'device':
      return {
        title: 'Вход по коду',
        body: `
          <p>Введите код с устройства, на котором хотите войти в Tandem.</p>
          ${page.error ? `<p role="alert" id="code-error">${escapeHtml(page.error)}</p>` : ''}
          <form method="post" action="/login/device">
            <input type="text" name="user_code" value="${escapeHtml(page.code)}" aria-label="Код устройства"
              placeholder="XXXX-XXXX" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false"
              ${page.error ? 'aria-invalid="true" aria-describedby="code-error"' : ''} maxlength="9" required>
            <button type="submit" class="primary">Продолжить</button>
          </form>
          <a href="/home">Вернуться к доске</a>`,
      }
    case 'confirm':
      return {
        title: 'Подтвердите вход',
        body: `
          <p>Приложение «${escapeHtml(page.client)}» запрашивает доступ к аккаунту.
            Одобрите вход, только если код совпадает с кодом на вашем устройстве.</p>
          <dl>
            <dt>Код</dt><dd>${escapeHtml(page.code)}</dd>
            <dt>Права</dt><dd>${escapeHtml(page.scope)}</dd>
            <dt>Ресурс</dt><dd>${escapeHtml(page.resource)}</dd>
          </dl>
          <form method="post" action="/login/device/confirm">
            <input type="hidden" name="user_code" value="${escapeHtml(page.code)}">
            <button type="submit" name="action" value="approve" class="primary">Одобрить</button>
            <button type="submit" name="action" value="deny" class="danger">Отклонить</button>
          </form>`,
      }
    case 'message':
      return {
        title: page.title,
        body: `
          <p>${escapeHtml(page.message)}</p>
          <a class="primary" href="${['/login', '/login/device', '/home', '/'].includes(page.href) ? page.href : '/login'}">${escapeHtml(page.label)}</a>`,
      }
  }
}

export function renderAuthPage(page: AuthPage): string {
  const { title, body } = content(page)
  return `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>${escapeHtml(title)} · Tandem</title>
    <link rel="icon" href="/icons/teamboard.svg" type="image/svg+xml">
    <link rel="stylesheet" href="/auth-pages.css">
    <script defer src="/auth-pages.js"></script>
  </head>
  <body>
    <main>
      <div class="brand"><img src="/icons/teamboard.svg" alt="" width="40" height="40">Tandem</div>
      <h1>${escapeHtml(title)}</h1>${body}
    </main>
  </body>
</html>`
}
