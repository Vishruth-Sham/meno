/** The keys of the board. None of them does anything while something is being typed. */
import { copySelection, deleteSelection, duplicateSelection, fitAll, fitSelection, forgetCopied, groupSelection, nudge, pasteCopied, select, selectAll, setTool, startEditItem, ungroupSelection, zoomBy } from './actions.ts'
import { cancelGesture, finishGesture, hasGesture } from './pointer.ts'
import { getState, setState, type Tool } from './store.ts'

export const KEY_OF: Record<Tool, string> = { select: 'V', pen: 'P', shape: 'S', text: 'T', rect: 'R', ellipse: 'O', arrow: 'A', eraser: 'E', ask: 'Q' }
const TOOL_OF = Object.fromEntries(Object.entries(KEY_OF).map(([t, k]) => [k.toLowerCase(), t as Tool]))
const STEP: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/** With a chat beside it, the keys are for the side that was touched last. */
let elsewhere = false
export const onBoard = (): boolean => { if (elsewhere && !document.querySelector('.near')) elsewhere = false; return !elsewhere }
function pressed(e: KeyboardEvent): void {
  const at = document.activeElement
  if (!onBoard()) return
  if (e.isComposing || at?.closest('textarea, input, [contenteditable="true"]')) return
  const s = getState(), mod = e.metaKey || e.ctrlKey, key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  // A button that was reached with the keyboard is pressed with it.
  if ((key === ' ' || key === 'Enter') && at instanceof HTMLButtonElement) return
  const did = (fn: () => unknown) => { e.preventDefault(); fn() }
  if (key === 'Escape') {
    // With nothing to end here, it is for what is beside the board.
    if (cancelGesture()) e.preventDefault()
    else if (s.tool !== 'select') did(() => setTool('select'))
    else if (s.selection.length) did(() => select([], false))
    return
  }
  if (hasGesture()) return
  if (mod) {
    if (key === 'a') did(selectAll)
    // Words that are marked elsewhere on the screen are copied as words.
    else if ((key === 'c' || key === 'x') && !e.shiftKey && window.getSelection()?.isCollapsed !== false) { if (copySelection()) did(() => { if (key === 'x') deleteSelection() }) }
    else if (key === 'v') { if (pasteCopied()) e.preventDefault() }
    else if (key === 'd') did(duplicateSelection)
    else if (key === 'g') did(e.shiftKey ? ungroupSelection : groupSelection)
    else if (key === '=' || key === '+') did(() => zoomBy(1.2))
    else if (key === '-') did(() => zoomBy(1 / 1.2))
    else if (key === '0') did(() => zoomBy(1 / s.camera.zoom))
    return
  }
  if (e.altKey) return
  const step = STEP[key]
  if (e.shiftKey && e.code === 'Digit1') did(fitAll)
  else if (e.shiftKey && e.code === 'Digit2') did(fitSelection)
  else if (key === ' ') did(() => { if (!s.spaceHeld) setState({ spaceHeld: true }) })
  else if (key === 'Delete' || key === 'Backspace') did(deleteSelection)
  else if (key === '+' || key === '=') did(() => zoomBy(1.2))
  else if (key === '-' || key === '_') did(() => zoomBy(1 / 1.2))
  else if (step && s.selection.length) did(() => nudge(step[0] * (e.shiftKey ? 16 : 2), step[1] * (e.shiftKey ? 16 : 2)))
  else if (key === 'Enter' && s.selection.length === 1 && s.board.items[s.selection[0]!]?.kind === 'text') did(() => startEditItem(s.selection[0]!))
  else if (!e.shiftKey && TOOL_OF[key]) did(() => setTool(TOOL_OF[key]!))
}
export function listenForKeys(): () => void {
  const up = (e: KeyboardEvent) => { if (e.key === ' ') setState({ spaceHeld: false }) }
  // Whether a key is still down cannot be known once the window is left.
  const away = () => { finishGesture(); forgetCopied(); if (getState().spaceHeld) setState({ spaceHeld: false }) }
  // Two fingers on the tools or the reply would make the whole app bigger.
  const wheel = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault() }
  const touched = (e: PointerEvent) => { const t = e.target as Element, near = document.querySelector('.near'); if (t.closest?.('main')) elsewhere = !!near && !near.contains(t) }
  elsewhere = false
  window.addEventListener('pointerdown', touched, true)
  window.addEventListener('keydown', pressed)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', away)
  window.addEventListener('wheel', wheel, { passive: false })
  return () => { window.removeEventListener('pointerdown', touched, true); window.removeEventListener('keydown', pressed); window.removeEventListener('keyup', up); window.removeEventListener('blur', away); window.removeEventListener('wheel', wheel) }
}
