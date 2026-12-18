import { describe, expect, it } from 'vitest'
import { callStatus, cleanVoiceInput, parseRetellEvent, retellSignatureFor, verifyRetellSignature } from './retell'

const KEY = 'key_test_123'
const NOW = 1_800_000_000_000

describe('verifyRetellSignature', () => {
  const body = '{"event":"call_ended"}'
  it('accepts Retell’s own format', () => {
    expect(verifyRetellSignature(body, KEY, retellSignatureFor(body, KEY, NOW), NOW + 1000)).toBe(true)
  })
  it('refuses another key, another body, a plain body HMAC and an old timestamp', () => {
    const good = retellSignatureFor(body, KEY, NOW)
    expect(verifyRetellSignature(body, 'other', good, NOW)).toBe(false)
    expect(verifyRetellSignature(body + ' ', KEY, good, NOW)).toBe(false)
    expect(verifyRetellSignature(body, KEY, 'deadbeef', NOW)).toBe(false)
    expect(verifyRetellSignature(body, KEY, good, NOW + 6 * 60 * 1000)).toBe(false)
    expect(verifyRetellSignature(body, '', good, NOW)).toBe(false)
  })
})

describe('parseRetellEvent', () => {
  const call = {
    call_id: 'call_abc123',
    agent_id: 'agent_xyz789',
    direction: 'inbound',
    from_number: '+18135550101',
    to_number: '+16565550100',
    start_timestamp: NOW,
    end_timestamp: NOW + 95_000,
    transcript: 'Agent: Eddy’s Jewelers…',
    disconnection_reason: 'user_hangup',
  }
  it('reads call_ended', () => {
    const r = parseRetellEvent({ event: 'call_ended', call }, new Date(NOW).toISOString())
    expect(r).toMatchObject({ event: 'call_ended', callId: 'call_abc123', status: 'completed', durationS: 95, message: null, analyzed: false })
  })
  it('reads the analysis on call_analyzed', () => {
    const r = parseRetellEvent(
      {
        event: 'call_analyzed',
        call: { ...call, call_analysis: { call_summary: 'Asked about sizing.', custom_analysis_data: { caller_name: 'Ana', message: 'Call back', escalated: true } } },
      },
      new Date(NOW).toISOString(),
    )
    expect(r).toMatchObject({ callerName: 'Ana', message: 'Call back', summary: 'Asked about sizing.', escalated: true, analyzed: true })
  })
  it('falls back to the summary when the agent kept no message', () => {
    const r = parseRetellEvent({ event: 'call_analyzed', call: { ...call, call_analysis: { call_summary: 'Hung up.' } } }, new Date(NOW).toISOString())
    expect(r?.message).toBe('Hung up.')
  })
  it('ignores other events and bodies without ids', () => {
    expect(parseRetellEvent({ event: 'call_started', call }, '')).toBeNull()
    expect(parseRetellEvent({ event: 'call_ended', call: { ...call, agent_id: '' } }, '')).toBeNull()
    expect(parseRetellEvent(null, '')).toBeNull()
  })
  it('a transfer counts as handed to a person', () => {
    expect(parseRetellEvent({ event: 'call_ended', call: { ...call, disconnection_reason: 'call_transfer' } }, '')?.escalated).toBe(true)
  })
})

describe('callStatus', () => {
  it('dial and connection failures are missed', () => {
    expect(callStatus('dial_no_answer')).toBe('missed')
    expect(callStatus('error_llm_websocket_open')).toBe('missed')
    expect(callStatus('agent_hangup')).toBe('completed')
    expect(callStatus(undefined)).toBe('completed')
  })
})

describe('cleanVoiceInput', () => {
  it('takes an agent id and a US number in any shape', () => {
    expect(cleanVoiceInput({ agentId: ' agent_abc123 ', number: '(813) 555-0100' })).toEqual({ ok: true, agentId: 'agent_abc123', number: '+18135550100', transferNumber: null })
    expect(cleanVoiceInput({ agentId: '', number: '' })).toEqual({ ok: true, agentId: null, number: null, transferNumber: null })
    expect(cleanVoiceInput({ agentId: 'agent_abc123', number: '+44 20 7946 0958' })).toEqual({ ok: true, agentId: 'agent_abc123', number: '+442079460958', transferNumber: null })
    expect(cleanVoiceInput({ agentId: '', number: '8135550100', transferNumber: '(813) 555-0199' })).toEqual({ ok: true, agentId: null, number: '+18135550100', transferNumber: '+18135550199' })
  })
  it('refuses junk', () => {
    expect(cleanVoiceInput({ agentId: 'a b', number: '' })).toEqual({ ok: false, error: 'bad_agent' })
    expect(cleanVoiceInput({ agentId: '', number: '123' })).toEqual({ ok: false, error: 'bad_number' })
    expect(cleanVoiceInput({ agentId: '', number: '', transferNumber: '12' })).toEqual({ ok: false, error: 'bad_transfer' })
  })
  it('never transfers to the AI number itself (a loop)', () => {
    expect(cleanVoiceInput({ agentId: '', number: '+18135550100', transferNumber: '813-555-0100' })).toEqual({ ok: false, error: 'transfer_is_ai' })
  })
})
