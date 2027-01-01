import './zod.ts'
import '@fontsource-variable/source-sans-3/wght.css'
import '@fontsource-variable/source-serif-4/opsz.css'
import '@fontsource-variable/source-serif-4/opsz-italic.css'
import { createRoot } from 'react-dom/client'
import 'katex/contrib/copy-tex'
import { App } from './App.tsx'
import { Highlight } from './Highlight.tsx'
import './style.css'

// The keyboard's place is marked only while someone moves with Tab or the arrows. Arrows in a text move its cursor.
const root = document.documentElement
addEventListener('keydown', (e) => { if (e.key === 'Tab' || (e.key.startsWith('Arrow') && !(e.target as Element).closest?.('input, textarea, [contenteditable="true"]'))) root.dataset['keys'] = '' }, true)
addEventListener('pointerdown', () => { delete root.dataset['keys'] }, true)

createRoot(document.getElementById('root')!).render(window.menoBeside ? <Highlight /> : <App />)
