import { describe, expect, it } from 'vitest'
import { deliverClaimed, type ClaimedEvent, type DeliverDeps, type DoneArgs, type PostResult, type Target } from './deliver'

function ev(id: string, site: string, attempts = 1): ClaimedEvent {
  return {
    id: `00000000-0000-4000-8000-${id.padStart(12, '0')}`,
    type: 'item.changed',
    created_at: '2026-12-15T14:00:00.000Z',
    data: { sku: `S-${id}` },
    site_id: site,
    tenant_id: 't1',
    attempts,
  }
}

function harness(targets: Record<string, Target | Error>, answer: (url: string) => PostResult | Promise<PostResult>) {
  const done: DoneArgs[] = []
  const posts: Array<{ url: string; body: string }> = []
  let now = 0
  const deps: DeliverDeps = {
    target: async (site) => {
      const t = targets[site]
      if (t instanceof Error) throw t
      return t ?? { kind: 'gone' }
    },
    post: async (url, _secret, body) => {
      posts.push({ url, body })
      return answer(url)
    },
    done: async (a) => {
      done.push(a)
    },
    nowMs: () => now,
  }
  return { deps, done, posts, setNow: (n: number) => (now = n) }
}

const ok: PostResult = { ok: true, status: 204, error: null }

describe('deliverClaimed', () => {
  it('posts each ping once with the contract envelope and records it delivered', async () => {
    const h = harness({ a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' } }, () => ok)
    const sum = await deliverClaimed([ev('1', 'a'), ev('2', 'a')], h.deps, { concurrency: 4, deadlineMs: 1000 })
    expect(sum).toEqual({ claimed: 2, delivered: 2, retrying: 0, dropped: 0, skipped: 0 })
    expect(JSON.parse(h.posts[0].body)).toEqual({
      id: 'evt_00000000000040008000000000000001',
      type: 'item.changed',
      created_at: '2026-12-15T14:00:00.000Z',
      data: { sku: 'S-1' },
    })
    expect(h.done.every((d) => d.ok && !d.giveUp)).toBe(true)
  })

  it('gives up the pings of a site whose webhook is gone, retries one whose secret is missing', async () => {
    const h = harness({ gone: { kind: 'gone' }, nosecret: { kind: 'no_secret' } }, () => ok)
    const sum = await deliverClaimed([ev('1', 'gone'), ev('2', 'nosecret', 2)], h.deps, { concurrency: 2, deadlineMs: 1000 })
    expect(h.posts).toHaveLength(0)
    expect(sum.dropped).toBe(1)
    expect(sum.retrying).toBe(1)
    expect(h.done.find((d) => d.error === 'webhook_removed')?.giveUp).toBe(true)
    expect(h.done.find((d) => d.error === 'no_secret')).toMatchObject({ giveUp: false, retrySeconds: 300 })
  })

  it('a site that does not answer is tried once per run; its other pings wait without a request', async () => {
    const h = harness({ down: { kind: 'ok', url: 'https://down.example.com/h', secret: 's' } }, () => ({
      ok: false,
      status: null,
      error: 'timeout',
    }))
    const sum = await deliverClaimed([ev('1', 'down'), ev('2', 'down'), ev('3', 'down')], h.deps, {
      concurrency: 2,
      deadlineMs: 1000,
    })
    expect(h.posts).toHaveLength(1)
    expect(sum).toMatchObject({ retrying: 1, skipped: 2 })
    expect(h.done).toHaveLength(3)
    expect(h.done.filter((d) => d.error === 'site_down')).toHaveLength(2)
  })

  it('a site that answers an error keeps getting its other pings (an answer is not a dead site)', async () => {
    const h = harness({ a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' } }, () => ({
      ok: false,
      status: 500,
      error: 'http_500',
    }))
    const sum = await deliverClaimed([ev('1', 'a'), ev('2', 'a')], h.deps, { concurrency: 1, deadlineMs: 1000 })
    expect(h.posts).toHaveLength(2)
    expect(sum.retrying).toBe(2)
  })

  it('a slow site never holds up another site', async () => {
    let release: () => void = () => {}
    const slow = new Promise<PostResult>((r) => (release = () => r(ok)))
    const h = harness(
      {
        slow: { kind: 'ok', url: 'https://slow.example.com/h', secret: 's' },
        fast: { kind: 'ok', url: 'https://fast.example.com/h', secret: 's' },
      },
      (url) => (url.includes('slow') ? slow : ok),
    )
    const run = deliverClaimed([ev('1', 'slow'), ev('2', 'slow'), ev('3', 'fast'), ev('4', 'fast')], h.deps, {
      concurrency: 2,
      deadlineMs: 1000,
    })
    await new Promise((r) => setTimeout(r, 10))
    expect(h.done.filter((d) => d.ok)).toHaveLength(2) // both fast pings, while slow still waits
    release()
    expect(await run).toMatchObject({ delivered: 4 })
  })

  it('starts nothing after the deadline and puts the rest back for a minute', async () => {
    const h = harness({ a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' } }, () => {
      h.setNow(2000)
      return ok
    })
    const sum = await deliverClaimed([ev('1', 'a'), ev('2', 'a')], h.deps, { concurrency: 1, deadlineMs: 1000 })
    expect(h.posts).toHaveLength(1)
    expect(sum).toMatchObject({ delivered: 1, skipped: 1 })
    expect(h.done[1]).toMatchObject({ error: 'not_sent', retrySeconds: 60, giveUp: false })
  })

  it('a site that could not be read is retried, and every claimed ping is recorded once', async () => {
    const h = harness({ bad: new Error('db down'), a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' } }, () => ok)
    const list = [ev('1', 'bad'), ev('2', 'a'), ev('3', 'bad')]
    await deliverClaimed(list, h.deps, { concurrency: 3, deadlineMs: 1000 })
    expect(h.done.map((d) => d.id).sort()).toEqual(list.map((e) => e.id).sort())
    expect(h.done.filter((d) => d.error === 'target_read_failed')).toHaveLength(2)
  })

  it('a record that fails does not stop the run', async () => {
    const h = harness({ a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' } }, () => ok)
    let calls = 0
    h.deps.done = async () => {
      calls++
      throw new Error('rpc down')
    }
    const sum = await deliverClaimed([ev('1', 'a'), ev('2', 'a')], h.deps, { concurrency: 1, deadlineMs: 1000 })
    expect(calls).toBe(2)
    expect(sum.delivered).toBe(2)
  })
})
