import type { Expense } from '@/payload-types'

export function affectsOperatingProfit(expense: Pick<Expense, 'stockPurchase' | 'recordType' | 'affectsProfit'>) {
  return !expense.stockPurchase && expense.recordType !== 'capital' && expense.affectsProfit !== false
}

export function paymentFunding(total: number, method: string | null | undefined, registerMinor?: number | null) {
  const register = registerMinor ?? (method === 'cash' ? total : 0)
  if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(register) ||
    register < 0 || register > total || (method !== 'cash' && register !== 0)) {
    throw new Error('Enter a valid register amount between zero and the payment total.')
  }
  const bank = method === 'bank' || method === 'bank_transfer' ? total : 0
  return { register, bank, outside: total - register - bank }
}

// Round cumulative shares so even one-cent payments reconcile exactly.
export function distributeRegister(amounts: number[], register: number) {
  const total = amounts.reduce((sum, amount) => sum + amount, 0)
  if (amounts.some((amount) => !Number.isSafeInteger(amount) || amount < 0)) {
    throw new Error('Enter valid payment amounts.')
  }
  paymentFunding(total, 'cash', register)
  let cumulative = 0
  let allocated = 0
  return amounts.map((amount) => {
    cumulative += amount
    const next = total ? Number((BigInt(cumulative) * BigInt(register) + BigInt(total) / 2n) / BigInt(total)) : 0
    const share = next - allocated
    allocated = next
    return share
  })
}
