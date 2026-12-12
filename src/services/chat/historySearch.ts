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

/** 普通搜索每个会话只取最近一处命中。收藏列出全部已标记的回答。 */
export const findHistoryHits = (session: Session, query: string, savedOnly: boolean) => {
  const term = normalize(query)
  const matchSavedTitle = savedOnly && normalize(session.title).includes(term)
  const hits: HistoryHit[] = []
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const message = session.messages[i]
    if (savedOnly && (message.role !== 'assistant' || !message.bookmarked)) {
      continue
    }
    for (const part of searchableParts(message)) {
      if (!part.trim()) {
        continue
      }
      const index = matchSavedTitle ? 0 : normalize(part).indexOf(term)
      if (index < 0) {
        continue
      }
      const text = part.trim()
      const start = Math.max(0, index - 5)
      const preview =
        (start ? '…' : '') +
        text
          .slice(start, start + 90)
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/\s+/g, ' ')
      const match = text.slice(index, index + query.trim().length)
      const highlight = term && normalize(match) === term ? match.replace(/\s+/g, ' ') : undefined
      hits.push({ messageId: message.id, preview, highlight })
      if (!savedOnly) {
        return hits
      }
      break
    }
  }
  return hits
}
