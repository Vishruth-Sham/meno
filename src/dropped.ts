/** Markdown files dropped on the window, with the folders they are in. */
const OURS = /\.(md|markdown|txt)$/i

const inside = (d: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> => new Promise((done, failed) => {
  const reader = d.createReader(), all: FileSystemEntry[] = []
  // It hands out at most a hundred at a time.
  const next = () => reader.readEntries((some) => { if (some.length) { all.push(...some); next() } else done(all) }, failed)
  next()
})
async function under(e: FileSystemEntry, dir = ''): Promise<{ path: string; text: string }[]> {
  if (e.name.startsWith('.')) return []
  if (e.isDirectory) return (await Promise.all((await inside(e as FileSystemDirectoryEntry)).sort((a, b) => a.name.localeCompare(b.name)).map((x) => under(x, `${dir}${e.name}/`)))).flat()
  if (!OURS.test(e.name)) return []
  const file = await new Promise<File>((done, failed) => (e as FileSystemFileEntry).file(done, failed))
  return [{ path: dir + e.name, text: await file.text() }]
}

/** `take` gets what can become pages, which may be nothing. `here`: where something else on the screen wants them instead, as they are. */
export function onDropped(take: (files: { path: string; text: string }[]) => void, here: () => ((files: File[]) => void) | null = () => null): () => void {
  const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  const over = (e: DragEvent) => { if (files(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy' } }
  const drop = (e: DragEvent) => {
    if (!files(e)) return
    e.preventDefault()
    e.stopPropagation()
    const mine = here()
    if (mine) { const all = [...e.dataTransfer!.items].flatMap((i) => (i.kind !== 'file' || i.webkitGetAsEntry()?.isDirectory ? [] : i.getAsFile() ?? [])); if (all.length) mine(all); return }
    // They can only be asked for while the event is being dealt with.
    const got = [...e.dataTransfer!.items].flatMap((i) => i.webkitGetAsEntry() ?? i.getAsFile() ?? [])
    void Promise.all(got.map(async (x) => (x instanceof File ? (OURS.test(x.name) ? [{ path: x.name, text: await x.text() }] : []) : under(x)))).then((all) => take(all.flat()), () => take([]))
  }
  window.addEventListener('dragover', over, true)
  window.addEventListener('drop', drop, true)
  return () => { window.removeEventListener('dragover', over, true); window.removeEventListener('drop', drop, true) }
}
