import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`money_additions\` (
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`idempotency_key\` text NOT NULL,
  	\`account_id\` text NOT NULL,
  	\`entry_date\` text NOT NULL,
  	\`description\` text NOT NULL,
  	\`amount_minor\` numeric NOT NULL,
  	\`cash_account\` text,
  	\`status\` text DEFAULT 'confirmed' NOT NULL,
  	\`voided_at\` text,
  	\`void_reason\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`money_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`money_additions_idempotency_key_idx\` ON \`money_additions\` (\`idempotency_key\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`money_additions_account_idx\` ON \`money_additions\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`money_additions_entry_date_idx\` ON \`money_additions\` (\`entry_date\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`money_additions_updated_at_idx\` ON \`money_additions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`money_additions_created_at_idx\` ON \`money_additions\` (\`created_at\`);`)
  if (!(await db.run(sql`PRAGMA table_info(money_accounts);`)).rows.some(({ name }) => name === 'title')) {
    await db.run(sql`ALTER TABLE \`money_accounts\` ADD \`title\` text;`)
  }
  if (!(await db.run(sql`PRAGMA table_info(money_accounts);`)).rows.some(({ name }) => name === 'opening_cash_account')) {
    await db.run(sql`ALTER TABLE \`money_accounts\` ADD \`opening_cash_account\` text;`)
  }
  if (!(await db.run(sql`PRAGMA table_info(money_payments);`)).rows.some(({ name }) => name === 'payment_group_id')) {
    await db.run(sql`ALTER TABLE \`money_payments\` ADD \`payment_group_id\` text;`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`money_payments_payment_group_id_idx\` ON \`money_payments\` (\`payment_group_id\`);`)
  if (!(await db.run(sql`PRAGMA table_info(payload_locked_documents_rels);`)).rows.some(({ name }) => name === 'money_additions_id')) {
    await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`money_additions_id\` text REFERENCES money_additions(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_money_additions_id_idx\` ON \`payload_locked_documents_rels\` (\`money_additions_id\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM money_additions
    UNION ALL SELECT 1 FROM money_accounts WHERE title IS NOT NULL OR opening_cash_account IS NOT NULL
    UNION ALL SELECT 1 FROM money_payments WHERE payment_group_id IS NOT NULL LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve money records and split payments.')
  await db.run(sql`DROP INDEX IF EXISTS payload_locked_documents_rels_money_additions_id_idx;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN money_additions_id;`)
  await db.run(sql`DROP TABLE money_additions;`)
  await db.run(sql`DROP INDEX IF EXISTS money_payments_payment_group_id_idx;`)
  await db.run(sql`ALTER TABLE money_payments DROP COLUMN payment_group_id;`)
  await db.run(sql`ALTER TABLE money_accounts DROP COLUMN title;`)
  await db.run(sql`ALTER TABLE money_accounts DROP COLUMN opening_cash_account;`)
}
