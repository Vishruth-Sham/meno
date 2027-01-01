const Icon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
export const Plus = ({ size = 16 }: { size?: number }) => <Icon size={size} d="M8 3.5v9M3.5 8h9" />
export const NewPage = ({ size }: { size?: number }) => <Icon size={size} d="M3 2.5v11M6 4.5h7M6 8h5M6 11.5h7" />
export const NewBoard = ({ size }: { size?: number }) => <Icon size={size} d="M2.5 11.5C4 6 6.500 3 7.500 4.200S5.500 11 7.300 11.700 11 5.500 13.500 5" />
export const Folder = () => <Icon d="M2.500 12.500v-9h4l1.500 2h5.500v7z" />
export const More = () => <Icon size={16} d="M3.500 8h.01M8 8h.01M12.500 8h.01" />
export const Turn = () => <Icon size={12} d="M6 3.500L10.500 8 6 12.500" />
export const Down = () => <Icon size={14} d="M4 6l4 4 4-4" />
export const ToPage = () => <Icon d="M9.500 3.500L5 8l4.500 4.500" />
export const Find = ({ size }: { size?: number }) => <Icon size={size} d="M7 2.500a4.500 4.500 0 1 0 0 9a4.500 4.500 0 1 0 0-9zM10.300 10.300L13.500 13.500" />
export const Bin = ({ size }: { size?: number }) => <Icon size={size} d="M3 4.5h10M6.500 4.500V3h3v1.500M4.200 4.500l.6 8.500h6.400l.6-8.500M6.800 7v3.500M9.200 7v3.500" />
export const Back = () => <Icon d="M6 5H10a3 3 0 0 1 0 6H5M6 5L8 3M6 5L8 7" />
export const Mic = () => <Icon size={20} d="M8 2.200a2 2 0 0 0-2 2v3.600a2 2 0 0 0 4 0V4.200a2 2 0 0 0-2-2zM3.800 7.600a4.200 4.200 0 0 0 8.400 0M8 11.800v2.200" />
/** Drawn with the same loose pen as the mark: one stroke up, and a head that is not quite even. */
const Arrow = () => (
  <svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9.300 16C10.600 12.500 10.700 8.500 10 4.300 8.800 6.500 7 8.400 4.900 9.600M10 4.300C11.300 6.300 13.200 8 15.400 8.900" /></svg>
)
const Halt = () => (
  <svg width="22" height="22" viewBox="0 0 20 20" fill="currentColor" stroke="currentColor" strokeWidth="1.900" strokeLinejoin="round" aria-hidden="true"><path d="M6.500 6.600C8.800 6.100 11.300 6.200 13.500 6.500 13.900 8.900 13.900 11.300 13.500 13.500 11.200 13.900 8.700 13.900 6.400 13.500 6.100 11.200 6.100 8.900 6.500 6.600Z" /></svg>
)
/** The button in every box they ask in. Quiet until there is something to send. `onStop` is there while Meno replies, and it stops that. */
export const Go = ({ ready, off, onStop }: { ready: boolean; /** There is nothing to send. */ off?: boolean; onStop: (() => void) | null }) => (onStop && !ready
  ? <button key="stop" type="button" className="go ready" aria-label="Stop" title="Stop" onClick={onStop}><Halt /></button>
  : <button key="send" type="submit" className={`go${ready ? ' ready' : ''}`} aria-label="Send" title="Send" disabled={off}><Arrow /></button>)
export const Tick = () => <Icon size={14} d="M3 8.500l3.200 3.200L13 4.500" />
/** An outline: numbered rows. */
export const Listed = ({ size = 16 }: { size?: number }) => <Icon size={size} d="M2.800 4h.01M2.800 8h.01M2.800 12h.01M6 4h7.500M6 8h7.500M6 12h7.500" />
/** Out of this window, to Meno's own. */
export const Outward = () => <Icon size={16} d="M9 3h4v4M13 3L7.500 8.500M11.500 9.500V13H3V4.500h3.500" />
export const Paper = () => <Icon size={16} d="M4 2.500h5l3 3v8H4zM9 2.500v3h3" />
export const Gear = ({ size }: { size?: number }) => <Icon size={size} d="M6.80 3.66L6.85 2.01L9.15 2.01L9.20 3.66L10.22 4.08L11.42 2.95L13.05 4.58L11.92 5.78L12.34 6.80L13.99 6.85L13.99 9.15L12.34 9.20L11.92 10.22L13.05 11.42L11.42 13.05L10.22 11.92L9.20 12.34L9.15 13.99L6.85 13.99L6.80 12.34L5.78 11.92L4.58 13.05L2.95 11.42L4.08 10.22L3.66 9.20L2.01 9.15L2.01 6.85L3.66 6.80L4.08 5.78L2.95 4.58L4.58 2.95L5.78 4.08zM8 6a2 2 0 1 0 0 4a2 2 0 1 0 0-4z" />
/** Who answers. */
export const Person = () => <Icon size={16} d="M8 2.500a2.700 2.700 0 1 0 0 5.400a2.700 2.700 0 1 0 0-5.400zM2.800 13.500c.4-2.500 2.400-3.900 5.200-3.900s4.800 1.400 5.200 3.900" />
export const Lines = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h9" /></svg>
)
export const Close = ({ size }: { size?: number }) => <Icon size={size} d="M4 4l8 8M12 4l-8 8" />
/** To the whole width. */
export const Wide = ({ size }: { size?: number }) => <Icon size={size} d="M9.500 3H13v3.500M13 3L9 7M6.500 13H3V9.500M3 13l4-4" />
export const Bubble = ({ size }: { size?: number }) => <Icon size={size} d="M2.500 3.500h11v7.500h-6.500l-3 2.500v-2.500h-1.500z" />
export const MapSheet = ({ size }: { size?: number }) => <Icon size={size} d="M2.500 4.200l3.700-1.700 3.600 1.700 3.700-1.700v9.300l-3.700 1.700-3.600-1.700-3.700 1.700zM6.200 2.500v9.300M9.800 4.200v9.300" />
export const Book = ({ size }: { size?: number }) => <Icon size={size} d="M8 4.500C6.500 3.400 4.500 3.200 2.500 3.500v8.500c2-.3 4-.1 5.500 1 1.500-1.100 3.500-1.300 5.500-1V3.500c-2-.3-4-.1-5.500 1zM8 4.500V13" />
/** A sheet with a tick, for Practice. */
export const Ticked = ({ size }: { size?: number }) => <Icon size={size} d="M13.500 7.500v5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h6.500M5.500 7.500l2.500 2.500 5.500-6.500" />
