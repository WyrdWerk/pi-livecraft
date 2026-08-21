import assert from 'node:assert/strict'
import test from 'node:test'
import { activeSessionMessages } from '../server/session-snapshot.ts'
import { messageTelemetry } from '../src/features/conversation/message-usage.ts'

const tpsData = {
  tps: 42.5,
  rateUsdPerMTokens: 1.77,
  timing: { ttftMs: 1200, totalMs: 2500, stallMs: 0, stallCount: 0 },
  tokens: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, total: 150 },
}

function assistantEntry(id: string, parentId: string | null): Record<string, unknown> {
  return {
    type: 'message',
    id,
    parentId,
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: 'reply' }],
      usage: { input: 10, output: 5, cacheRead: 0, cost: { total: 0.001 } },
    },
  }
}

test('attaches pi-tps telemetry to the turn final assistant message', () => {
  const entries = [
    { type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: 'hi' } },
    assistantEntry('a1', 'u1'),
    { type: 'custom', id: 't1', parentId: 'a1', customType: 'tps', data: tpsData },
  ]
  const messages = activeSessionMessages(entries as never, 't1')
  const assistant = messages.find((m) => m.role === 'assistant')
  assert.equal(messageTelemetry(assistant as never)?.tps, 42.5)
  assert.equal(messageTelemetry(assistant as never)?.timing.totalMs, 2500)
  assert.equal(messageTelemetry(assistant as never)?.rateUsdPerMTokens, 1.77)
})

test('does not leak telemetry from one turn into another', () => {
  const entries = [
    { type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: 'hi' } },
    assistantEntry('a1', 'u1'),
    { type: 'custom', id: 't1', parentId: 'a1', customType: 'tps', data: { ...tpsData, tps: 10 } },
    { type: 'message', id: 'u2', parentId: 't1', message: { role: 'user', content: 'again' } },
    assistantEntry('a2', 'u2'),
    { type: 'custom', id: 't2', parentId: 'a2', customType: 'tps', data: { ...tpsData, tps: 20 } },
  ]
  const messages = activeSessionMessages(entries as never, 't2')
  const assistants = messages.filter((m) => m.role === 'assistant')
  assert.equal(messageTelemetry(assistants[0] as never)?.tps, 10)
  assert.equal(messageTelemetry(assistants[1] as never)?.tps, 20)
})

test('returns null telemetry when no tps entry exists for a turn', () => {
  const entries = [
    { type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: 'hi' } },
    assistantEntry('a1', 'u1'),
  ]
  const messages = activeSessionMessages(entries as never, 'a1')
  const assistant = messages.find((m) => m.role === 'assistant')
  assert.equal(messageTelemetry(assistant as never), null)
})

test('tolerates partial telemetry with null tps and rate', () => {
  const entries = [
    { type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: 'hi' } },
    assistantEntry('a1', 'u1'),
    {
      type: 'custom',
      id: 't1',
      parentId: 'a1',
      customType: 'tps',
      data: { ...tpsData, tps: null, rateUsdPerMTokens: null },
    },
  ]
  const messages = activeSessionMessages(entries as never, 't1')
  const assistant = messages.find((m) => m.role === 'assistant')
  const t = messageTelemetry(assistant as never)
  assert.equal(t?.tps, null)
  assert.equal(t?.rateUsdPerMTokens, null)
  assert.equal(t?.timing.totalMs, 2500)
})
