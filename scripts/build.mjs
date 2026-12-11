#!/usr/bin/env node
/**
 * `npm run build`: next build, with room for its type check.
 *
 * The type check of this project needs about 2.7 GB (2026-12-11), more than
 * Node's default limit on a machine with less than ~12 GB — the step died
 * with "JavaScript heap out of memory" although nothing was wrong with the
 * code. The limit must reach the worker that runs the check, and only
 * NODE_OPTIONS does (a flag on this process does not). A limit already set
 * by the machine (a build server's own) is left alone.
 */
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HEAP_MB = 6144
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const given = process.env.NODE_OPTIONS ?? ''
const NODE_OPTIONS = /max-old-space-size/.test(given) ? given : `${given} --max-old-space-size=${HEAP_MB}`.trim()

const result = spawnSync(process.execPath, [resolve(root, 'node_modules/next/dist/bin/next'), 'build', ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, NODE_OPTIONS },
})
process.exit(result.status ?? 1)
