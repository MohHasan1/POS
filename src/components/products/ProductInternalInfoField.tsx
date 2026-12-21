import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import { PRODUCT_INTERNAL_INFO_MAX_LENGTH } from '@/lib/pos-types'

export function ProductInternalInfoField({ id, dictionary, defaultValue }: {
  id: string
  dictionary: Dictionary
  defaultValue?: string | null
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{dictionary.productInternalInfo.field}</Label>
      <Input id={id} name="internalInfo" defaultValue={defaultValue ?? ''}
        maxLength={PRODUCT_INTERNAL_INFO_MAX_LENGTH} />
    </div>
  )
}
