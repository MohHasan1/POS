import { type MigrateUpArgs, type MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`stock_cost_corrections\` (
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`product_id\` text NOT NULL,
  	\`lot_id\` text NOT NULL,
  	\`posted_at\` text NOT NULL,
  	\`remaining_pieces\` numeric NOT NULL,
  	\`previous_cost_minor\` numeric NOT NULL,
  	\`new_cost_minor\` numeric NOT NULL,
  	\`source\` text NOT NULL,
  	\`unit_name\` text NOT NULL,
  	\`pieces_per_unit\` numeric NOT NULL,
  	\`unit_cost_minor\` numeric NOT NULL,
  	\`note\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`product_id\`) REFERENCES \`products\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_cost_corrections_product_idx\` ON \`stock_cost_corrections\` (\`product_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_cost_corrections_lot_id_idx\` ON \`stock_cost_corrections\` (\`lot_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_cost_corrections_updated_at_idx\` ON \`stock_cost_corrections\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_cost_corrections_created_at_idx\` ON \`stock_cost_corrections\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`stock_count_purges\` (
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_count_purges_updated_at_idx\` ON \`stock_count_purges\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_count_purges_created_at_idx\` ON \`stock_count_purges\` (\`created_at\`);`)
  if (!(await db.run(sql`PRAGMA table_info(stock_movements);`)).rows.some(({ name }) => name === 'count_cost_unit_key')) {
    await db.run(sql`ALTER TABLE \`stock_movements\` ADD \`count_cost_unit_key\` text;`)
  }
  if (!(await db.run(sql`PRAGMA table_info(stock_movements);`)).rows.some(({ name }) => name === 'count_cost_source')) {
    await db.run(sql`ALTER TABLE \`stock_movements\` ADD \`count_cost_source\` text;`)
  }
  if (!(await db.run(sql`PRAGMA table_info(payload_locked_documents_rels);`)).rows.some(({ name }) => name === 'stock_cost_corrections_id')) {
    await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`stock_cost_corrections_id\` text REFERENCES stock_cost_corrections(id);`)
  }
  if (!(await db.run(sql`PRAGMA table_info(payload_locked_documents_rels);`)).rows.some(({ name }) => name === 'stock_count_purges_id')) {
    await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`stock_count_purges_id\` text REFERENCES stock_count_purges(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_stock_cost_corrections_id_idx\` ON \`payload_locked_documents_rels\` (\`stock_cost_corrections_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_stock_count_purges_id_idx\` ON \`payload_locked_documents_rels\` (\`stock_count_purges_id\`);`)
}


export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM stock_cost_corrections
    UNION ALL SELECT 1 FROM stock_count_purges
    UNION ALL SELECT 1 FROM stock_movements WHERE count_cost_source IS NOT NULL LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve stock cost corrections and count history.')
  await db.run(sql`DROP INDEX IF EXISTS payload_locked_documents_rels_stock_cost_corrections_id_idx;`)
  await db.run(sql`DROP INDEX IF EXISTS payload_locked_documents_rels_stock_count_purges_id_idx;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN stock_cost_corrections_id;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN stock_count_purges_id;`)
  await db.run(sql`ALTER TABLE stock_movements DROP COLUMN count_cost_source;`)
  await db.run(sql`ALTER TABLE stock_movements DROP COLUMN count_cost_unit_key;`)
  await db.run(sql`DROP TABLE stock_cost_corrections;`)
  await db.run(sql`DROP TABLE stock_count_purges;`)
}
