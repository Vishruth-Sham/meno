/** Where the dot and the small window go on the screen. Everything is counted from the top left, as macOS tells it to the helper and Electron takes it. */
export const DOT = 44, WIDE = 390, TALLEST = 560
const GAP = 14

const inside = (r, a) => ({ ...r, x: Math.round(Math.min(Math.max(r.x, a.x), a.x + a.width - r.width)), y: Math.round(Math.min(Math.max(r.y, a.y), a.y + a.height - r.height)) })

/** Beside the end of the highlight, level with its line, on the side where no highlighted words are. */
export const dotAt = (m, area) => inside({ x: m.back ? m.at.x - DOT - 4 : m.at.x + 4, y: m.at.y - DOT / 2, width: DOT, height: DOT }, area)

/** Beside the page when there is room, right before left. Otherwise under the highlight, or over it, so that it can still be read. `tall`: how tall it is now. */
export function windowAt(m, area, tall) {
  const height = Math.min(tall, TALLEST, area.height - 2 * GAP), size = { width: WIDE, height }, at = m.at ?? { x: m.view.x + m.view.w / 2, y: m.view.y + m.view.h / 3 }, page = m.sheet ?? m.view
  // Room for a tall one is kept from the start, so that it does not move while the answer grows.
  const y = Math.min(at.y - 40, area.y + area.height - GAP - Math.min(TALLEST, area.height - 2 * GAP))
  const right = page.x + page.w + GAP, left = page.x - GAP - WIDE
  if (right + WIDE + GAP <= area.x + area.width) return { ...inside({ ...size, x: right, y }, area), grows: 'down' }
  if (left >= area.x + GAP) return { ...inside({ ...size, x: left, y }, area), grows: 'down' }
  // How many lines are highlighted is not known, only how long it is. That much stays free.
  const lines = Math.min(12, Math.ceil(m.text.length / 70)) * 22, x = at.x - WIDE / 2
  const under = { from: at.y + (m.back ? lines : 0) + 24, to: area.y + area.height - GAP }, over = { from: area.y + GAP, to: at.y - (m.back ? 0 : lines) - 24 }
  const down = under.to - under.from >= Math.min(360, over.to - over.from), room = down ? under : over, most = Math.max(200, Math.min(TALLEST, room.to - room.from)), h = Math.min(height, most)
  return { ...inside({ width: WIDE, height: h, x, y: down ? room.from : room.to - h }, area), grows: down ? 'down' : 'up', most }
}
/** The page that the window of Preview says it is at, such as “Notes.pdf – Page 4 of 18”, in whatever language. From 0. */
export function pageIn(title) { const m = /(\d+)\D+(\d+)\D*$/.exec(title.replace(/^.*\.pdf/i, '')); return m && +m[1] >= 1 && +m[1] <= +m[2] ? +m[1] - 1 : null }
