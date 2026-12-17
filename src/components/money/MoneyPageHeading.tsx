import type { ComponentProps } from 'react'

import { PageHeader } from '@/components/layout/PageHeader'
import type { Dictionary } from '@/lib/localization'

import { MoneyTabs } from './MoneyTabs'

export function MoneyPageHeading({ dictionary, ...header }: ComponentProps<typeof PageHeader> & { dictionary: Dictionary }) {
  return (
    <div className="space-y-5">
      <PageHeader {...header} />
      <MoneyTabs dictionary={dictionary} />
    </div>
  )
}
