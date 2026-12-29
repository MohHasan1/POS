import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`invoices_previous_numbers\` (
    \`_order\` integer NOT NULL,
    \`_parent_id\` text NOT NULL,
    \`id\` text PRIMARY KEY NOT NULL,
    \`number\` text NOT NULL,
    FOREIGN KEY (\`_parent_id\`) REFERENCES \`invoices\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoices_previous_numbers_order_idx\` ON \`invoices_previous_numbers\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`invoices_previous_numbers_parent_id_idx\` ON \`invoices_previous_numbers\` (\`_parent_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`invoices_previous_numbers_number_idx\` ON \`invoices_previous_numbers\` (\`number\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM invoices_previous_numbers LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve earlier invoice numbers.')
  await db.run(sql`DROP TABLE \`invoices_previous_numbers\`;`)
}
