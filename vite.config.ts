import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { copyOf } from './server/prompts.ts'

// `npm run dev` makes one secret for both processes. In normal use the server itself serves the page with its secret.
const secret = process.env.MENO_SECRET ?? ''

// With the app goes a copy of every prompt, for when a file in prompts/ cannot be used. It is read before the old one is cleared away.
let copy = ''

export default defineConfig({
  plugins: [react(), { name: 'meno-secret', apply: 'serve', transformIndexHtml: (html) => html.replace('%MENO_SECRET%', secret) }, { name: 'meno-prompts', apply: 'build', buildStart() { copy = copyOf() }, generateBundle() { this.emitFile({ type: 'asset', fileName: 'prompts.json', source: copy }) } }],
  server: { host: '127.0.0.1', port: 5180, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:8790', changeOrigin: false } } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node', setupFiles: process.env.MENO_RECORD ? ['tests/record.ts'] : [] },
})
