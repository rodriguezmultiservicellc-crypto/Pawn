/** What "Request approval" did about the customer (see sendRepairQuote). */
export type RepairQuoteNotice =
  | { sent: 'sms' | 'email' | 'whatsapp' }
  | { notSent: string }
