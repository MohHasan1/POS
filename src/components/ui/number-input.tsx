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
      <NumberField.Group className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5">
        <NumberField.Decrement aria-label={decrementLabel} render={<Button variant="outline" size="icon" />}>
          <ChevronDown aria-hidden="true" />
        </NumberField.Decrement>
        <NumberField.Input render={<Input />} />
        <NumberField.Increment aria-label={incrementLabel} render={<Button variant="outline" size="icon" />}>
          <ChevronUp aria-hidden="true" />
        </NumberField.Increment>
      </NumberField.Group>
    </NumberField.Root>
  )
}
