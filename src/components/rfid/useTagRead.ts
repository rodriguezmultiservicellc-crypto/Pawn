'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { LINK_SETTLE_MS, pickSingleTag, type SingleTag } from '@/lib/rfid/tags'

/**
 * Collects what a reader types (tag ID + Enter) into a plain text box, and
 * answers once the reads settle: exactly ONE tag, or why not (rule 71: a
 * second tag during a link saves nothing). Works with any reader that types
 * — the NFC helper, or a keyboard-mode UHF reader.
 */
export function useTagRead(onSettled: (result: SingleTag) => void) {
  const [value, setValue] = useState('')
  const reads = useRef<string[]>([])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settled = useRef(onSettled)
  useEffect(() => {
    settled.current = onSettled
  }, [onSettled])
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const reset = useCallback(() => {
    reads.current = []
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setValue('')
  }, [])

  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    // Never submit a surrounding form.
    e.preventDefault()
    const typed = e.currentTarget.value
    setValue('')
    if (!typed.trim()) return
    reads.current.push(typed)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const result = pickSingleTag(reads.current)
      reads.current = []
      timer.current = null
      settled.current(result)
    }, LINK_SETTLE_MS)
  }, [])

  return {
    inputProps: {
      value,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value),
      onKeyDown,
      autoComplete: 'off',
      spellCheck: false,
    },
    reset,
  }
}
