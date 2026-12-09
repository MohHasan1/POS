export function cashSetAsideFromEvening(change: number, eveningCash: number) {
  return Math.min(change, Math.max(0, eveningCash))
}

export function allocateCashForTomorrow(startingCash: number, tomorrowCash: number, morningCash: number, eveningCash: number | null) {
  const change = tomorrowCash - startingCash
  const fromEvening = eveningCash === null ? 0 : cashSetAsideFromEvening(change, eveningCash)
  const fromMorning = change - fromEvening

  return {
    change,
    morning: { adjustment: fromMorning, cashLeft: morningCash - fromMorning },
    evening: eveningCash === null ? null : { adjustment: fromEvening, cashLeft: eveningCash - fromEvening },
  }
}

export type CashForTomorrowAllocation = ReturnType<typeof allocateCashForTomorrow>
