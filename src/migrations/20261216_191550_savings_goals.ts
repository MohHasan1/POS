import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`savings_goals\` (
    \`id\` text PRIMARY KEY NOT NULL,
    \`request_id\` text NOT NULL,
    \`name\` text NOT NULL,
    \`source_kind\` text NOT NULL,
    \`source_id\` text,
    \`source_period\` text,
    \`target_minor\` numeric,
    \`starts_on\` text NOT NULL,
    \`due_on\` text NOT NULL,
    \`country_code\` text NOT NULL,
    \`currency_code\` text NOT NULL,
    \`currency_minor_unit_digits\` numeric NOT NULL,
    \`time_zone\` text NOT NULL,
    \`closed_at\` text,
    \`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    \`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`savings_goals_request_id_idx\` ON \`savings_goals\` (\`request_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`savings_goals_source_id_idx\` ON \`savings_goals\` (\`source_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`savings_goals_country_code_idx\` ON \`savings_goals\` (\`country_code\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`savings_goals_updated_at_idx\` ON \`savings_goals\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`savings_goals_created_at_idx\` ON \`savings_goals\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`savings_entries\` (
    \`id\` text PRIMARY KEY NOT NULL,
    \`request_id\` text NOT NULL,
    \`goal_id\` text NOT NULL,
    \`business_date\` text NOT NULL,
    \`delta_minor\` numeric NOT NULL,
    \`note\` text,
    \`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    \`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY (\`goal_id\`) REFERENCES \`savings_goals\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`savings_entries_request_id_idx\` ON \`savings_entries\` (\`request_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`savings_entries_goal_idx\` ON \`savings_entries\` (\`goal_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`savings_entries_updated_at_idx\` ON \`savings_entries\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`savings_entries_created_at_idx\` ON \`savings_entries\` (\`created_at\`);`)
  const { rows } = await db.run(sql`PRAGMA table_info(payload_locked_documents_rels);`)
  if (!rows.some(({ name }) => name === 'savings_goals_id')) {
    await db.run(sql`ALTER TABLE payload_locked_documents_rels ADD COLUMN savings_goals_id text REFERENCES savings_goals(id);`)
  }
  if (!rows.some(({ name }) => name === 'savings_entries_id')) {
    await db.run(sql`ALTER TABLE payload_locked_documents_rels ADD COLUMN savings_entries_id text REFERENCES savings_entries(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_savings_goals_id_idx\` ON \`payload_locked_documents_rels\` (\`savings_goals_id\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`payload_locked_documents_rels_savings_entries_id_idx\` ON \`payload_locked_documents_rels\` (\`savings_entries_id\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT id FROM savings_goals LIMIT 1;`)
  if (rows.length) throw new Error('Restore a pre-upgrade backup to roll back without losing savings goals.')
  await db.run(sql`DROP INDEX IF EXISTS payload_locked_documents_rels_savings_goals_id_idx;`)
  await db.run(sql`DROP INDEX IF EXISTS payload_locked_documents_rels_savings_entries_id_idx;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN savings_entries_id;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN savings_goals_id;`)
  await db.run(sql`DROP TABLE IF EXISTS savings_entries;`)
  await db.run(sql`DROP TABLE IF EXISTS savings_goals;`)
}
