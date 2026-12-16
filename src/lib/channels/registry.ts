import type { ChannelAdapter, ChannelKind } from './types'

/**
 * The adapter of each channel kind. C1 has none: no Shopify or WooCommerce
 * call exists yet (C2 registers Shopify here, C3 WooCommerce). Until then the
 * outbox leaves a channel's work waiting (not a try) and no channel can be
 * connected. The fake adapter (fake-adapter.ts) is for tests only and is
 * never registered.
 */
export function adapterFor(kind: ChannelKind): ChannelAdapter | null {
  void kind
  return null
}
