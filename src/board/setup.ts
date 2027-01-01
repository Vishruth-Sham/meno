/** The styles and the hand of a board, once for the page. */
import { loadExcalifont } from './font/ranges.ts'
import { bumpFonts } from './measure.ts'
import { ITEM_CSS } from './styles.ts'

let done = false
export function setUp(): void {
  if (done) return
  done = true
  loadExcalifont()
  const style = document.createElement('style')
  style.textContent = ITEM_CSS
  document.head.append(style)
  // Words measured before the font was there are measured again.
  document.fonts.addEventListener('loadingdone', bumpFonts)
  void document.fonts.load("20px 'Excalifont'").then(bumpFonts, () => {})
}
