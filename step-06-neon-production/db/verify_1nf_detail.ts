import { neon } from '@neondatabase/serverless';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getDbUrl(): string {
  if (process.env.NEON_DATABASE_URL) return process.env.NEON_DATABASE_URL;
  const devVarsPath = path.resolve(__dirname, '..', '.dev.vars');
  if (fs.existsSync(devVarsPath)) {
    const lines = fs.readFileSync(devVarsPath, 'utf-8').split('\n');
    for (const line of lines) {
      const match = line.match(/^NEON_DATABASE_URL=["']?(.*?)["']?$/);
      if (match) return match[1];
    }
  }
  throw new Error('NEON_DATABASE_URL not found');
}

async function verify() {
  const sql = neon(getDbUrl());

  console.log('=== 1NF VERIFICATION ===\n');

  // 1. staging.flat_sales contains exactly 25 rows
  const flatSalesCount = await sql`SELECT COUNT(*) as c FROM staging.flat_sales`;
  console.log('1. flat_sales row count:', flatSalesCount[0].c, Number(flatSalesCount[0].c) === 25 ? '✅' : '❌');

  // 2. staging.flat_sales_1nf contains exactly 27 rows
  const flatSales1nfCount = await sql`SELECT COUNT(*) as c FROM staging.flat_sales_1nf`;
  console.log('2. flat_sales_1nf row count:', flatSales1nfCount[0].c, Number(flatSales1nfCount[0].c) === 27 ? '✅' : '❌');

  // 3. No multi-value product_id, product_name, or product_category cells remain in the 1NF table
  const multiValueIn1nf = await sql`
    SELECT row_id, product_id, product_name, product_category
    FROM staging.flat_sales_1nf
    WHERE product_id LIKE '%,%' OR product_name LIKE '%,%' OR product_category LIKE '%,%'
  `;
  console.log('3. Multi-value cells in 1NF table:', multiValueIn1nf.length, multiValueIn1nf.length === 0 ? '✅' : '❌');
  if (multiValueIn1nf.length > 0) {
    console.log('   Found:', multiValueIn1nf);
  }

  // 4. ORD-2024-008 has exactly two atomic product rows
  const ord8 = await sql`
    SELECT row_id, order_id, product_id, product_name, unit_price, quantity, line_total
    FROM staging.flat_sales_1nf
    WHERE order_id = 'ORD-2024-008'
  `;
  console.log('4. ORD-2024-008 rows:', ord8.length, ord8.length === 2 ? '✅' : '❌');
  for (const r of ord8) {
    console.log(`   Row ${r.row_id}: ${r.product_id} | ${r.product_name} | price=${r.unit_price} | qty=${r.quantity} | total=${r.line_total}`);
  }

  // 5. ORD-2024-015 has exactly two atomic product rows
  const ord15 = await sql`
    SELECT row_id, order_id, product_id, product_name, unit_price, quantity, line_total
    FROM staging.flat_sales_1nf
    WHERE order_id = 'ORD-2024-015'
  `;
  console.log('5. ORD-2024-015 rows:', ord15.length, ord15.length === 2 ? '✅' : '❌');
  for (const r of ord15) {
    console.log(`   Row ${r.row_id}: ${r.product_id} | ${r.product_name} | price=${r.unit_price} | qty=${r.quantity} | total=${r.line_total}`);
  }

  // 6. The four split rows preserve unknown unit_price, quantity, and line_total as NULL
  const splitRows = await sql`
    SELECT row_id, order_id, product_id, unit_price, quantity, line_total
    FROM staging.flat_sales_1nf
    WHERE order_id IN ('ORD-2024-008', 'ORD-2024-015')
  `;
  const allNull = splitRows.every(r => r.unit_price === null && r.quantity === null && r.line_total === null);
  console.log('6. All 4 split rows have NULL unit_price/quantity/line_total:', allNull ? '✅' : '❌');
  for (const r of splitRows) {
    console.log(`   Row ${r.row_id}: price=${r.unit_price} qty=${r.quantity} total=${r.line_total}`);
  }

  // 7. The original combined totals (33.75 and 33.50) are preserved in documented audit/source information
  const origTotals = await sql`
    SELECT order_id, line_total
    FROM staging.flat_sales
    WHERE order_id IN ('ORD-2024-008', 'ORD-2024-015') AND product_id LIKE '%,%'
  `;
  console.log('7. Original combined totals preserved in flat_sales:');
  for (const r of origTotals) {
    console.log(`   ${r.order_id}: $${r.line_total}`);
  }

  // 8. All 23 original atomic rows are preserved
  // We need to check that the 23 atomic rows from flat_sales exist in flat_sales_1nf
  const atomicInFlatSales = await sql`
    SELECT order_id, product_id, COUNT(*) as cnt
    FROM staging.flat_sales
    WHERE product_id NOT LIKE '%,%'
    GROUP BY order_id, product_id
  `;
  console.log('8. Atomic rows in flat_sales:', atomicInFlatSales.length, 'unique order/product combos');

  // Check how many rows in 1nf match these
  let preservedCount = 0;
  for (const r of atomicInFlatSales) {
    const match = await sql`
      SELECT COUNT(*) as c FROM staging.flat_sales_1nf
      WHERE order_id = ${r.order_id} AND product_id = ${r.product_id}
    `;
    preservedCount += Number(match[0].c);
  }
  console.log('   Rows in 1nf matching atomic combos:', preservedCount, preservedCount === 23 ? '✅' : '❌');

  // 9. The migration checksum is recorded and migrate:status reports no pending migrations or drift
  const migrationStatus = await sql`
    SELECT filename, checksum, applied_at
    FROM migration_history
    WHERE filename = '0001_flat_orders.sql'
  `;
  console.log('9. Migration history for 0001_flat_orders.sql:', migrationStatus.length > 0 ? '✅' : '❌');
  if (migrationStatus.length > 0) {
    console.log(`   Applied: ${migrationStatus[0].applied_at}`);
    console.log(`   Checksum: ${migrationStatus[0].checksum}`);
  }

  // Also check for any other 1NF migrations
  const allMigrations = await sql`SELECT filename FROM migration_history ORDER BY id`;
  console.log('   All migrations:', allMigrations.map(m => m.filename).join(', '));
}

verify().catch(console.error);