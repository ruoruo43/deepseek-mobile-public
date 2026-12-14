/** Persist stable identifiers only. Labels and prompts follow the current language. */
export const toolIds = ['summary', 'polish', 'explain', 'translate', 'minutes', 'ocr'] as const
export type QuickTool = (typeof toolIds)[number]
export const defaultTools: QuickTool[] = ['summary', 'polish', 'explain']

export const parseQuickTools = (value: unknown): QuickTool[] => {
  if (
    !Array.isArray(value) ||
    value.length !== defaultTools.length ||
    new Set(value).size !== value.length ||
    !value.every((id) => toolIds.includes(id))
  ) {
    return defaultTools
  }
  return value
}
