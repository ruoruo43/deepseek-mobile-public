import test from 'node:test'
import assert from 'node:assert/strict'
import { parseAccountBalance } from '../src/services/api/balance.ts'
import { requestDeadline } from '../src/services/api/deadline.ts'
import { readServerSentEvents } from '../src/services/api/sse.ts'
import { defaultTools, parseQuickTools } from '../src/services/quickTools.ts'
import { findHistoryHits, searchConversation } from '../src/services/chat/historySearch.ts'
import { appendBranch, getVisibleMessages, revealMessage } from '../src/services/chat/branches.ts'
import {
  toSessionSummary,
  type AssistantMessage,
  type Session,
} from '../src/services/chat/types.ts'

const original: Session = {
  id: 'chat',
  title: 'Test',
  createdAt: 1,
  updatedAt: 2,
  messages: [
    { role: 'user', id: 'q', createdAt: 1, content: '计划', files: [] },
    {
      role: 'assistant',
      id: 'a',
      createdAt: 2,
      status: 'done',
      prefix: false,
      model: null,
      bookmarked: true,
      blocks: [
        { type: 'thinking', thinking: 'internal' },
        { type: 'text', text: '查看 ABC-001 结果' },
        { type: 'text', text: 'template', isTemplate: true },
      ],
    },
  ],
}

test('bookmarks return the original answer from a sibling branch without copying hidden text', () => {
  const reply: AssistantMessage = {
    role: 'assistant',
    id: 'b',
    createdAt: 3,
    status: 'done',
    prefix: false,
    model: null,
    blocks: [{ type: 'text', text: '新版' }],
  }
  const current = appendBranch(original, 'q', [reply])
  assert.equal(toSessionSummary(current).hasBookmarks, true)
  assert.equal(findHistoryHits(current, 'internal', false).length, 0)
  assert.equal(findHistoryHits(current, 'template', false).length, 0)
  const [hit] = findHistoryHits(current, 'ａｂｃ-001', true)
  assert.equal(hit.messageId, 'a')
  assert.equal(hit.highlight, 'ABC-001')
  assert.equal(getVisibleMessages(current).at(-1)?.id, 'b')
  assert.equal(getVisibleMessages(revealMessage(current, hit.messageId)).at(-1)?.id, 'a')
  assert.equal(revealMessage(current, 'missing'), current)
  assert.equal(findHistoryHits(current, '新版', true).length, 0)
})

test('history lookup is cycle-safe and preserves legacy linear conversation order', () => {
  assert.deepEqual(
    getVisibleMessages(original).map((m) => m.id),
    ['q', 'a']
  )
  const cyclic = {
    ...original,
    rootMessageId: 'q',
    messages: original.messages.map((m) => ({ ...m, parentId: m.id })),
  }
  assert.equal(revealMessage(cyclic, 'q'), cyclic)
  assert.equal(toSessionSummary({ ...original, messages: [] }).hasBookmarks, false)
})

test('cancellation stops buffered events and releases the active reader', async () => {
  const controller = new AbortController()
  const input = new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(new TextEncoder().encode('data: first\n\ndata: second\n\n'))
    },
  })
  const events = readServerSentEvents(input, controller.signal)
  assert.equal((await events.next()).value?.data, 'first')
  controller.abort()
  await assert.rejects(events.next(), { name: 'AbortError' })
  assert.equal(input.locked, false)
})

test('SSE keeps split multibyte text and heartbeat bytes refresh the deadline', async () => {
  let refreshes = 0
  const bytes = new TextEncoder().encode(': ping\r\n\r\ndata: 中英\r\n\r\n')
  const input = new ReadableStream<Uint8Array>({
    start(stream) {
      for (const value of bytes) {
        stream.enqueue(Uint8Array.of(value))
      }
      stream.close()
    },
  })
  const events = []
  for await (const event of readServerSentEvents(input, undefined, () => refreshes++)) {
    events.push(event.data)
  }
  assert.deepEqual(events, ['中英'])
  assert.equal(refreshes, bytes.length)
})

test('an idle stream times out, an already cancelled request never waits for network data', async () => {
  const timeout = requestDeadline(undefined, 15)
  const input = new ReadableStream<Uint8Array>()
  await assert.rejects(readServerSentEvents(input, timeout.signal).next(), { name: 'TimeoutError' })
  assert.equal(input.locked, false)
  timeout.dispose()
  const parent = new AbortController()
  parent.abort()
  const cancelled = requestDeadline(parent.signal, 90000)
  await assert.rejects(readServerSentEvents(new ReadableStream(), cancelled.signal).next(), {
    name: 'AbortError',
  })
  cancelled.dispose()
})

test('preserves balance precision, account availability and currency and rejects malformed amounts', () => {
  const account = {
    is_available: false,
    balance_infos: [{ currency: 'CNY', total_balance: '0.0000' }],
  }
  assert.deepEqual(parseAccountBalance(account), {
    available: false,
    balances: [{ currency: 'CNY', total: '0.0000' }],
  })
  assert.equal(
    parseAccountBalance({ ...account, balance_infos: [{ currency: 'USD', total_balance: '12x' }] }),
    null
  )
  assert.equal(parseAccountBalance({ is_available: true }), null)
})

test('per-chat search matches visible messages in order and excludes hidden content', () => {
  const first = original.messages[0]
  const messages = [first, ...original.messages.slice(1)]
  assert.deepEqual(
    searchConversation(messages, 'ＡＢＣ').map((item) => item.messageId),
    ['a']
  )
  assert.equal(searchConversation(messages, 'internal').length, 0)
  assert.equal(searchConversation(messages, 'template').length, 0)
  assert.equal(searchConversation(messages, '   ').length, 0)
  assert.equal(searchConversation(messages, '计划')[0].role, 'user')
})

test('home tools preserve order and invalid saved values fall back to three unique actions', () => {
  const selection = ['ocr', 'translate', 'summary']
  assert.deepEqual(parseQuickTools(selection), selection)
  for (const value of [
    null,
    ['ocr'],
    ['ocr', 'ocr', 'summary'],
    ['unknown', 'translate', 'summary'],
  ]) {
    assert.deepEqual(parseQuickTools(value), defaultTools)
  }
})

test('search previews stop at the paragraph and identify the matching turn', () => {
  const question = {
    role: 'user',
    id: 'q2',
    content: '准备会议纪要',
    createdAt: 3,
    files: [],
  } as const
  const answer: AssistantMessage = {
    role: 'assistant',
    id: 'a2',
    createdAt: 4,
    status: 'done',
    prefix: false,
    model: null,
    blocks: [{ type: 'text', text: '第一项。预留缓冲时间。\n\n$2 \\times 3$' }],
  }
  const messages = [...original.messages, { ...question, files: [] }, answer]
  const [hit] = searchConversation(messages, '预留缓冲')
  assert.equal(hit.preview, '预留缓冲时间。')
  assert.equal(hit.turn, 2)
  assert.equal(searchConversation(messages, 'times')[0].preview, '2 × 3')
})
