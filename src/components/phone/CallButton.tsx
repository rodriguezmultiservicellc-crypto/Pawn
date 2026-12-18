'use client'

import { useEffect, useState } from 'react'
import { PhoneOutgoing } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { dialWithSoftphone, softphoneReady } from '@/lib/ringcentral/softphone'

/**
 * Click-to-call next to a phone number (patches/0324): calls it through the
 * RingCentral softphone. Draws NOTHING unless the softphone is on the page
 * (a store with the phone system, a person with 'customers.softphone'), so
 * it can sit next to any number.
 */
export function CallButton({ phone, className = '' }: { phone: string | null | undefined; className?: string }) {
  const { t } = useI18n()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    // The widget's frame appears a moment after RingCentral's script runs.
    let stop = false
    let tries = 0
    const check = () => {
      if (stop) return
      if (softphoneReady()) return setReady(true)
      if (++tries < 20) setTimeout(check, 500)
    }
    check()
    return () => {
      stop = true
    }
  }, [])

  const number = (phone ?? '').trim()
  if (!ready || !number) return null
  return (
    <button
      type="button"
      onClick={() => dialWithSoftphone(number)}
      title={t.phoneSystem.softphoneUi.call}
      aria-label={t.phoneSystem.softphoneUi.call}
      className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-blue hover:bg-blue/10 ${className}`}
    >
      <PhoneOutgoing size={15} weight="bold" />
    </button>
  )
}
