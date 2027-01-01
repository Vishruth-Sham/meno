/** They say themselves that what follows is a note: "note: call the bank". It is the one thing in the box that goes by how it is typed. */
const NOTE = /^\s*(?:(?:please )?(?:(?:can|could) you )?(?:make|take|save|keep|add|write)(?: me)? (?:this as )?an? (?:new |quick )?note(?: that says| saying)?|(?:new |quick )?note(?: to self)?)\s*[:\u2013\u2014-]\s*(\S[\s\S]*)$/i
/** The words to keep, or null when it is not typed that way. */
export const jotted = (text: string): string | null => NOTE.exec(text)?.[1]?.trim() || null
