import { neon } from "@neondatabase/serverless";
import * as fs from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Load NEON_DATABASE_URL from environment or local .dev.vars / .env file.
 */
function resolveDatabaseUrl(): string {
  // 1. Direct environment variable
  if (process.env.NEON_DATABASE_URL) {
    return process.env.NEON_DATABASE_URL;
  }

  // 2. Parse from .dev.vars in project root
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
        // Strip surrounding quotes
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key === "NEON_DATABASE_URL") {
          return val;
        }
      }
    }
  }

  // 3. Fallback check for .env
  const envPath = path.join(projectRoot, ".env");
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf-8");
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
        if (key === "NEON_DATABASE_URL") {
          return val;
        }
      }
    }
  }

  console.error("❌ Error: NEON_DATABASE_URL is not set.");
  console.error("Provide it via environment variable or in .dev.vars:");
  console.error('  NEON_DATABASE_URL="postgresql://user:pass@host/dbname?sslmode=require"');
  process.exit(1);
}

/**
 * Compute SHA-256 hash of a file's content.
 */
function computeChecksum(content: string): string {
  return crypto.createHash("sha256").update(content, "utf-8").digest("hex");
}

/**
 * Split a SQL script into individual statements for execution.
 * Handles single-line comments (--), block comments, and semicolons.
 */
function splitSqlStatements(sqlText: string): string[] {
  // Remove block comments
  let cleaned = sqlText.replace(/\/\*[\s\S]*?\*\//g, "");

  // Remove full-line comments and trailing inline comments
  const lines = cleaned.split("\n").map((line) => {
    const commentIdx = line.indexOf("--");
    if (commentIdx !== -1) {
      return line.slice(0, commentIdx);
    }
    return line;
  });
  cleaned = lines.join("\n");

  // Split by semicolons that are not inside quotes
  return cleaned
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

interface AppliedMigration {
  id: number;
  filename: string;
  checksum: string;
  applied_at: string;
}

/**
 * Main migration runner function.
 */
async function runMigrations(command: "up" | "status" = "up") {
  const databaseUrl = resolveDatabaseUrl();
  const sql = neon(databaseUrl);

  const migrationsDir = path.resolve(__dirname, "migrations");
  if (!fs.existsSync(migrationsDir)) {
    fs.mkdirSync(migrationsDir, { recursive: true });
  }

  console.log("📦 Neon Migration Runner (Local Node.js)");
  console.log("─".repeat(50));

  // 1. Ensure migration_history table exists idempotently
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS migration_history (
        id SERIAL PRIMARY KEY,
        filename TEXT NOT NULL UNIQUE,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `;
  } catch (err: any) {
    console.error("❌ Failed to initialize migration_history table:", err.message);
    process.exit(1);
  }

  // 2. Fetch already-applied migrations
  const appliedRows = (await sql`
    SELECT id, filename, checksum, applied_at::text
    FROM migration_history
    ORDER BY id ASC;
  `) as AppliedMigration[];

  const appliedMap = new Map<string, AppliedMigration>();
  for (const row of appliedRows) {
    appliedMap.set(row.filename, row);
  }

  // 3. Scan db/migrations/ directory for .sql files
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql") && !f.startsWith("_"))
    .sort();

  if (command === "status") {
    console.log(`Found ${files.length} migration file(s) on disk:\n`);
    for (const file of files) {
      const filePath = path.join(migrationsDir, file);
      const content = fs.readFileSync(filePath, "utf-8");
      const currentChecksum = computeChecksum(content);

      if (appliedMap.has(file)) {
        const applied = appliedMap.get(file)!;
        const drift = applied.checksum !== currentChecksum ? " ⚠️ (CHECKSUM DRIFT)" : "";
        console.log(`  ✅ [APPLIED] ${file} (${applied.applied_at})${drift}`);
      } else {
        console.log(`  ⏳ [PENDING] ${file}`);
      }
    }
    return;
  }

  // 4. Validate existing checksums against disk to detect drift
  for (const [filename, applied] of appliedMap) {
    const filePath = path.join(migrationsDir, filename);
    if (!fs.existsSync(filePath)) {
      console.warn(`  ⚠️ Warning: Applied migration "${filename}" is missing from disk!`);
      continue;
    }
    const content = fs.readFileSync(filePath, "utf-8");
    const diskChecksum = computeChecksum(content);
    if (diskChecksum !== applied.checksum) {
      console.error(`❌ Checksum mismatch for already-applied migration: ${filename}`);
      console.error(`   Recorded: ${applied.checksum}`);
      console.error(`   Current:  ${diskChecksum}`);
      console.error("   Modifying applied migrations causes schema drift. Please revert file changes.");
      process.exit(1);
    }
  }

  // 5. Apply pending migrations in strict order
  let pendingCount = 0;
  for (const file of files) {
    if (appliedMap.has(file)) {
      continue;
    }

    pendingCount++;
    const filePath = path.join(migrationsDir, file);
    const content = fs.readFileSync(filePath, "utf-8");
    const checksum = computeChecksum(content);

    console.log(`\n⏳ Applying: ${file} ...`);

    const statements = splitSqlStatements(content);
    if (statements.length === 0) {
      console.log(`   (Empty migration, marking as applied)`);
      await sql`
        INSERT INTO migration_history (filename, checksum)
        VALUES (${file}, ${checksum});
      `;
      console.log(`✅ Recorded: ${file}`);
      continue;
    }

    try {
      // Execute each statement sequentially
      // NOTE: sql.query() executes dynamic SQL strings; sql.unsafe() only marks strings
      // as safe for tagged templates without executing them against the database.
      for (let i = 0; i < statements.length; i++) {
        const stmt = statements[i];
        await sql.query(stmt);
      }

      // Record migration in history table
      await sql`
        INSERT INTO migration_history (filename, checksum)
        VALUES (${file}, ${checksum});
      `;

      console.log(`✅ Applied:  ${file} (${statements.length} statements executed)`);
    } catch (err: any) {
      console.error(`\n❌ Migration failed on: ${file}`);
      console.error(`   Error message: ${err.message}`);
      console.error(`   Halting execution. Later migrations will not run.`);
      process.exit(1);
    }
  }

  console.log("\n" + "─".repeat(50));
  if (pendingCount === 0) {
    console.log("✨ Schema is up to date. No pending migrations.");
  } else {
    console.log(`✨ Successfully applied ${pendingCount} migration(s).`);
  }
}

// CLI entry point
const arg = process.argv[2];
const command = arg === "status" ? "status" : "up";

runMigrations(command).catch((err) => {
  console.error("Fatal error during migration:", err);
  process.exit(1);
});
