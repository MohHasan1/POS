import type { Dictionary } from '@/lib/localization'

import { FundingChoice } from './FundingChoice'

export function ProfitChoice({ dictionary, value, onChange, help, fixed, disabled }: {
  dictionary: Dictionary
  value: boolean | null
  onChange: (value: boolean) => void
  help?: string
  fixed?: string
  disabled?: boolean
}) {
  const copy = dictionary.funding
  return (
    <FundingChoice dictionary={dictionary} label={copy.affectsProfit} required value={value}
      onChange={onChange} disabled={disabled} fixed={fixed} help={help ?? copy.profitHelp} />
  )
}
