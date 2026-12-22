// Тема общая с доской. Для входа хранилище браузера не обязательно.
const theme = matchMedia('(prefers-color-scheme: dark)')
function applyTheme() {
  let choice
  try {
    choice = localStorage.getItem('teamboard.theme')
  } catch {
    // В закрытой вкладке могут быть недоступны даже настройки.
  }
  const dark = choice === 'dark' || (choice !== 'light' && theme.matches)
  const name = dark ? 'dark' : 'light'
  document.documentElement.dataset.theme = name
  const icon = '/icons/teamboard.svg#' + name
  document.querySelector('.brand img').src = icon
  document.querySelector('link[rel=icon]').href = icon
}
applyTheme()
theme.addEventListener('change', applyTheme)
window.addEventListener('storage', applyTheme)

const reasons = {
  denied: 'Вход отклонён. Запросите новый код.',
  expired: 'Срок действия кода истёк. Запросите новый код.',
  unavailable: 'Не удалось проверить вход. Попробуйте ещё раз.',
}

const notice = document.getElementById('login-error')
if (notice) {
  try {
    const reason = sessionStorage.getItem('tandem.loginError')
    sessionStorage.removeItem('tandem.loginError')
    if (Object.hasOwn(reasons, reason)) {
      notice.textContent = reasons[reason]
      notice.hidden = false
    }
  } catch {
    // Выбор способа входа доступен и без уведомления.
  }
}

const input = document.querySelector('input[type=text][name=user_code]')
input?.addEventListener('input', () => {
  const code = input.value.toUpperCase()
  input.value = /^[A-Z0-9]{5,8}$/.test(code) ? code.slice(0, 4) + '-' + code.slice(4) : code
  input.removeAttribute('aria-invalid')
  document.getElementById('code-error')?.setAttribute('hidden', '')
})

function restart(reason) {
  try {
    if (reason) sessionStorage.setItem('tandem.loginError', reason)
  } catch {
    // Даже без хранилища останавливаем опрос.
  }
  location.replace('/login')
}

// WEB-09. Следующий запрос начинается только после ответа на предыдущий.
const progress = document.querySelector('[data-interval]')
if (progress) {
  let delay = Math.max(1, Number(progress.dataset.interval)) * 1000
  async function poll() {
    try {
      const response = await fetch('/login/code/poll', {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      })
      if (response.status === 401 || response.status === 400) return restart()
      if (!response.ok) return restart('unavailable')
      const { status } = await response.json()
      if (status === 'success') return location.replace('/home')
      if (status === 'expired' || status === 'denied') return restart(status)
      if (status === 'slow_down') delay += 5000
      else if (status !== 'pending') return restart('unavailable')
      progress.textContent = 'Ждём подтверждения…'
    } catch {
      progress.textContent = 'Нет связи с сервером. Повторим проверку автоматически.'
    }
    setTimeout(poll, delay)
  }
  setTimeout(poll, delay)
}
