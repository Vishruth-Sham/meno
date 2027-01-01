import { defineConfig } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** A headless Chromium that is only for tests, with an empty profile each time. Never the Chrome somebody uses. */
const kept = path.join(os.homedir(), 'Library/Caches/ms-playwright')
const shell = (fs.existsSync(kept) ? fs.readdirSync(kept) : []).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse()
  .flatMap((d) => fs.readdirSync(path.join(kept, d)).map((f) => path.join(kept, d, f, 'chrome-headless-shell'))).find((f) => fs.existsSync(f))

export default defineConfig({ testDir: 'tests/e2e', timeout: 40_000, fullyParallel: true, workers: 4, reporter: 'line', use: { viewport: { width: 1280, height: 860 }, launchOptions: { executablePath: shell } } })
