import type { Message, Session } from './types.js'

export type HistoryHit = { messageId: string; preview: string; highlight?: string }

const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase()

function* searchableParts(message: Message) {
  if (message.role === 'user') {
    yield message.content
    for (const file of message.files) {
      yield file.name
    }
  } else if (message.stopReason !== 'refusal') {
    for (let i = message.blocks.length - 1; i >= 0; i--) {
      const block = message.blocks[i]
      if (block.type === 'text' && !block.isTemplate) {
        yield block.text
      }
    }
  }
}

/** 主列表和会话内查找共用一套可见内容及摘录规则。 */
const matchMessage = (
  message: Message,
  term: string,
  queryLength: number
): HistoryHit | undefined => {
  for (const part of searchableParts(message)) {
    if (!part.trim()) {
      continue
    }
    const index = !term ? 0 : normalize(part).indexOf(term)
    if (index < 0) {
      continue
    }
    const text = part.trim()
    // Prefer the matching sentence. Keep the next paragraph's code and formulas out of the excerpt.
    const leading = text.slice(Math.max(0, index - 18), index)
    const boundary = Math.max(
      leading.lastIndexOf('\n'),
      leading.lastIndexOf('。'),
      leading.lastIndexOf('！'),
      leading.lastIndexOf('？')
    )
    const start = index - leading.length + boundary + 1
    const newline = text.indexOf('\n', index + queryLength)
    const end = newline < 0 ? text.length : newline
    const excerpt = text
      .slice(start, Math.min(start + 90, end))
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\$([^$\n]*)\$/g, (_, formula: string) =>
        formula
          .replace(/\\times\b/g, '×')
          .replace(/\\div\b/g, '÷')
          .replace(/\\cdot\b/g, '·')
      )
      .replace(/\s+/g, ' ')
      .trim()
    const preview = (start > 0 && boundary < 0 ? '…' : '') + excerpt
    const match = text.slice(index, index + queryLength)
    const highlight = term && normalize(match) === term ? match.replace(/\s+/g, ' ') : undefined
    return { messageId: message.id, preview, highlight }
  }
  return undefined
}

export const searchConversation = (messages: Message[], query: string) => {
  const term = normalize(query)
  const length = query.trim().length
  const matches: (HistoryHit & { role: Message['role']; turn: number })[] = []
  let turn = 0
  if (!term) {
    return matches
  }
  for (const message of messages) {
    if (message.role === 'user') {
      turn++
    }
    const hit = matchMessage(message, term, length)
    if (hit) {
      matches.push({ ...hit, role: message.role, turn })
    }
  }
  return matches
}

/** 普通搜索每个会话只取最近一处命中。收藏列出全部已标记的回答。 */
export const findHistoryHits = (session: Session, query: string, savedOnly: boolean) => {
  const term = normalize(query)
  const matchSavedTitle = savedOnly && normalize(session.title).includes(term)
  const length = query.trim().length
  const hits: HistoryHit[] = []
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const message = session.messages[i]
    if (savedOnly && (message.role !== 'assistant' || !message.bookmarked)) {
      continue
    }
    const hit = matchMessage(message, matchSavedTitle ? '' : term, length)
    if (hit) {
      hits.push(hit)
      if (!savedOnly) {
        break
      }
    }
  }
  return hits
}
