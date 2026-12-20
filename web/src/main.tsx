import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import '@fontsource-variable/onest'
import './base.css'
import './board.css'
import './sidebar.css'
import './cards.css'
import './columnDrag.css'
import './controls.css'
import './sheets.css'
import './task.css'
import './search.css'
import './columnSettings.css'
import './people.css'

const root = document.getElementById('root')!

// В WebKit программный фокус после клика тоже включает :focus-visible.
// В полях редактора различаем навигацию клавишами и ввод мышью или касанием.
root.addEventListener('keydown', (event) => {
  if (
    event.key === 'Tab' ||
    (event.target instanceof HTMLButtonElement && ['Enter', ' '].includes(event.key))
  )
    root.dataset.tabbing = ''
})
root.addEventListener('pointerdown', () => {
  delete root.dataset.tabbing
})

createRoot(root).render(<App />)
