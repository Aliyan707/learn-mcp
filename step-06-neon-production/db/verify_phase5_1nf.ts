import { neon } from "@neondatabase/serverless";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getDbUrl(): string {
  if (process.env.NEON_DATABASE_URL) return process.env.NEON_DATABASE_URL;
  const devVarsPath = path.resolve(__dirname, "..", ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    const lines = fs.readFileSync(devVarsPath, "utf-8").split("\n");
    for (const line of lines) {
      const match = line.match(/^NEON_DATABASE_URL=["']?(.*?)["']?$/);
      if (match) return match[1];
    }
  }
  throw new Error("NEON_DATABASE_URL not found");
}

async function verify() {
  const sql = neon(getDbUrl());

  console.log("=== Phase 5 (1NF) Verification Results ===\n");

  // 1. Check staging.flat_sales still has 25 rows
  const [orig] = await sql`SELECT COUNT(*)::int as cnt FROM staging.flat_sales`;
  console.log(`1. Source table (staging.flat_sales):     ${orig.cnt} rows (Expected: 25) -> ${orig.cnt === 25 ? "✅ PASS" : "❌ FAIL"}`);

  // 2. Check staging.flat_sales_1nf has 27 rows
  const [nf] = await sql`SELECT COUNT(*)::int as cnt FROM staging.flat_sales_1nf`;
  console.log(`2. 1NF table (staging.flat_sales_1nf):     ${nf.cnt} rows (Expected: 27) -> ${nf.cnt === 27 ? "✅ PASS" : "❌ FAIL"}`);

  // 3. Check no comma-separated product_id or product_name
  const [multivalId] = await sql`SELECT COUNT(*)::int as cnt FROM staging.flat_sales_1nf WHERE product_id LIKE '%,%'`;
  const [multivalName] = await sql`SELECT COUNT(*)::int as cnt FROM staging.flat_sales_1nf WHERE product_name LIKE '%,%'`;
  console.log(`3. Multi-value product_id cells:           ${multivalId.cnt} (Expected: 0) -> ${multivalId.cnt === 0 ? "✅ PASS" : "❌ FAIL"}`);
  console.log(`   Multi-value product_name cells:         ${multivalName.cnt} (Expected: 0) -> ${multivalName.cnt === 0 ? "✅ PASS" : "❌ FAIL"}`);

  // 4. Check split orders have 2 rows each
  const [ord008] = await sql`SELECT COUNT(*)::int as cnt FROM staging.flat_sales_1nf WHERE order_id = 'ORD-2024-008'`;
  const [ord015] = await sql`SELECT COUNT(*)::int as cnt FROM staging.flat_sales_1nf WHERE order_id = 'ORD-2024-015'`;
  console.log(`4. ORD-2024-008 rows in 1NF:               ${ord008.cnt} (Expected: 2) -> ${ord008.cnt === 2 ? "✅ PASS" : "❌ FAIL"}`);
  console.log(`   ORD-2024-015 rows in 1NF:               ${ord015.cnt} (Expected: 2) -> ${ord015.cnt === 2 ? "✅ PASS" : "❌ FAIL"}`);

  // 5. Check unknown values remain NULL for the 4 split rows
  const splitRows = await sql`
    SELECT order_id, product_id, product_name, unit_price, quantity, line_total, org_id
    FROM staging.flat_sales_1nf
    WHERE order_id IN ('ORD-2024-008', 'ORD-2024-015')
    ORDER BY order_id, product_id;
  `;
  console.log("\n5. Verification of the 4 Split Rows (Atomic items, NULL preserved, org_id copied):");
  let allNullsValid = true;
  for (const r of splitRows) {
    const isNullCorrect = r.unit_price === null && r.quantity === null && r.line_total === null;
    if (!isNullCorrect) allNullsValid = false;
    console.log(`   [${r.order_id}] ${r.product_id} (${r.product_name})`);
    console.log(`     org_id: "${r.org_id}" | unit_price: ${r.unit_price} | quantity: ${r.quantity} | line_total: ${r.line_total}`);
  }
  console.log(`   Split row NULL preservation:            ${allNullsValid ? "✅ PASS" : "❌ FAIL"}`);

  // 6. Check source records preserved in staging.flat_sales
  const origSources = await sql`
    SELECT order_id, product_id, line_total
    FROM staging.flat_sales
    WHERE order_id IN ('ORD-2024-008', 'ORD-2024-015');
  `;
  console.log("\n6. Source Table Documented Originals Preserved:");
  for (const r of origSources) {
    console.log(`   Source ${r.order_id}: products="${r.product_id}", line_total=$${r.line_total}`);
  }
}

verify().catch((e) => {
  console.error("Verification failed:", e);
  process.exit(1);
});
