'use client'

/**
 * The product name for the page footer, which lives in the ROOT layout
 * (outside the staff providers). The staff layout renders
 * <ProductNameSetter name=…> with productNameFor(the shop's modules); every
 * other page keeps APP_NAME.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { APP_NAME } from '@/lib/app-version'

let current = APP_NAME
const listeners = new Set<() => void>()

function setName(name: string) {
  if (name === current) return
  current = name
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function useProductName(): string {
  return useSyncExternalStore(subscribe, () => current, () => APP_NAME)
}

export function ProductNameSetter({ name }: { name: string }) {
  useEffect(() => {
    setName(name)
    return () => setName(APP_NAME)
  }, [name])
  return null
}
