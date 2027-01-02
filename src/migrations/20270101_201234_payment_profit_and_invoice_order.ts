import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

import { invoiceHistoryOrder } from '../lib/invoice-number'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const columns = [
    ['invoices', 'history_order', 'text'],
    ['money_payments', 'affects_profit', 'integer'],
    ['money_payments', 'profit_expense_minor', 'numeric'],
  ]
  for (const [table, column, type] of columns) {
    const { rows } = await db.run(sql.raw(`PRAGMA table_info(${table});`))
    if (!rows.some(({ name }) => name === column)) {
      await db.run(sql.raw(`ALTER TABLE ${table} ADD COLUMN ${column} ${type};`))
    }
  }

  // Existing payments keep their original financial treatment.
  await db.run(sql`UPDATE money_payments SET affects_profit = 0, profit_expense_minor = 0
    WHERE direction = 'weOwe' AND affects_profit IS NULL;`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS invoices_history_order_idx ON invoices (history_order);`)
  for (;;) {
    const { rows } = await db.run(sql`SELECT id, invoice_number, issued_at, country_code, time_zone
      FROM invoices WHERE history_order IS NULL LIMIT 150;`)
    if (!rows.length) break
    const cases = rows.map((row) => sql`WHEN ${row.id} THEN ${invoiceHistoryOrder({
      issuedAt: String(row.issued_at),
      invoiceNumber: String(row.invoice_number),
      countryCode: String(row.country_code),
      timeZone: row.time_zone ? String(row.time_zone) : undefined,
    })}`)
    await db.run(sql`UPDATE invoices SET history_order = CASE id ${sql.join(cases, sql` `)} END
      WHERE id IN (${sql.join(rows.map((row) => sql`${row.id}`), sql`, `)});`)
  }
}

export async function down(): Promise<void> {
  throw new Error('Keep this migration to preserve payment classifications and invoice history.')
}
