import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`stock_purchase_revisions\` (
    \`id\` text PRIMARY KEY NOT NULL,
    \`purchase_id\` text NOT NULL,
    \`before\` text NOT NULL,
    \`after\` text NOT NULL,
    \`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    \`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY (\`purchase_id\`) REFERENCES \`stock_purchases\`(\`id\`) ON UPDATE no action ON DELETE set null
 );
  `)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_purchase_revisions_purchase_idx\` ON \`stock_purchase_revisions\` (\`purchase_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_purchase_revisions_updated_at_idx\` ON \`stock_purchase_revisions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_purchase_revisions_created_at_idx\` ON \`stock_purchase_revisions\` (\`created_at\`);`)
  if (!(await db.run(sql`PRAGMA table_info(expenses);`)).rows.some(({ name }) => name === 'stock_purchase_id')) {
    await db.run(sql`ALTER TABLE \`expenses\` ADD \`stock_purchase_id\` text REFERENCES stock_purchases(id);`)
  }
  if (!(await db.run(sql`PRAGMA table_info(expenses);`)).rows.some(({ name }) => name === 'exclude_from_cash')) {
    await db.run(sql`ALTER TABLE \`expenses\` ADD \`exclude_from_cash\` integer;`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`expenses_stock_purchase_idx\` ON \`expenses\` (\`stock_purchase_id\`);`)
  if (!(await db.run(sql`PRAGMA table_info(money_additions);`)).rows.some(({ name }) => name === 'stock_purchase_id')) {
    await db.run(sql`ALTER TABLE \`money_additions\` ADD \`stock_purchase_id\` text REFERENCES stock_purchases(id);`)
  }
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`money_additions_stock_purchase_idx\` ON \`money_additions\` (\`stock_purchase_id\`);`)
  if (!(await db.run(sql`PRAGMA table_info(money_payments);`)).rows.some(({ name }) => name === 'stock_purchase_id')) {
    await db.run(sql`ALTER TABLE \`money_payments\` ADD \`stock_purchase_id\` text REFERENCES stock_purchases(id);`)
  }
  if (!(await db.run(sql`PRAGMA table_info(money_payments);`)).rows.some(({ name }) => name === 'exclude_from_cash')) {
    await db.run(sql`ALTER TABLE \`money_payments\` ADD \`exclude_from_cash\` integer;`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`money_payments_stock_purchase_idx\` ON \`money_payments\` (\`stock_purchase_id\`);`)
  if (!(await db.run(sql`PRAGMA table_info(stock_purchases_items);`)).rows.some(({ name }) => name === 'charge_minor')) {
    await db.run(sql`ALTER TABLE \`stock_purchases_items\` ADD \`charge_minor\` numeric;`)
  }
  if (!(await db.run(sql`PRAGMA table_info(stock_purchases);`)).rows.some(({ name }) => name === 'exclude_from_cash')) {
    await db.run(sql`ALTER TABLE \`stock_purchases\` ADD \`exclude_from_cash\` integer;`)
  }
  if (!(await db.run(sql`PRAGMA table_info(stock_movements);`)).rows.some(({ name }) => name === 'purchase_item_id')) {
    await db.run(sql`ALTER TABLE \`stock_movements\` ADD \`purchase_item_id\` text;`)
  }
  if (!(await db.run(sql`PRAGMA table_info(invoice_cost_overrides);`)).rows.some(({ name }) => name === 'from_purchase_correction')) {
    await db.run(sql`ALTER TABLE \`invoice_cost_overrides\` ADD \`from_purchase_correction\` integer;`)
  }
  if (!(await db.run(sql`PRAGMA table_info(payload_locked_documents_rels);`)).rows.some(({ name }) => name === 'stock_purchase_revisions_id')) {
    await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`stock_purchase_revisions_id\` text REFERENCES stock_purchase_revisions(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_stock_purchase_revisions_i_idx\` ON \`payload_locked_documents_rels\` (\`stock_purchase_revisions_id\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM stock_purchase_revisions
    UNION ALL SELECT 1 FROM money_additions WHERE stock_purchase_id IS NOT NULL
    UNION ALL SELECT 1 FROM money_payments WHERE stock_purchase_id IS NOT NULL OR exclude_from_cash = 1
    UNION ALL SELECT 1 FROM stock_purchases WHERE exclude_from_cash = 1
    UNION ALL SELECT 1 FROM stock_movements WHERE purchase_item_id IS NOT NULL
    UNION ALL SELECT 1 FROM expenses WHERE stock_purchase_id IS NOT NULL OR exclude_from_cash = 1
    UNION ALL SELECT 1 FROM stock_purchases_items WHERE charge_minor > 0
    UNION ALL SELECT 1 FROM invoice_cost_overrides WHERE from_purchase_correction = 1 LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve purchase links, costs and payments.')
  await db.run(sql`DROP INDEX IF EXISTS payload_locked_documents_rels_stock_purchase_revisions_i_idx;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN stock_purchase_revisions_id;`)
  await db.run(sql`DROP TABLE stock_purchase_revisions;`)
  await db.run(sql`DROP INDEX IF EXISTS expenses_stock_purchase_idx;`)
  await db.run(sql`DROP INDEX IF EXISTS money_additions_stock_purchase_idx;`)
  await db.run(sql`DROP INDEX IF EXISTS money_payments_stock_purchase_idx;`)
  await db.run(sql`ALTER TABLE expenses DROP COLUMN stock_purchase_id;`)
  await db.run(sql`ALTER TABLE expenses DROP COLUMN exclude_from_cash;`)
  await db.run(sql`ALTER TABLE money_additions DROP COLUMN stock_purchase_id;`)
  await db.run(sql`ALTER TABLE money_payments DROP COLUMN stock_purchase_id;`)
  await db.run(sql`ALTER TABLE money_payments DROP COLUMN exclude_from_cash;`)
  await db.run(sql`ALTER TABLE stock_purchases_items DROP COLUMN charge_minor;`)
  await db.run(sql`ALTER TABLE stock_purchases DROP COLUMN exclude_from_cash;`)
  await db.run(sql`ALTER TABLE stock_movements DROP COLUMN purchase_item_id;`)
  await db.run(sql`ALTER TABLE invoice_cost_overrides DROP COLUMN from_purchase_correction;`)
}
