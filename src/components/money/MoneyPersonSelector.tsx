'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { type SubmitEvent, useMemo, useState, useTransition } from 'react'

import { createMoneyPersonAction } from '@/actions/money'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MoneyPerson } from '@/payload-types'

import { MoneyPersonCombobox } from './MoneyPersonCombobox'

export function MoneyPersonSelector({
  dictionary,
  idPrefix,
  label,
  optional,
  onClear,
  onValueChange,
  people,
  value,
}: {
  dictionary: Dictionary
  idPrefix: string
  label?: string
  optional?: boolean
  onClear?: () => void
  onValueChange: (person: MoneyPerson) => void
  people: MoneyPerson[]
  value: string
}) {
  const [createdPeople, setCreatedPeople] = useState<MoneyPerson[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const availablePeople = useMemo(() => {
    const byId = new Map(people.map((person) => [person.id, person]))
    for (const person of createdPeople) byId.set(person.id, person)
    return [...byId.values()].filter(({ active }) => active).sort((a, b) => a.name.localeCompare(b.name))
  }, [createdPeople, people])

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    const form = event.currentTarget
    const formData = new FormData(form)
    const name = String(formData.get('name') || '')
    const phone = String(formData.get('phone') || '')
    setError('')
    startTransition(async () => {
      const result = await createMoneyPersonAction({ name, phone: phone || undefined })
      if (!result.ok || !result.data) {
        setError(result.ok ? dictionary.genericError : result.error)
        return
      }
      notifySuccess(dictionary, 'personCreated')
      const person: MoneyPerson = {
        active: true,
        createdAt: new Date().toISOString(),
        id: result.data.id,
        name: result.data.name,
        phone: phone || null,
        updatedAt: new Date().toISOString(),
      }
      setCreatedPeople((current) => [...current.filter(({ id }) => id !== person.id), person])
      onValueChange(person)
      form.reset()
      setDialogOpen(false)
    })
  }

  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor={`${idPrefix}-person`}>{label ?? dictionary.person}{!optional && <span className="text-destructive">*</span>}</Label>
      <div className="flex gap-2">
        <MoneyPersonCombobox dictionary={dictionary} id={`${idPrefix}-person`} people={availablePeople} value={value}
          onChange={(person) => person ? onValueChange(person) : onClear?.()} />
        <Button type="button" variant="add" aria-label={dictionary.createPerson} onClick={() => setDialogOpen(true)}>
          <span className="hidden sm:inline">{dictionary.create}</span>
        </Button>
        {optional && value && onClear && <Button type="button" variant="destructive-subtle" onClick={onClear}>{dictionary.remove}</Button>}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{dictionary.createPerson}</DialogTitle>
            <DialogDescription>{dictionary.personFormDescription}</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submit}>
            <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-new-person-name`}>{dictionary.person} <span className="text-destructive">*</span></Label><Input id={`${idPrefix}-new-person-name`} name="name" required maxLength={160} /></div>
            <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-new-person-phone`}>{dictionary.phoneOptional}</Label><Input id={`${idPrefix}-new-person-phone`} name="phone" maxLength={40} /></div>
            {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive" role="alert">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="cancel" disabled={pending} onClick={() => setDialogOpen(false)}>{dictionary.cancel}</Button>
              <Button type="submit" variant="add" disabled={pending}>{pending ? dictionary.saving : dictionary.create}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
