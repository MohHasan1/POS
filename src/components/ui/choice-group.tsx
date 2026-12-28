'use client'

import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Check } from 'lucide-react'

import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function ChoiceGroup<Value extends string>({ label, value, options, onChange, disabled, required, className }: {
  label: string
  value: Value | null
  options: readonly { value: Value; label: string }[]
  onChange: (value: Value) => void
  disabled?: boolean
  required?: boolean
  className?: string
}) {
  return (
    <RadioGroup aria-label={label} value={value ?? ''} disabled={disabled} required={required}
      onValueChange={(selected) => {
        const option = options.find(({ value }) => value === selected)
        if (option) onChange(option.value)
      }}
      className={cn('flex flex-wrap gap-2', className)}>
      {options.map((option) => (
        <Radio.Root key={option.value} value={option.value}
          className={cn(buttonVariants({ variant: option.value === value ? 'default' : 'outline' }),
            'h-auto min-h-8 flex-1 cursor-pointer gap-1.5 py-1.5 text-center whitespace-normal data-disabled:cursor-not-allowed data-disabled:opacity-50')}>
          <Check className={cn('size-4', option.value !== value && 'invisible')} aria-hidden="true" />
          {option.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}
