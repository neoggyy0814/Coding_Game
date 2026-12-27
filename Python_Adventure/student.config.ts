import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: 'feasibility/tests', testMatch: 'student.check.ts', timeout: 240_000, workers: 2, reporter: [['list']],
  use: { baseURL: process.env.SITE, viewport: { width: 1440, height: 900 } },
  projects: [{ name: 'chrome', use: { channel: 'chrome' } }, { name: 'edge', use: { channel: 'msedge' } }] });
