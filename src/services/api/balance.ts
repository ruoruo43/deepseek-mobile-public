export type AccountBalance = {
  available: boolean
  balances: { currency: 'CNY' | 'USD'; total: string }[]
}

export function parseAccountBalance(data: unknown): AccountBalance | null {
  if (
    !data ||
    typeof data !== 'object' ||
    !('is_available' in data) ||
    typeof data.is_available !== 'boolean' ||
    !('balance_infos' in data) ||
    !Array.isArray(data.balance_infos)
  ) {
    return null
  }
  const balances: AccountBalance['balances'] = []
  for (const info of data.balance_infos) {
    if (
      !info ||
      (info.currency !== 'CNY' && info.currency !== 'USD') ||
      typeof info.total_balance !== 'string' ||
      !/^-?\d+(\.\d+)?$/.test(info.total_balance)
    ) {
      return null
    }
    balances.push({ currency: info.currency, total: info.total_balance })
  }
  return balances.length ? { available: data.is_available, balances } : null
}
