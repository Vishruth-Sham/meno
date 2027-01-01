type Rect = { x: number; y: number; w: number; h: number }
type Area = { x: number; y: number; width: number; height: number }
type Mark = { text: string; at?: { x: number; y: number }; back?: boolean; view: Rect; sheet?: Rect }
export const DOT: number, WIDE: number, TALLEST: number
export function dotAt(m: Mark, area: Area): Area
export function windowAt(m: Mark, area: Area, tall: number): Area & { grows: 'down' | 'up'; most?: number }
export function pageIn(title: string): number | null
