import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const columns = [
    ['products', 'min_selling_price_minor', 'numeric'],
    ['products', 'max_selling_price_minor', 'numeric'],
    ['products_stock_units', 'min_selling_price_minor', 'numeric'],
    ['products_stock_units', 'max_selling_price_minor', 'numeric'],
    ['products_stock_units', 'use_fallback_cost', 'integer'],
    ['products_stock_units', 'previous_fallback_cost_minor', 'numeric'],
    ['products_stock_units', 'previous_fallback_cost_subminor', 'numeric'],
    ['invoices_items', 'cost_source', 'text'],
    ['invoices_items', 'cost_stock_cost_minor', 'numeric'],
    ['stock_movements', 'purchase_unit_key', 'text'],
    ['stock_movements', 'purchase_pieces_per_unit', 'numeric'],
  ]
  for (const [table, column, type] of columns) {
    const { rows } = await db.run(sql.raw(`PRAGMA table_info(${table});`))
    if (!rows.some(({ name }) => name === column)) {
      await db.run(sql.raw(`ALTER TABLE ${table} ADD COLUMN ${column} ${type};`))
    }
  }

  // A null flag identifies a legacy row. Preserve explicit zero and subminor rates.
  await db.run(sql`
    UPDATE products_stock_units
    SET previous_fallback_cost_minor = fallback_cost_minor,
        previous_fallback_cost_subminor = fallback_cost_subminor,
        fallback_cost_minor = custom_buying_price_minor,
        fallback_cost_subminor = custom_buying_price_subminor,
        use_fallback_cost = 1
    WHERE use_fallback_cost IS NULL AND use_custom_buying_price = 1
      AND custom_buying_price_minor IS NOT NULL;
  `)
  await db.run(sql`UPDATE products_stock_units SET use_fallback_cost = 0 WHERE use_fallback_cost IS NULL;`)

  // Purchase corrections replay the unit averages in stock movement order.
  await db.run(sql`
    UPDATE stock_movements AS movement
    SET (purchase_unit_key, purchase_pieces_per_unit) = (
      SELECT item.unit_key, item.pieces_per_unit FROM stock_purchases_items AS item
      WHERE item._parent_id = movement.purchase_id AND item.product_id = movement.product_id
        AND (item.id = movement.purchase_item_id OR
          (movement.purchase_item_id IS NULL AND item.quantity * item.pieces_per_unit = movement.quantity_pieces))
      GROUP BY item._parent_id HAVING COUNT(*) = 1
    )
    WHERE movement.kind = 'purchase' AND movement.purchase_unit_key IS NULL;
  `)
}

export async function down(): Promise<void> {
  throw new Error('Keep this migration to preserve selling limits, buying costs and historical sale values.')
}
