"use client"

import { NumberField } from "@base-ui/react/number-field"
import { ChevronDown, ChevronUp } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function NumberInput({ incrementLabel, decrementLabel, ...props }: NumberField.Root.Props & {
  incrementLabel: string
  decrementLabel: string
}) {
  return (
    <NumberField.Root {...props}>
      <NumberField.Group className="relative">
        <NumberField.Input render={<Input className="pr-9" />} />
        <div className="absolute inset-y-0 right-0.5 flex w-7 flex-col justify-center">
          <NumberField.Increment
            aria-label={incrementLabel}
            render={<Button variant="ghost" size="icon-xs" className="h-3.5 w-full rounded-sm" />}
          >
            <ChevronUp aria-hidden="true" />
          </NumberField.Increment>
          <NumberField.Decrement
            aria-label={decrementLabel}
            render={<Button variant="ghost" size="icon-xs" className="h-3.5 w-full rounded-sm" />}
          >
            <ChevronDown aria-hidden="true" />
          </NumberField.Decrement>
        </div>
      </NumberField.Group>
    </NumberField.Root>
  )
}
