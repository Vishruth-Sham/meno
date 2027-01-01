/** Who answers on a whiteboard, when that is not Meno itself. A persona is a text file of theirs. Each board has its own, or none. */
import { newId } from '../ids.ts'
import { MenoError } from '../errors.ts'
import { WHITEBOARD } from '../settings.ts'
import type { Store } from '../store.ts'
import type { Personas as Listed } from '../../shared/api.ts'

type Persona = { id: string; name: string; text: string }
/** `since`: when it was picked for the board. What was said there before was not said to it. */
export type On = Persona & { since: string }

export class Personas {
  constructor(private readonly store: Store, private readonly now: () => number) {}
  private all(): Persona[] { return this.store.setting<Persona[]>('personas') ?? [] }
  private keep(all: Persona[]): void { this.store.keepSetting('personas', all) }
  private changed(): void { this.store.tabs.all({ type: 'personas' }) }
  on(board: string): On | null {
    const at = this.store.setting<{ id: string; since: string }>(`persona:${board}`), p = at && this.all().find((x) => x.id === at.id)
    return p ? { ...p, since: at.since } : null
  }
  list(board: string): Listed { return { all: this.all().map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), on: this.on(board)?.id ?? null } }
  /** Picked again while it is on, nothing changes. Otherwise it begins afresh there. */
  async pick(board: string, id: string | null): Promise<Listed> {
    if (id && !this.all().some((p) => p.id === id)) throw new MenoError('NOT_FOUND', 'That persona is not here any more.')
    if ((this.on(board)?.id ?? null) !== id) { await this.store.change(() => this.store.keepSetting(`persona:${board}`, id && { id, since: new Date(this.now()).toISOString() })); this.changed() }
    return this.list(board)
  }
  /** A file under a name that is there already takes its place, on every board that has it. */
  async add(board: string, file: string, raw: string): Promise<Listed> {
    if (!/\.(md|markdown|txt)$/i.test(file)) throw new MenoError('BAD_REQUEST', 'A persona is a Markdown or text file.')
    const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim(), name = file.replace(/\.[^.]+$/, '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Persona'
    if (/[\0\uFFFD]/.test(text)) throw new MenoError('BAD_REQUEST', `The letters in ${file} cannot be read. Save it as plain text (UTF-8).`)
    if (!text) throw new MenoError('BAD_REQUEST', `There are no words in ${file}.`)
    if (text.length > WHITEBOARD.persona) throw new MenoError('BAD_REQUEST', `${file} is too long. A persona can have ${WHITEBOARD.persona.toLocaleString('en-US')} letters.`)
    let id = ''
    await this.store.change(() => {
      const all = this.all(), had = all.find((p) => p.name.toLowerCase() === name.toLowerCase())
      id = had?.id ?? newId('persona')
      this.keep([...all.filter((p) => p.id !== id), { id, name, text }])
    })
    this.changed()
    return this.pick(board, id)
  }
  /** Boards that had it are Meno's again. */
  async remove(id: string): Promise<void> { await this.store.change(() => this.keep(this.all().filter((p) => p.id !== id))); this.changed() }
}
