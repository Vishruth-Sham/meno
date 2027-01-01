/** Which model does what, where they picked another one than settings.ts has. A pick is kept in the notebook and counts from the next time something is asked. */
import { PARTS, SIZES, type Models, type Part } from '../shared/api.ts'
import type { Gateway } from './learn/gateway.ts'
import type { Cast } from './lessons/models.ts'
import type { Store } from './store.ts'
import { JOBS, MODELS, PICKS, type Size } from './settings.ts'

/** The name of a model, read off its id. */
export const called = (id: string): string => { const [, name = id, ...v] = id.split('-'); return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${v.join('.')}` }
const sizeOf = (model: string): Size => SIZES.find((s) => MODELS[s] === model) ?? 'mid'

export class Picks {
  /** `own`: who makes a lesson when nothing is picked. */
  constructor(private readonly store: Store, private readonly models: Gateway, private readonly own: () => Cast, /** Another one was picked for lessons. */ private readonly turned: () => Promise<void> = async () => {}) { for (const p of PARTS) this.tell(p) }
  private all(): Partial<Record<Part, Size>> { return this.store.setting<Partial<Record<Part, Size>>>('models') ?? {} }
  /** One from a Meno that knew other models is passed over. */
  private of(part: Part): Size | null { const s = this.all()[part]; return s && SIZES.includes(s) ? s : null }
  private tell(part: Part): void { this.models.pick(PICKS[part].jobs, this.of(part)) }
  /** Who makes a lesson that begins now. The final version goes with the writing. */
  cast(own = this.own()): Cast {
    const write = this.of('write'), review = this.of('review'), by = { ...own }
    if (write) { by.write = { ...own.write, model: MODELS[write] }; by.final = { ...own.final, model: MODELS[write] } }
    if (review) by.review = { ...own.review, model: MODELS[review] }
    else by.review = { ...own.review, model: this.reader(own) }
    return by
  }
  /** Who reviews when they picked nobody for it. Nobody reviews what they wrote themselves, so another one does when the usual one writes. */
  private reader(own: Cast): string { const write = this.of('write'); return write && own.review.model === MODELS[write] ? MODELS[write === 'big' ? 'mid' : 'big'] : own.review.model }
  private ownOf(part: Part): Size {
    const own = this.own()
    if (part === 'write') return sizeOf(own.write.model)
    return part === 'review' ? sizeOf(this.reader(own)) : JOBS[PICKS[part].jobs[0]!].size
  }
  list(): Models {
    return { all: SIZES.map((id) => ({ id, name: called(MODELS[id]) })), parts: PARTS.map((id) => { const own = this.ownOf(id); return { id, name: PICKS[id].name, own, now: this.of(id) ?? own } }) }
  }
  /** Its own model is no pick, so that it goes along when that one changes. */
  async pick(part: Part, to: Size): Promise<void> {
    const { [part]: _, ...rest } = this.all(), own = this.ownOf(part)
    await this.store.keepModels(to === own ? rest : { ...rest, [part]: to })
    this.tell(part)
    if (part === 'write' || part === 'review') await this.turned()
    this.store.tabs.all({ type: 'models' })
  }
}
