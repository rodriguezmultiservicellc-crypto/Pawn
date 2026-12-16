import type { LookupAddress } from 'node:dns'
import { describe, expect, it } from 'vitest'
import { ADDRESS_REFUSED, LOOKUP_TIMEOUT, guardedLookup, postSignedWith, type ResolveAll } from './safe-post'

const fixed =
  (list: LookupAddress[], calls?: string[]): ResolveAll =>
  (host, cb) => {
    calls?.push(host)
    setImmediate(() => cb(null, list))
  }

function ask(lookup: ReturnType<typeof guardedLookup>, options: { all?: boolean; family?: number }) {
  return new Promise<{ err: NodeJS.ErrnoException | null; address: unknown; family?: number }>((resolve) =>
    lookup('hooks.example.com', options as never, ((err: NodeJS.ErrnoException | null, address: unknown, family?: number) =>
      resolve({ err, address, family })) as never),
  )
}

describe('guardedLookup', () => {
  it('answers the public addresses in the shape node asked for', async () => {
    const list = [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1::1', family: 6 },
    ]
    expect(await ask(guardedLookup(fixed(list)), { all: true })).toMatchObject({ err: null, address: list })
    expect(await ask(guardedLookup(fixed(list)), {})).toMatchObject({ err: null, address: '93.184.216.34', family: 4 })
    expect(await ask(guardedLookup(fixed(list)), { all: true, family: 6 })).toMatchObject({ address: [list[1]] })
  })

  it('refuses the name when ANY address is private (a public one beside it does not help)', async () => {
    for (const bad of ['10.0.0.5', '169.254.169.254', '::ffff:127.0.0.1', 'fd00::1', '::127.0.0.1', '2002:a00:1::']) {
      const r = await ask(guardedLookup(fixed([{ address: '93.184.216.34', family: 4 }, { address: bad, family: bad.includes(':') ? 6 : 4 }])), {
        all: true,
      })
      expect(r.err?.code, bad).toBe(ADDRESS_REFUSED)
    }
  })

  it('gives up a lookup that does not answer', async () => {
    const never: ResolveAll = () => {}
    const r = await ask(guardedLookup(never, 20), { all: true })
    expect(r.err?.code).toBe(LOOKUP_TIMEOUT)
  })

  it('passes a resolver error on', async () => {
    const failing: ResolveAll = (_h, cb) => cb(Object.assign(new Error('nope'), { code: 'ENOTFOUND' }), [])
    expect((await ask(guardedLookup(failing), {})).err?.code).toBe('ENOTFOUND')
  })
})

describe('postSignedWith', () => {
  it('checks the address WHEN IT CONNECTS: the request asks our lookup, and a private answer is refused', async () => {
    const calls: string[] = []
    const r = await postSignedWith('https://hooks.example.com/sol', 'whsec_x', '{}', {
      lookup: guardedLookup(fixed([{ address: '127.0.0.1', family: 4 }], calls)),
    })
    expect(calls).toEqual(['hooks.example.com'])
    expect(r).toEqual({ ok: false, status: null, error: 'address_refused' })
  })

  it('a name whose lookup hangs ends as a timeout', async () => {
    const r = await postSignedWith('https://hooks.example.com/sol', 'whsec_x', '{}', {
      lookup: guardedLookup(() => {}, 20),
    })
    expect(r).toEqual({ ok: false, status: null, error: 'timeout' })
  })

  it('refuses a typed private IP address (node does not look those up) and anything but https', async () => {
    for (const url of ['https://127.0.0.1/h', 'https://[::1]/h', 'https://169.254.169.254/latest', 'http://hooks.example.com/h', 'junk']) {
      const r = await postSignedWith(url, 'whsec_x', '{}', {
        lookup: () => {
          throw new Error('must not look up')
        },
      })
      expect(r.error, url).toBe('address_refused')
    }
  })
})
