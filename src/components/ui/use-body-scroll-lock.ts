'use client'

import { useEffect } from 'react'

/**
 * While a popup is open the page behind it does not scroll (Eddy,
 * 2026-12-04: scrolling a tall popup moved the page behind it and the
 * popup's top and bottom could not be reached). Popups stacked on each other
 * restore in reverse order: each puts back what it found.
 */
export function useBodyScrollLock(): void {
  useEffect(() => {
    const body = document.body
    const before = body.style.overflow
    body.style.overflow = 'hidden'
    return () => {
      body.style.overflow = before
    }
  }, [])
}
