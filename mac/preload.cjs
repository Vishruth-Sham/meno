/* eslint-disable @typescript-eslint/no-require-imports -- A sandboxed page of the app can load nothing else. */
/** What Meno's own page knows of the app it is in. That it is there at all says that there is one. */
const { contextBridge, ipcRenderer } = require('electron')
let note = null
ipcRenderer.on('note', (_, away) => note?.(away))
let chat = null, preview = null
ipcRenderer.on('chat', (_, id) => chat?.(id))
ipcRenderer.on('preview', (_, now) => preview?.(now))
if (location.protocol === 'http:') contextBridge.exposeInMainWorld('menoApp', {
  /** Calls it when a note is asked for with the key or the menu, also when that was before the page was there. */
  onNote: (fn) => { note = fn; if (fn) ipcRenderer.send('ready') },
  /** The same for a chat that was begun beside a PDF. */
  onChat: (fn) => { chat = fn; if (fn) ipcRenderer.send('ready') },
  /** Whether Meno answers in Preview, for Settings. */
  preview: {
    get: () => ipcRenderer.invoke('preview'),
    set: (on) => ipcRenderer.invoke('preview', on),
    permit: () => ipcRenderer.send('preview-permit'),
    onChange: (fn) => { preview = fn },
  },
  theme: (name) => ipcRenderer.send('theme', name),
})
