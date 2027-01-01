import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const columns = [
    ['cash_ledger', 'outside_minor', 'numeric'],
    ['cash_ledger', 'personal_withdrawal', 'integer'],
    ['cash_closings', 'physical_count', 'integer'],
    ['cash_closings', 'personal_withdrawal', 'integer'],
    ['expense_templates', 'affects_profit', 'integer'],
    ['expenses', 'register_minor', 'numeric'],
    ['expenses', 'affects_profit', 'integer'],
    ['expenses', 'correction_history', 'text'],
    ['money_payments', 'register_minor', 'numeric'],
    ['money_payments', 'correction_history', 'text'],
    ['stock_purchases', 'register_minor', 'numeric'],
  ]
  for (const [table, column, type] of columns) {
    const { rows } = await db.run(sql.raw(`PRAGMA table_info(${table});`))
    if (!rows.some(({ name }) => name === column)) {
      await db.run(sql.raw(`ALTER TABLE ${table} ADD COLUMN ${column} ${type};`))
    }
  }
}

export async function down(): Promise<void> {
  throw new Error('Keep this migration to preserve payment sources, expense classifications and closing records.')
}
