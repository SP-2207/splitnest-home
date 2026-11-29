export type GroupKind = 'Trip' | 'Household'
export type SplitMethod = 'equal' | 'amount' | 'percentage'

export interface Member {
  id: string
  name: string
  archived?: boolean
}

export interface Expense {
  id: string
  title: string
  date: string
  currency: string
  amountMinor: number
  paidBy: string
  shares: Record<string, number>
  splitMethod: SplitMethod
  splitPercentages?: Record<string, number>
}

export type SettlementMethod = 'Cash' | 'Bank transfer' | 'Card' | 'Digital wallet' | 'Other'

export interface Settlement {
  id: string
  date: string
  currency: string
  amountMinor: number
  paidBy: string
  paidTo: string
  method: SettlementMethod
}

export interface Group {
  id: string
  name: string
  kind: GroupKind
  members: Member[]
  expenses: Expense[]
  settlements: Settlement[]
}

export interface Transfer {
  currency: string
  from: Member
  to: Member
  amountMinor: number
}

export interface MemberBreakdown {
  member: Member
  paidMinor: number
  shareMinor: number
  settlementAdjustmentMinor: number
  balanceMinor: number
}

export const CURRENCY_OPTIONS = [
  'USD', 'CAD', 'EUR', 'GBP', 'AUD', 'NZD', 'JPY', 'INR', 'LKR', 'CHF', 'SGD',
  'HKD', 'CNY', 'KRW', 'BRL', 'MXN', 'KWD', 'BHD',
]

export const SETTLEMENT_METHOD_OPTIONS: SettlementMethod[] = [
  'Cash', 'Bank transfer', 'Card', 'Digital wallet', 'Other',
]

function isSettlementMethod(value: unknown): value is SettlementMethod {
  return typeof value === 'string' && SETTLEMENT_METHOD_OPTIONS.some((method) => method === value)
}

const LEGACY_STORAGE_KEY = 'splitnest-groups-v1'
export const STORAGE_KEY = 'splitnest-groups-v2'
export const SHARED_IDS_KEY = 'splitnest-shared-spaces-v1'
export const MEMBER_SELECTIONS_KEY = 'splitnest-member-selections-v1'

export function createId() {
  return crypto.randomUUID()
}

export function getCurrencyDigits(currency: string) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).resolvedOptions().maximumFractionDigits ?? 2
}

export function formatMoney(amountMinor: number, currency: string) {
  const divisor = 10 ** getCurrencyDigits(currency)
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(amountMinor / divisor)
}

export function formatMoneyInput(amountMinor: number, currency: string) {
  const digits = getCurrencyDigits(currency)
  const amount = amountMinor / (10 ** digits)
  return digits === 0 ? String(amount) : amount.toFixed(digits).replace(/\.?0+$/, '')
}

export function parseMoneyToMinorUnits(value: string, currency: string) {
  const digits = getCurrencyDigits(currency)
  const pattern = digits === 0
    ? /^(\d+)$/
    : new RegExp(`^(?:(\\d+)(?:\\.(\\d{0,${digits}}))?|\\.(\\d{1,${digits}}))$`)
  const match = value.trim().match(pattern)
  if (!match) return null
  const whole = Number(match[1] ?? 0)
  const fraction = (match[2] ?? match[3] ?? '').padEnd(digits, '0')
  return whole * (10 ** digits) + Number(fraction || 0)
}

export function parsePercentage(value: string) {
  const match = value.trim().match(/^(?:(\d+)(?:\.(\d{0,2}))?|\.(\d{1,2}))$/)
  if (!match) return null
  return Number(match[1] ?? 0) * 100 + Number((match[2] ?? match[3] ?? '').padEnd(2, '0'))
}

export function buildShares(
  amountMinor: number,
  currency: string,
  memberIds: string[],
  method: SplitMethod,
  values: Record<string, string>,
) {
  if (memberIds.length === 0) throw new Error('Choose at least one person to split this expense with.')

  if (method === 'equal') {
    const base = Math.floor(amountMinor / memberIds.length)
    let remainder = amountMinor - base * memberIds.length
    const shares = Object.fromEntries(memberIds.map((id) => {
      const share = base + (remainder > 0 ? 1 : 0)
      remainder -= remainder > 0 ? 1 : 0
      return [id, share]
    }))
    return { shares, splitPercentages: undefined }
  }

  if (method === 'amount') {
    const parsed = memberIds.map((id) => ({
      id,
      amount: parseMoneyToMinorUnits(values[id] || '0', currency),
    }))
    if (parsed.some(({ amount }) => amount === null)) {
      throw new Error('Enter a valid amount for each selected person.')
    }
    const shares = Object.fromEntries(parsed.map(({ id, amount }) => [id, amount ?? 0]))
    const splitTotal = Object.values(shares).reduce((sum, share) => sum + share, 0)
    if (splitTotal !== amountMinor) {
      throw new Error(`Custom amounts must add up to ${formatMoney(amountMinor, currency)}. Your amounts add up to ${formatMoney(splitTotal, currency)}.`)
    }
    return { shares, splitPercentages: undefined }
  }

  const parsedPercentages = memberIds.map((id) => ({
    id,
    percentage: parsePercentage(values[id] || '0'),
  }))
  if (parsedPercentages.some(({ percentage }) => percentage === null)) {
    throw new Error('Enter a valid percentage for each selected person.')
  }
  const splitPercentages = Object.fromEntries(parsedPercentages.map(({ id, percentage }) => [id, percentage ?? 0]))
  const percentageTotal = Object.values(splitPercentages).reduce((sum, percentage) => sum + percentage, 0)
  if (percentageTotal !== 10000) {
    throw new Error(`Percentages must add up to 100%. Your percentages add up to ${(percentageTotal / 100).toFixed(2)}%.`)
  }

  const remainders: { id: string; remainder: number }[] = []
  const shares: Record<string, number> = {}
  let assigned = 0
  for (const id of memberIds) {
    const numerator = amountMinor * splitPercentages[id]
    shares[id] = Math.floor(numerator / 10000)
    assigned += shares[id]
    remainders.push({ id, remainder: numerator % 10000 })
  }
  remainders.sort((a, b) => b.remainder - a.remainder)
  for (let index = 0; index < amountMinor - assigned; index += 1) {
    const target = remainders[index % remainders.length]
    if (target) shares[target.id] += 1
  }
  return { shares, splitPercentages }
}

export function getBalances(group: Group) {
  const balances: Record<string, Record<string, number>> = {}
  for (const expense of group.expenses) {
    balances[expense.currency] ??= {}
    const currencyBalances = balances[expense.currency]
    currencyBalances[expense.paidBy] = (currencyBalances[expense.paidBy] ?? 0) + expense.amountMinor
    for (const [memberId, share] of Object.entries(expense.shares)) {
      currencyBalances[memberId] = (currencyBalances[memberId] ?? 0) - share
    }
  }
  for (const settlement of group.settlements) {
    balances[settlement.currency] ??= {}
    const currencyBalances = balances[settlement.currency]
    currencyBalances[settlement.paidBy] = (currencyBalances[settlement.paidBy] ?? 0) + settlement.amountMinor
    currencyBalances[settlement.paidTo] = (currencyBalances[settlement.paidTo] ?? 0) - settlement.amountMinor
  }
  return balances
}

export function getGroupTotals(group: Group) {
  const totals: Record<string, number> = {}
  for (const expense of group.expenses) {
    totals[expense.currency] = (totals[expense.currency] ?? 0) + expense.amountMinor
  }
  return totals
}

export function getTransfers(group: Group): Transfer[] {
  const balances = getBalances(group)
  const membersById = new Map(group.members.map((member) => [member.id, member]))
  const transfers: Transfer[] = []

  for (const [currency, currencyBalances] of Object.entries(balances)) {
    const debtors = group.members
      .map((member) => ({ member, amount: -(currencyBalances[member.id] ?? 0) }))
      .filter((entry) => entry.amount > 0)
      .sort((a, b) => b.amount - a.amount)
    const creditors = group.members
      .map((member) => ({ member, amount: currencyBalances[member.id] ?? 0 }))
      .filter((entry) => entry.amount > 0)
      .sort((a, b) => b.amount - a.amount)
    let debtorIndex = 0
    let creditorIndex = 0

    while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
      const debtor = debtors[debtorIndex]
      const creditor = creditors[creditorIndex]
      const amountMinor = Math.min(debtor.amount, creditor.amount)
      const from = membersById.get(debtor.member.id)
      const to = membersById.get(creditor.member.id)
      if (from && to) transfers.push({ currency, from, to, amountMinor })
      debtor.amount -= amountMinor
      creditor.amount -= amountMinor
      if (debtor.amount === 0) debtorIndex += 1
      if (creditor.amount === 0) creditorIndex += 1
    }
  }

  return transfers
}

export function getMemberBreakdowns(group: Group, currency: string): MemberBreakdown[] {
  return group.members.map((member) => {
    let paidMinor = 0
    let shareMinor = 0
    let settlementAdjustmentMinor = 0
    for (const expense of group.expenses) {
      if (expense.currency !== currency) continue
      if (expense.paidBy === member.id) paidMinor += expense.amountMinor
      shareMinor += expense.shares[member.id] ?? 0
    }
    for (const settlement of group.settlements) {
      if (settlement.currency !== currency) continue
      if (settlement.paidBy === member.id) settlementAdjustmentMinor += settlement.amountMinor
      if (settlement.paidTo === member.id) settlementAdjustmentMinor -= settlement.amountMinor
    }
    return {
      member,
      paidMinor,
      shareMinor,
      settlementAdjustmentMinor,
      balanceMinor: paidMinor - shareMinor + settlementAdjustmentMinor,
    }
  })
}

export function normalizeGroup(value: unknown): Group {
  if (!value || typeof value !== 'object') throw new Error('Invalid shared space data.')
  const raw = value as Partial<Group> & {
    members?: unknown[]
    expenses?: Array<Partial<Expense> & { amountCents?: number }>
    settlements?: unknown[]
  }
  if (typeof raw.id !== 'string' || typeof raw.name !== 'string' || (raw.kind !== 'Trip' && raw.kind !== 'Household')) {
    throw new Error('Invalid shared space data.')
  }
  const members = (raw.members ?? []).map((value) => {
    const member = value as Partial<Member>
    if (typeof member.id !== 'string' || typeof member.name !== 'string') throw new Error('Invalid space member data.')
    return { id: member.id, name: member.name, archived: member.archived === true }
  })
  const expenses = (raw.expenses ?? []).map((value) => {
    if (!value || typeof value !== 'object') throw new Error('Invalid expense data.')
    const expense = value as Partial<Expense> & { amountCents?: number }
    if (
      typeof expense.id !== 'string'
      || typeof expense.title !== 'string'
      || typeof expense.date !== 'string'
      || typeof expense.paidBy !== 'string'
      || !expense.shares
    ) {
      throw new Error('Invalid expense data.')
    }
    return {
      id: expense.id,
      title: expense.title,
      date: expense.date,
      currency: expense.currency ?? 'USD',
      amountMinor: expense.amountMinor ?? expense.amountCents ?? 0,
      paidBy: expense.paidBy,
      shares: expense.shares,
      splitMethod: expense.splitMethod ?? 'amount',
      ...(expense.splitPercentages ? { splitPercentages: expense.splitPercentages } : {}),
    }
  })
  const settlements = (raw.settlements ?? []).map((value) => {
    if (!value || typeof value !== 'object') throw new Error('Invalid payment data.')
    const settlement = value as Partial<Settlement>
    if (
      typeof settlement.id !== 'string'
      || typeof settlement.date !== 'string'
      || typeof settlement.currency !== 'string'
      || typeof settlement.amountMinor !== 'number'
      || !Number.isSafeInteger(settlement.amountMinor)
      || settlement.amountMinor <= 0
      || typeof settlement.paidBy !== 'string'
      || typeof settlement.paidTo !== 'string'
      || settlement.paidBy === settlement.paidTo
      || !isSettlementMethod(settlement.method)
    ) {
      throw new Error('Invalid payment data.')
    }
    return {
      id: settlement.id,
      date: settlement.date,
      currency: settlement.currency,
      amountMinor: settlement.amountMinor,
      paidBy: settlement.paidBy,
      paidTo: settlement.paidTo,
      method: settlement.method,
    }
  })
  return { id: raw.id, name: raw.name, kind: raw.kind, members, expenses, settlements }
}

export function loadGroups(): Group[] {
  try {
    const current = localStorage.getItem(STORAGE_KEY)
    const legacy = current === null ? localStorage.getItem(LEGACY_STORAGE_KEY) : null
    const saved = current ?? legacy
    if (!saved) return []
    const parsed: unknown = JSON.parse(saved)
    if (!Array.isArray(parsed)) throw new Error('Saved spaces are not a list.')
    const groups = parsed.map(normalizeGroup)
    if (current === null) localStorage.setItem(STORAGE_KEY, JSON.stringify(groups))
    return groups
  } catch (error) {
    console.error('Could not load saved spaces.', error)
    return []
  }
}

export function loadSharedIds() {
  try {
    const saved = localStorage.getItem(SHARED_IDS_KEY)
    if (!saved) return []
    const parsed: unknown = JSON.parse(saved)
    if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== 'string')) {
      throw new Error('Saved shared space IDs are invalid.')
    }
    return parsed
  } catch (error) {
    console.error('Could not load shared spaces.', error)
    return []
  }
}

export function loadMemberSelections() {
  try {
    const saved = localStorage.getItem(MEMBER_SELECTIONS_KEY)
    if (!saved) return {}
    const parsed: unknown = JSON.parse(saved)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Saved member selections are invalid.')
    }
    return parsed as Record<string, string>
  } catch (error) {
    console.error('Could not load saved member selections.', error)
    return {}
  }
}
