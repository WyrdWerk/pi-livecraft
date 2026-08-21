import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { searchPiSessions } from '../server/pi-session-store.ts'

type Message = {
  timestamp: string
  role: 'user' | 'assistant'
  content: string
}

async function fixture(): Promise<{ directory: string; workspace: string }> {
  return {
    directory: await mkdtemp(join(tmpdir(), 'pi-search-')),
    workspace: await mkdtemp(join(tmpdir(), 'pi-workspace-')),
  }
}

test('full-text search matches recent session message content and excerpts it', async () => {
  const { directory, workspace } = await fixture()
  await writeSession(join(directory, 'a.jsonl'), workspace, 'a', [
    {
      timestamp: '2026-07-19T10:00:00.000Z',
      role: 'user',
      content: 'How do I deploy the pi-livecraft web UI?',
    },
    {
      timestamp: '2026-07-19T10:01:00.000Z',
      role: 'assistant',
      content: 'Restart the systemd service with systemctl restart pi-livecraft.',
    },
  ])
  await writeSession(join(directory, 'b.jsonl'), workspace, 'b', [
    { timestamp: '2026-07-19T09:00:00.000Z', role: 'user', content: 'Show me the todo list' },
  ])
  const results = await searchPiSessions(workspace, 'pi-livecraft', directory)
  assert.equal(results.length, 1)
  assert.equal(results[0].id, 'a')
  assert.equal(results[0].matchCount, 2)
  assert.ok(results[0].snippet.toLowerCase().includes('pi-livecraft'))
})

test('search is case-insensitive and returns nothing when the query is absent', async () => {
  const { directory, workspace } = await fixture()
  await writeSession(join(directory, 'a.jsonl'), workspace, 'a', [
    { timestamp: '2026-07-19T10:00:00.000Z', role: 'user', content: 'Some TEXT lives here' },
  ])
  assert.equal((await searchPiSessions(workspace, 'text', directory)).length, 1)
  assert.equal((await searchPiSessions(workspace, 'zzz-nope', directory)).length, 0)
  assert.equal((await searchPiSessions(workspace, '   ', directory)).length, 0)
})

async function writeSession(
  path: string,
  cwd: string,
  id: string,
  messages: Message[],
): Promise<void> {
  const header = JSON.stringify({
    type: 'session',
    version: 3,
    id,
    timestamp: '2026-07-19T09:00:00.000Z',
    cwd,
  })
  const info = JSON.stringify({ type: 'session_info', name: id })
  const lines = [
    header,
    info,
    ...messages.map((message) =>
      JSON.stringify({
        type: 'message',
        timestamp: message.timestamp,
        message: {
          role: message.role,
          content: message.content,
        },
      })
    ),
  ]
  await writeFile(path, lines.join('\n') + '\n')
}
