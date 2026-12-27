import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { maxStockPieces } from '@/lib/stock'

export function StockThresholdField({ label, value, onChange, className }: {
  label: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <Label className="grid gap-1.5">
      {label}
      <Input className={className} type="number" min={0} max={maxStockPieces} step={1}
        value={value} onChange={(event) => onChange(event.target.value)} />
    </Label>
  )
}
