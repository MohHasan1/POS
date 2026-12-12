import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`invoice_credit_notes_items\` (
    \`_order\` integer NOT NULL,
    \`_parent_id\` text NOT NULL,
    \`id\` text PRIMARY KEY NOT NULL,
    \`invoice_item_id\` text NOT NULL,
    \`product_id\` text,
    \`quantity_milliunits\` numeric NOT NULL,
    \`restocked_pieces\` numeric NOT NULL,
    \`net_minor\` numeric NOT NULL,
    \`vat_minor\` numeric NOT NULL,
    \`total_minor\` numeric NOT NULL,
    \`direct_cost_minor\` numeric,
    \`stock_cost_minor\` numeric NOT NULL,
    \`commission_minor\` numeric NOT NULL,
    FOREIGN KEY (\`product_id\`) REFERENCES \`products\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`_parent_id\`) REFERENCES \`invoice_credit_notes\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_credit_notes_items_order_idx\` ON \`invoice_credit_notes_items\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_credit_notes_items_parent_id_idx\` ON \`invoice_credit_notes_items\` (\`_parent_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_credit_notes_items_product_idx\` ON \`invoice_credit_notes_items\` (\`product_id\`);`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`invoice_credit_notes\` (
    \`id\` text PRIMARY KEY NOT NULL,
    \`number\` text NOT NULL,
    \`request_id\` text NOT NULL,
    \`invoice_id\` text NOT NULL,
    \`replacement_id\` text,
    \`issued_at\` text NOT NULL,
    \`kind\` text NOT NULL,
    \`reason\` text NOT NULL,
    \`net_minor\` numeric NOT NULL,
    \`vat_minor\` numeric NOT NULL,
    \`total_minor\` numeric NOT NULL,
    \`collection_minor\` numeric NOT NULL,
    \`refund_due_minor\` numeric NOT NULL,
    \`refund_vat_minor\` numeric NOT NULL,
    \`carried_minor\` numeric NOT NULL,
    \`carried_vat_minor\` numeric NOT NULL,
    \`funding\` text,
    \`qr_payload\` text,
    \`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    \`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY (\`invoice_id\`) REFERENCES \`invoices\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`replacement_id\`) REFERENCES \`invoices\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`invoice_credit_notes_number_idx\` ON \`invoice_credit_notes\` (\`number\`);`)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`invoice_credit_notes_request_id_idx\` ON \`invoice_credit_notes\` (\`request_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_credit_notes_invoice_idx\` ON \`invoice_credit_notes\` (\`invoice_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`invoice_credit_notes_replacement_idx\` ON \`invoice_credit_notes\` (\`replacement_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_credit_notes_issued_at_idx\` ON \`invoice_credit_notes\` (\`issued_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_credit_notes_updated_at_idx\` ON \`invoice_credit_notes\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_credit_notes_created_at_idx\` ON \`invoice_credit_notes\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`invoice_refunds\` (
    \`id\` text PRIMARY KEY NOT NULL,
    \`request_id\` text NOT NULL,
    \`note_id\` text NOT NULL,
    \`paid_at\` text NOT NULL,
    \`account\` text NOT NULL,
    \`amount_minor\` numeric NOT NULL,
    \`vat_minor\` numeric NOT NULL,
    \`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    \`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY (\`note_id\`) REFERENCES \`invoice_credit_notes\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`invoice_refunds_request_id_idx\` ON \`invoice_refunds\` (\`request_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_refunds_note_idx\` ON \`invoice_refunds\` (\`note_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_refunds_paid_at_idx\` ON \`invoice_refunds\` (\`paid_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_refunds_updated_at_idx\` ON \`invoice_refunds\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoice_refunds_created_at_idx\` ON \`invoice_refunds\` (\`created_at\`);`)
  const { rows: notes } = await db.run(sql`PRAGMA table_info(invoice_credit_notes);`)
  if (!notes.some(({ name }) => name === 'funding')) await db.run(sql`ALTER TABLE invoice_credit_notes ADD funding text;`)
  const { rows: cash } = await db.run(sql`PRAGMA table_info(cash_ledger);`)
  if (!cash.some(({ name }) => name === 'cash_vat_minor')) await db.run(sql`ALTER TABLE cash_ledger ADD cash_vat_minor numeric;`)
  if (!cash.some(({ name }) => name === 'bank_vat_minor')) await db.run(sql`ALTER TABLE cash_ledger ADD bank_vat_minor numeric;`)
  const { rows: stock } = await db.run(sql`PRAGMA table_info(stock_movements);`)
  if (!stock.some(({ name }) => name === 'credit_note_id')) {
    await db.run(sql`ALTER TABLE stock_movements ADD credit_note_id text REFERENCES invoice_credit_notes(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS stock_movements_credit_note_idx ON stock_movements(credit_note_id);`)
  const { rows: locks } = await db.run(sql`PRAGMA table_info(payload_locked_documents_rels);`)
  if (!locks.some(({ name }) => name === 'invoice_credit_notes_id')) {
    await db.run(sql`ALTER TABLE payload_locked_documents_rels ADD invoice_credit_notes_id text REFERENCES invoice_credit_notes(id);`)
  }
  if (!locks.some(({ name }) => name === 'invoice_refunds_id')) {
    await db.run(sql`ALTER TABLE payload_locked_documents_rels ADD invoice_refunds_id text REFERENCES invoice_refunds(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_invoice_credit_notes_id_idx\` ON \`payload_locked_documents_rels\` (\`invoice_credit_notes_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_invoice_refunds_id_idx\` ON \`payload_locked_documents_rels\` (\`invoice_refunds_id\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT id FROM invoice_credit_notes LIMIT 1;`)
  if (rows.length) throw new Error('Issued Saudi credit notes must be preserved. Restore a complete pre-upgrade backup to roll back.')
  await db.run(sql`DROP INDEX IF EXISTS payload_locked_documents_rels_invoice_refunds_id_idx;`)
  await db.run(sql`DROP INDEX IF EXISTS payload_locked_documents_rels_invoice_credit_notes_id_idx;`)
  await db.run(sql`DROP INDEX IF EXISTS stock_movements_credit_note_idx;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN invoice_refunds_id;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN invoice_credit_notes_id;`)
  await db.run(sql`ALTER TABLE stock_movements DROP COLUMN credit_note_id;`)
  await db.run(sql`ALTER TABLE cash_ledger DROP COLUMN bank_vat_minor;`)
  await db.run(sql`ALTER TABLE cash_ledger DROP COLUMN cash_vat_minor;`)
  await db.run(sql`DROP TABLE invoice_refunds;`)
  await db.run(sql`DROP TABLE invoice_credit_notes_items;`)
  await db.run(sql`DROP TABLE invoice_credit_notes;`)
}
