import { describe, expect, it } from 'vitest'
import { deliverClaimed, type ClaimedEvent, type DeliverDeps, type DoneArgs, type PostResult, type Target } from './deliver'

function ev(id: string, site: string, attempts = 0): ClaimedEvent {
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

function harness(
  targets: Record<string, Target | Error>,
  answer: (url: string) => PostResult | Promise<PostResult>,
  more: Record<string, ClaimedEvent[][]> = {},
) {
  const done: DoneArgs[] = []
  const claims: string[] = []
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
    claimMore: async (site) => {
      claims.push(site)
      return more[site]?.shift() ?? []
    },
    nowMs: () => now,
  }
  return { deps, done, posts, claims, setNow: (n: number) => (now = n) }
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
    expect(h.done.every((d) => d.ok && !d.giveUp && d.tried === 'posted')).toBe(true)
  })

  it('gives up the pings of a site whose webhook is gone, retries one whose secret is missing', async () => {
    const h = harness({ gone: { kind: 'gone' }, nosecret: { kind: 'no_secret' } }, () => ok)
    const sum = await deliverClaimed([ev('1', 'gone'), ev('2', 'nosecret', 2)], h.deps, { concurrency: 2, deadlineMs: 1000 })
    expect(h.posts).toHaveLength(0)
    expect(sum.dropped).toBe(1)
    expect(sum.retrying).toBe(1)
    expect(h.done.find((d) => d.error === 'webhook_removed')?.giveUp).toBe(true)
    expect(h.done.find((d) => d.error === 'no_secret')).toMatchObject({ giveUp: false, retrySeconds: 900, tried: 'no' })
  })

  it('a site suspended for billing is never POSTed to: its pings wait an hour, not a try, never given up here', async () => {
    const h = harness(
      { sus: { kind: 'suspended' }, live: { kind: 'ok', url: 'https://live.example.com/h', secret: 's' } },
      () => ok,
    )
    const sum = await deliverClaimed([ev('1', 'sus'), ev('2', 'sus'), ev('3', 'live')], h.deps, { concurrency: 2, deadlineMs: 1000 })
    expect(h.posts.map((p) => p.url)).toEqual(['https://live.example.com/h'])
    expect(sum).toMatchObject({ delivered: 1, skipped: 2, dropped: 0 })
    const waits = h.done.filter((d) => d.error === 'site_suspended')
    expect(waits).toHaveLength(2)
    expect(waits.every((d) => !d.giveUp && d.retrySeconds === 3600 && d.tried === 'no' && !d.ok)).toBe(true)
    // A suspended site never drains.
    expect(h.claims).not.toContain('sus')
  })

  it('a site that does not answer is tried once per run; its other pings wait without a request', async () => {
    const h = harness({ down: { kind: 'ok', url: 'https://down.example.com/h', secret: 's' } }, () => ({
      ok: false,
      status: null,
      error: 'timeout',
    }))
    const sum = await deliverClaimed([ev('1', 'down', 2), ev('2', 'down'), ev('3', 'down')], h.deps, {
      concurrency: 2,
      deadlineMs: 1000,
    })
    expect(h.posts).toHaveLength(1)
    expect(sum).toMatchObject({ retrying: 1, skipped: 2 })
    expect(h.done).toHaveLength(3)
    // The skipped ones wait as long as the one that failed (its 3rd try: 15 min), and are not a try.
    expect(h.done[0]).toMatchObject({ error: 'timeout', retrySeconds: 900, tried: 'posted' })
    expect(h.done.filter((d) => d.error === 'site_down' && d.retrySeconds === 900 && d.tried === 'site_down')).toHaveLength(2)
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
    expect(h.done[1]).toMatchObject({ error: 'not_sent', retrySeconds: 60, giveUp: false, tried: 'no' })
  })

  it('a site that could not be read is retried, and every claimed ping is recorded once', async () => {
    const h = harness({ bad: new Error('db down'), a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' } }, () => ok)
    const list = [ev('1', 'bad'), ev('2', 'a'), ev('3', 'bad')]
    await deliverClaimed(list, h.deps, { concurrency: 3, deadlineMs: 1000 })
    expect(h.done.map((d) => d.id).sort()).toEqual(list.map((e) => e.id).sort())
    expect(h.done.filter((d) => d.error === 'target_read_failed')).toHaveLength(2)
  })

  it('a retry waits by the tries made, this one included', async () => {
    const h = harness({ a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' } }, () => ({
      ok: false,
      status: 500,
      error: 'http_500',
    }))
    await deliverClaimed([ev('1', 'a', 0), ev('2', 'a', 1)], h.deps, { concurrency: 1, deadlineMs: 1000 })
    expect(h.done.map((d) => [d.retrySeconds, d.tried])).toEqual([
      [60, 'posted'],
      [300, 'posted'],
    ])
  })

  it('a site that answers 2xx keeps draining its own pings while the run has time', async () => {
    const h = harness({ a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' } }, () => ok, {
      a: [[ev('3', 'a'), ev('4', 'a')], [ev('5', 'a')]],
    })
    const sum = await deliverClaimed([ev('1', 'a'), ev('2', 'a')], h.deps, { concurrency: 2, deadlineMs: 1000 })
    expect(sum).toMatchObject({ claimed: 5, delivered: 5 })
    expect(h.claims).toEqual(['a', 'a', 'a']) // the third answer was empty: done
  })

  it('drains only once no other site waits for a lane, and stops at an error or the deadline', async () => {
    const h = harness(
      {
        a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' },
        b: { kind: 'ok', url: 'https://b.example.com/h', secret: 's' },
        c: { kind: 'ok', url: 'https://c.example.com/h', secret: 's' },
      },
      (url) => (url.includes('//b.') ? { ok: false, status: 500, error: 'http_500' } : ok),
      { a: [[ev('9', 'a')], [ev('10', 'a')]], b: [[ev('11', 'b')]], c: [[ev('12', 'c')]] },
    )
    // One lane: a, then b, then c. a must not drain while b and c wait.
    const order: string[] = []
    const post = h.deps.post
    h.deps.post = async (url, secret, body) => {
      order.push(new URL(url).hostname[0])
      if (order.length === 4) h.setNow(5000) // past the deadline after c's drained ping
      return post(url, secret, body)
    }
    const sum = await deliverClaimed([ev('1', 'a'), ev('2', 'b'), ev('3', 'c')], h.deps, { concurrency: 1, deadlineMs: 1000 })
    expect(order).toEqual(['a', 'b', 'c', 'c'])
    expect(h.claims).toEqual(['c']) // a: others waited; b: failed; c: drained once, then the deadline
    expect(sum).toMatchObject({ claimed: 4, delivered: 3, retrying: 1 })
  })

  it('a claim that fails ends the drain quietly', async () => {
    const h = harness({ a: { kind: 'ok', url: 'https://a.example.com/h', secret: 's' } }, () => ok)
    h.deps.claimMore = async () => {
      throw new Error('rpc down')
    }
    const sum = await deliverClaimed([ev('1', 'a')], h.deps, { concurrency: 1, deadlineMs: 1000 })
    expect(sum).toMatchObject({ claimed: 1, delivered: 1 })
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
