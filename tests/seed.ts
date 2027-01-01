/** Fills an empty workspace with the made-up world: `tsx tests/seed.ts <folder>`. */
import { Files } from '../server/learn/files.ts'
import { Store } from '../server/store.ts'
import { world } from './world.ts'

const store = await Store.open(process.argv[2]!)
let clock = Date.now()
const now = () => clock
await world(store, new Files(store, now), now, (t) => { clock = t })
await store.close()
