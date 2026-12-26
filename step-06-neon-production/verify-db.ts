import { neon } from "@neondatabase/serverless";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveDatabaseUrl(branch: "production" | "development" = "development"): string {
  const envVar = branch === "production"
    ? "NEON_DATABASE_URL_PRODUCTION"
    : "NEON_DATABASE_URL_DEVELOPMENT";

  if (process.env[envVar]) return process.env[envVar]!;

  const projectRoot = path.resolve(__dirname, "..");
  const devVarsPath = path.join(projectRoot, ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    const content = fs.readFileSync(devVarsPath, "utf-8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx !== -1) {
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key === envVar) return val;
      }
    }
  }
  throw new Error(`${envVar} not set`);
}

// Default to development branch for local verification
const sql = neon(resolveDatabaseUrl("development"));

async function verify() {
  console.log("=== 2NF Tables ===");
  const c2 = await sql`SELECT COUNT(*) as count FROM customers_2nf`;
  const p2 = await sql`SELECT COUNT(*) as count FROM products_2nf`;
  const o2 = await sql`SELECT COUNT(*) as count FROM orders_2nf`;
  const ol2 = await sql`SELECT COUNT(*) as count FROM order_lines_2nf`;
  console.log("customers_2nf:", c2[0].count);
  console.log("products_2nf:", p2[0].count);
  console.log("orders_2nf:", o2[0].count);
  console.log("order_lines_2nf:", ol2[0].count);

  console.log("\n=== 3NF Tables ===");
  const c3 = await sql`SELECT COUNT(*) as count FROM customers_3nf`;
  const p3 = await sql`SELECT COUNT(*) as count FROM products_3nf`;
  const o3 = await sql`SELECT COUNT(*) as count FROM orders_3nf`;
  const ol3 = await sql`SELECT COUNT(*) as count FROM order_lines_3nf`;
  console.log("customers_3nf:", c3[0].count);
  console.log("products_3nf:", p3[0].count);
  console.log("orders_3nf:", o3[0].count);
  console.log("order_lines_3nf:", ol3[0].count);

  console.log("\n=== Verify CUST-101 city is NULL in both ===");
  const cust101_2nf = await sql`SELECT customer_id, customer_city FROM customers_2nf WHERE customer_id = 'CUST-101'`;
  const cust101_3nf = await sql`SELECT customer_id, customer_city FROM customers_3nf WHERE customer_id = 'CUST-101'`;
  console.log("customers_2nf:", cust101_2nf);
  console.log("customers_3nf:", cust101_3nf);

  console.log("\n=== Verify order_city preserved ===");
  const order17 = await sql`SELECT order_id, order_city FROM orders_2nf WHERE order_id = 'ORD-2024-017'`;
  const order1 = await sql`SELECT order_id, order_city FROM orders_2nf WHERE order_id = 'ORD-2024-001'`;
  console.log("ORD-2024-017:", order17);
  console.log("ORD-2024-001:", order1);

  console.log("\n=== Verify products_2nf has NO unit_price column ===");
  const prodCols = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'products_2nf' ORDER BY ordinal_position`;
  console.log("products_2nf columns:", prodCols.map(r => r.column_name).join(", "));

  console.log("\n=== Verify unit_price exists in order_lines_2nf ===");
  const olCols = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'order_lines_2nf' ORDER BY ordinal_position`;
  console.log("order_lines_2nf columns:", olCols.map(r => r.column_name).join(", "));

  console.log("\n=== Verify split rows (ORD-008, ORD-015) have NULL unit_price/quantity/line_total ===");
  const splitRows = await sql`SELECT order_id, product_code, unit_price, quantity, line_total FROM order_lines_2nf WHERE order_id IN ('ORD-008', 'ORD-015') ORDER BY order_id, product_code`;
  console.log("Split rows:", splitRows);

  console.log("\n=== Verify all 27 rows in order_lines_2nf ===");
  const totalRows = await sql`SELECT COUNT(*) as count FROM order_lines_2nf`;
  console.log("Total rows:", totalRows[0].count);

  console.log("\n=== Verify 3NF also has 27 rows ===");
  const ol3Rows = await sql`SELECT COUNT(*) as count FROM order_lines_3nf`;
  console.log("order_lines_3nf rows:", ol3Rows[0].count);

  console.log("\n=== Verify 3NF split rows have NULL ===");
  const splitRows3 = await sql`SELECT order_id, product_code, unit_price, quantity, line_total FROM order_lines_3nf WHERE order_id IN ('ORD-008', 'ORD-015') ORDER BY order_id, product_code`;
  console.log("Split rows 3NF:", splitRows3);

  console.log("\n=== Verify products_3nf has NO unit_price column ===");
  const prodCols3 = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'products_3nf' ORDER BY ordinal_position`;
  console.log("products_3nf columns:", prodCols3.map(r => r.column_name).join(", "));

  console.log("\n=== Verify unit_price exists in order_lines_3nf ===");
  const olCols3 = await sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'order_lines_3nf' ORDER BY ordinal_position`;
  console.log("order_lines_3nf columns:", olCols3.map(r => r.column_name).join(", "));
}

verify().catch(console.error);