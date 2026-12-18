#!/usr/bin/env node
/**
 * Admin > To-do from the command line (patches/0311-0312) — how the Claude
 * session reads Sol's to-do list at every resume and adds what it finds
 * should be done next. Items it adds are added_by_kind 'claude' and show
 * "Added by Claude" on /admin/todo.
 *
 *   node scripts/todos.mjs                     list what is still to do
 *   node scripts/todos.mjs list --all          everything (done / dropped too)
 *   node scripts/todos.mjs add "Title" [--notes "…"] [--area POS] [--priority high]
 *   node scripts/todos.mjs status <id or first 8> <open|planned|in_progress|done|dropped>
 *   node scripts/todos.mjs edit <id> [--title "…"] [--notes "…"] [--area "…"] [--priority …]
 * Quote any value with a space: --area "For Eddy".
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local
 * (the service role: the table has RLS on with no policy). Never prints a key.
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const envFile = resolve(root, '.env.local')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing (.env.local)')
  process.exit(1)
}

const PRIORITIES = ['urgent', 'high', 'normal', 'low']
const STATUSES = ['in_progress', 'planned', 'open', 'done', 'dropped']

async function rest(path, init = {}) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers ?? {}) },
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

function flag(args, name) {
  const i = args.indexOf(`--${name}`)
  if (i === -1) return null
  const v = args[i + 1]
  args.splice(i, 2)
  return v ?? ''
}

async function list(all) {
  const rows = await rest('admin_todos?select=id,title,notes,area,priority,status,added_by_kind,created_at,done_at&deleted_at=is.null&order=created_at.asc&limit=1000')
  const keep = rows.filter((r) => all || ['open', 'planned', 'in_progress'].includes(r.status))
  keep.sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || a.created_at.localeCompare(b.created_at))
  if (keep.length === 0) {
    console.log(all ? 'The to-do list is empty.' : 'Nothing left to do on the list.')
    return
  }
  for (const r of keep) {
    const by = r.added_by_kind === 'claude' ? ' [Claude]' : ''
    const area = r.area ? ` (${r.area})` : ''
    console.log(`${r.id.slice(0, 8)}  ${r.status.padEnd(11)} ${r.priority.padEnd(6)} ${r.title}${area}${by}  — ${r.created_at.slice(0, 10)}`)
    if (r.notes) for (const l of r.notes.split(/\r?\n/)) console.log(`          ${l}`)
  }
}

async function findId(prefix) {
  if (!/^[0-9a-f-]{4,36}$/i.test(prefix)) throw new Error('give the item id (or its first 8 characters)')
  const rows = await rest('admin_todos?select=id&deleted_at=is.null&limit=1000')
  const hits = rows.filter((r) => r.id.startsWith(prefix.toLowerCase()))
  if (hits.length !== 1) throw new Error(hits.length ? 'more than one item starts with that' : 'no item with that id')
  return hits[0].id
}

const [cmd = 'list', ...args] = process.argv.slice(2)
try {
  if (cmd === 'list') {
    await list(args.includes('--all'))
  } else if (cmd === 'add') {
    const notes = flag(args, 'notes')
    const area = flag(args, 'area')
    const priority = flag(args, 'priority') ?? 'normal'
    const title = args.join(' ').trim()
    if (!title || title.length > 200) throw new Error('a title of 1-200 characters')
    if (!PRIORITIES.includes(priority)) throw new Error(`priority: ${PRIORITIES.join(' | ')}`)
    const [row] = await rest('admin_todos', {
      method: 'POST',
      body: JSON.stringify({ title, notes: notes?.trim() || null, area: area?.trim() || null, priority, added_by_kind: 'claude' }),
    })
    console.log(`added ${row.id.slice(0, 8)}  ${row.title}`)
  } else if (cmd === 'status') {
    const [prefix, status] = args
    if (!STATUSES.includes(status)) throw new Error(`status: ${STATUSES.join(' | ')}`)
    const id = await findId(prefix)
    const [row] = await rest(`admin_todos?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
    console.log(`${row.id.slice(0, 8)}  ${row.status}  ${row.title}`)
  } else if (cmd === 'edit') {
    const patch = {}
    for (const f of ['title', 'notes', 'area', 'priority']) {
      const v = flag(args, f)
      if (v != null) patch[f] = v.trim() || null
    }
    if (patch.title === null || (patch.title && patch.title.length > 200)) throw new Error('a title of 1-200 characters')
    if ('priority' in patch && !PRIORITIES.includes(patch.priority)) throw new Error(`priority: ${PRIORITIES.join(' | ')}`)
    if (!Object.keys(patch).length) throw new Error('nothing to change')
    const id = await findId(args[0] ?? '')
    const [row] = await rest(`admin_todos?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) })
    console.log(`${row.id.slice(0, 8)}  ${row.title}${row.area ? ` (${row.area})` : ''}`)
  } else {
    throw new Error('commands: edit <id> [--title] [--notes] [--area] [--priority] | list [--all] | add "title" [--notes] [--area] [--priority] | status <id> <status>')
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
}
