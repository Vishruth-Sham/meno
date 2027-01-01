import { defineConfig } from '@playwright/test'

export default defineConfig({ testDir: 'tests/mac', timeout: 70_000, fullyParallel: true, workers: 3, reporter: 'line' })
