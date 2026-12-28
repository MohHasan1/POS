'use client'

import { notifySuccess, type SuccessNotice } from '@/components/ui/sonner'
import { Pencil, Search, Star, WalletCards } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { setDefaultEmployeeAction, setEmployeeActiveAction } from '@/actions/employees'
import { CompensationPlanBadge } from '@/components/employees/CompensationPlanBadge'
import { EmployeeForm } from '@/components/employees/EmployeeForm'
import { CompensationForm } from '@/components/employees/CompensationForm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableEmpty,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { Employee, Product } from '@/payload-types'

export function EmployeesManager({
  defaultEmployeeId,
  dictionary,
  employees,
  initialCompensationEmployeeId,
  market,
  products,
}: {
  defaultEmployeeId?: string
  dictionary: Dictionary
  employees: Employee[]
  initialCompensationEmployeeId?: string
  market: MarketProfile
  products: Product[]
}) {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Employee | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [compensationEditing, setCompensationEditing] = useState<Employee | null>(
    () => employees.find(({ id }) => id === initialCompensationEmployeeId) || null,
  )
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const query = search.trim().toLocaleLowerCase()
  const filtered = employees.filter((employee) =>
    [employee.name, employee.employeeCode, employee.role, employee.phone, employee.email]
      .filter(Boolean)
      .some((value) => value!.toLocaleLowerCase().includes(query)),
  )

  function openForm(employee: Employee | null) {
    setEditing(employee)
    setDialogOpen(true)
  }

  function closeCompensation() {
    setCompensationEditing(null)
    if (initialCompensationEmployeeId) router.replace('/employees', { scroll: false })
  }

  function run(notice: SuccessNotice, action: () => Promise<{ ok: boolean; error?: string }>) {
    setError('')
    startTransition(async () => {
      const result = await action()
      if (!result.ok) setError(result.error || 'Unable to update employee.')
      else {
        notifySuccess(dictionary, notice)
        router.refresh()
      }
    })
  }

  return (
    <section className="rounded-lg border bg-background">
      <div className="flex flex-col gap-3 border-b p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" />
          <Input
            aria-label={dictionary.search}
            className="pl-8"
            placeholder={dictionary.searchEmployees}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <Button variant="add" size="lg" onClick={() => openForm(null)}>
          {dictionary.addEmployee}
        </Button>
      </div>
      {error && <p className="border-b p-3 text-sm text-destructive" role="alert">{error}</p>}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{dictionary.employeeName}</TableHead>
            <TableHead>{dictionary.employeeCode}</TableHead>
            <TableHead>{dictionary.employeeRole}</TableHead>
            <TableHead>{dictionary.status}</TableHead>
            <TableHead>{dictionary.defaultEmployee}</TableHead>
            <TableHead>{dictionary.compensationPlan}</TableHead>
            <TableHead className="text-right">{dictionary.actions}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.map((employee) => {
            const isDefault = employee.id === defaultEmployeeId
            return (
              <TableRow key={employee.id}>
                <TableCell>
                  <p className="font-medium">{employee.name}</p>
                  <p className="text-xs text-muted-foreground">{employee.phone || employee.email || '—'}</p>
                </TableCell>
                <TableCell>{employee.employeeCode || '—'}</TableCell>
                <TableCell>{employee.role || '—'}</TableCell>
                <TableCell>
                  <Badge variant={employee.active ? 'secondary' : 'outline'}>
                    {employee.active ? dictionary.active : dictionary.inactive}
                  </Badge>
                </TableCell>
                <TableCell>
                  {isDefault ? <Badge><Star className="size-3" />{dictionary.defaultEmployee}</Badge> : '—'}
                </TableCell>
                <TableCell>
                  <CompensationPlanBadge
                    label={dictionary[`compensation_${employee.compensationType}`]}
                    type={employee.compensationType}
                  />
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openForm(employee)}>
                      <Pencil /> {dictionary.edit}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setCompensationEditing(employee)}>
                      <WalletCards /> {dictionary.setupPay}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending || !employee.active}
                      onClick={() => run('defaultEmployeeUpdated', () => setDefaultEmployeeAction(isDefault ? null : employee.id))}
                    >
                      <Star /> {isDefault ? dictionary.clearDefault : dictionary.setAsDefault}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => run('employeeUpdated', () => setEmployeeActiveAction(employee.id, !employee.active))}
                    >
                      {employee.active ? dictionary.deactivate : dictionary.activate}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
          {filtered.length === 0 && (
            <TableEmpty colSpan={7}>{dictionary.noEmployees}</TableEmpty>
          )}
        </TableBody>
      </Table>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>{editing ? dictionary.editEmployee : dictionary.addEmployee}</DialogTitle>
            <DialogDescription>{dictionary.employeeDescription}</DialogDescription>
          </DialogHeader>
          <EmployeeForm
            key={editing?.id || 'new'}
            dictionary={dictionary}
            employee={editing}
            onDone={() => setDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(compensationEditing)}
        onOpenChange={(open) => !open && closeCompensation()}
      >
        <DialogContent size="wide">
          <DialogHeader>
            <DialogTitle>{dictionary.setupCompensation}</DialogTitle>
            <DialogDescription>
              {compensationEditing?.name} · {dictionary.compensationDescription}
            </DialogDescription>
          </DialogHeader>
          {compensationEditing && (
            <CompensationForm
              dictionary={dictionary}
              employee={compensationEditing}
              market={market}
              onDone={closeCompensation}
              products={products}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
