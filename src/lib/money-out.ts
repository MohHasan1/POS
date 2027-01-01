export function emptyMoneyOut() {
  return {
    totalMinor: 0,
    registerMinor: 0,
    bankMinor: 0,
    outsideMinor: 0,
    otherFundsMinor: 0,
    profitExpensesMinor: 0,
    otherExpensesMinor: 0,
    recordPaymentsMinor: 0,
    purchasesMinor: 0,
    payrollMinor: 0,
    refundsMinor: 0,
    withdrawalsMinor: 0,
    otherMinor: 0,
    cashToBankMinor: 0,
    bankToCashMinor: 0,
    heldByOwnerMinor: 0,
  }
}

export type MoneyOut = ReturnType<typeof emptyMoneyOut>
