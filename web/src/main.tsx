import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import '@fontsource-variable/inter'
import './base.css'
import './board.css'
import './sidebar.css'
import './cards.css'
import './columnDrag.css'
import './controls.css'
import './sheets.css'
import './task.css'

createRoot(document.getElementById('root')!).render(<App />)
