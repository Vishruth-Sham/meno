/** A drawing as it stands in a page: drawn from the same strokes, in the colours of the page, and never edited there. */
import type { Board } from '../../shared/board/types.ts'
import { env } from './actions.ts'
import { arrowLabelBox, arrowPoints, boundsOf, boundsOfMany, pad } from './geometry.ts'
import { textClass, textInlineStyle, textInnerHtml } from './measure.ts'
import { setUp } from './setup.ts'
import { itemSvg } from './svg.ts'
import { escapeHtml } from './textHtml.ts'

/** `free`: the page says no height for it, so it is as high as what is on it, within reason. */
export function still(into: HTMLElement, board: Board | null, free = false): void {
  setUp()
  into.replaceChildren()
  if (!board?.order.length) return
  const m = env.measurer
  const all = pad(boundsOfMany(board.order, board, m)!, 20)
  if (free) into.style.height = `${Math.round(Math.min(480, Math.max(112, all.h * Math.min(1, into.clientWidth / all.w))))}px`
  const scale = Math.min(1, into.clientWidth / all.w, into.clientHeight / all.h)
  let strokes = '', words = ''
  for (const id of board.order) {
    const it = board.items[id]!
    if (it.kind === 'text') words += `<div class="${textClass(it)}" style="left:${boundsOf(it, board, m).x}px;top:${it.at.y}px;${textInlineStyle(it)}">${textInnerHtml(it)}</div>`
    else strokes += itemSvg(it, board, m)
    const lb = it.kind === 'arrow' && it.label ? arrowLabelBox(it, arrowPoints(it, board, m), m) : null
    if (lb && it.kind === 'arrow') words += `<div class="wb-label" style="left:${lb.x}px;top:${lb.y}px">${escapeHtml(it.label!)}</div>`
  }
  const world = document.createElement('div')
  world.className = 'wb-world'
  world.style.transform = `translate(${(into.clientWidth - all.w * scale) / 2 - all.x * scale}px,${(into.clientHeight - all.h * scale) / 2 - all.y * scale}px) scale(${scale})`
  world.innerHTML = `<svg class="wb-vectors" width="1" height="1">${strokes}</svg><div class="wb-texts">${words}</div>`
  into.append(world)
}
