-- ============================================================
-- Migration 005: Row-Level Security Policies and Least-Privilege Roles
-- ============================================================
-- This migration enables RLS on all 3NF tables and creates:
-- 1. Custom GUC 'app.tenant_id' for tenant context
-- 2. Least-privilege roles: migration_owner (DDL), app_connector (DML)
-- 3. RLS policies using USING/WITH CHECK on current_setting('app.tenant_id', true)
-- 4. FORCE ROW LEVEL SECURITY on all business tables
-- ============================================================

-- ------------------------------------------------------------
-- 1. Create custom GUC for tenant context
-- ------------------------------------------------------------
-- This allows us to set the tenant ID per-transaction with SET LOCAL
-- and read it in policies with current_setting('app.tenant_id', true)
-- The 'true' parameter means "return NULL if not set" rather than error
ALTER DATABASE neon SET app.tenant_id = '';

COMMENT ON SETTING app.tenant_id IS 'Current tenant (organization) ID for row-level security. Set per transaction with SET LOCAL.';

-- ------------------------------------------------------------
-- 2. Create least-privilege roles
-- ------------------------------------------------------------

-- migration_owner: Owns schema, runs migrations, has full DDL rights
-- Does NOT bypass RLS (migrations run as superuser or table owner)
CREATE ROLE migration_owner WITH NOLOGIN;

-- app_connector: Application role for query execution
-- Has SELECT/INSERT/UPDATE/DELETE on business tables
-- Does NOT have BYPASSRLS - RLS is enforced for all queries
CREATE ROLE app_connector WITH NOLOGIN;

-- Grant usage on schema to both roles
GRANT USAGE ON SCHEMA staging TO migration_owner, app_connector;

-- migration_owner gets full DDL rights on staging schema
GRANT CREATE ON SCHEMA staging TO migration_owner;
ALTER DEFAULT PRIVILEGES IN SCHEMA staging GRANT ALL ON TABLES TO migration_owner;
ALTER DEFAULT PRIVILEGES IN SCHEMA staging GRANT ALL ON SEQUENCES TO migration_owner;
ALTER DEFAULT PRIVILEGES IN SCHEMA staging GRANT ALL ON FUNCTIONS TO migration_owner;

-- app_connector gets DML rights on business tables (granted after table creation below)
-- No DDL rights, no BYPASSRLS

-- ------------------------------------------------------------
-- 3. Enable RLS on all business tables
-- ------------------------------------------------------------
-- FORCE ROW LEVEL SECURITY ensures policies apply even to table owners
-- (without FORCE, table owners and superusers bypass RLS)

ALTER TABLE staging.customers_3nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.customers_3nf FORCE ROW LEVEL SECURITY;

ALTER TABLE staging.products_3nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.products_3nf FORCE ROW LEVEL SECURITY;

ALTER TABLE staging.orders_3nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.orders_3nf FORCE ROW LEVEL SECURITY;

ALTER TABLE staging.order_lines_3nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.order_lines_3nf FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------------
-- 4. Create RLS policies
-- ------------------------------------------------------------
-- All policies use current_setting('app.tenant_id', true) to get the org_id
-- The 'true' parameter returns NULL if not set, causing USING to fail (no rows visible)
-- This is the correct fail-safe behavior: no tenant context = no access

-- ---- customers_3nf ----
-- SELECT: Users can see customers in their org
CREATE POLICY customers_3nf_select ON staging.customers_3nf
  FOR SELECT
  USING (org_id = current_setting('app.tenant_id', true));

-- INSERT: Users can create customers in their org
CREATE POLICY customers_3nf_insert ON staging.customers_3nf
  FOR INSERT
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- UPDATE: Users can update customers in their org
CREATE POLICY customers_3nf_update ON staging.customers_3nf
  FOR UPDATE
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- DELETE: Users can delete customers in their org
CREATE POLICY customers_3nf_delete ON staging.customers_3nf
  FOR DELETE
  USING (org_id = current_setting('app.tenant_id', true));

-- ---- products_3nf ----
CREATE POLICY products_3nf_select ON staging.products_3nf
  FOR SELECT
  USING (org_id = current_setting('app.tenant_id', true));

CREATE POLICY products_3nf_insert ON staging.products_3nf
  FOR INSERT
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

CREATE POLICY products_3nf_update ON staging.products_3nf
  FOR UPDATE
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

CREATE POLICY products_3nf_delete ON staging.products_3nf
  FOR DELETE
  USING (org_id = current_setting('app.tenant_id', true));

-- ---- orders_3nf ----
CREATE POLICY orders_3nf_select ON staging.orders_3nf
  FOR SELECT
  USING (org_id = current_setting('app.tenant_id', true));

CREATE POLICY orders_3nf_insert ON staging.orders_3nf
  FOR INSERT
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

CREATE POLICY orders_3nf_update ON staging.orders_3nf
  FOR UPDATE
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

CREATE POLICY orders_3nf_delete ON staging.orders_3nf
  FOR DELETE
  USING (org_id = current_setting('app.tenant_id', true));

-- ---- order_lines_3nf ----
-- order_lines_3nf doesn't have org_id directly, so we join through orders_3nf
-- Using a subquery in USING/WITH CHECK to check the parent order's org_id
CREATE POLICY order_lines_3nf_select ON staging.order_lines_3nf
  FOR SELECT
  USING (
    order_id IN (
      SELECT order_id FROM staging.orders_3nf
      WHERE org_id = current_setting('app.tenant_id', true)
    )
  );

CREATE POLICY order_lines_3nf_insert ON staging.order_lines_3nf
  FOR INSERT
  WITH CHECK (
    order_id IN (
      SELECT order_id FROM staging.orders_3nf
      WHERE org_id = current_setting('app.tenant_id', true)
    )
  );

CREATE POLICY order_lines_3nf_update ON staging.order_lines_3nf
  FOR UPDATE
  USING (
    order_id IN (
      SELECT order_id FROM staging.orders_3nf
      WHERE org_id = current_setting('app.tenant_id', true)
    )
  )
  WITH CHECK (
    order_id IN (
      SELECT order_id FROM staging.orders_3nf
      WHERE org_id = current_setting('app.tenant_id', true)
    )
  );

CREATE POLICY order_lines_3nf_delete ON staging.order_lines_3nf
  FOR DELETE
  USING (
    order_id IN (
      SELECT order_id FROM staging.orders_3nf
      WHERE org_id = current_setting('app.tenant_id', true)
    )
  );

-- ------------------------------------------------------------
-- 5. Grant DML permissions to app_connector
-- ------------------------------------------------------------
-- app_connector can only do DML; DDL requires migration_owner

GRANT SELECT, INSERT, UPDATE, DELETE ON staging.customers_3nf TO app_connector;
GRANT SELECT, INSERT, UPDATE, DELETE ON staging.products_3nf TO app_connector;
GRANT SELECT, INSERT, UPDATE, DELETE ON staging.orders_3nf TO app_connector;
GRANT SELECT, INSERT, UPDATE, DELETE ON staging.order_lines_3nf TO app_connector;

-- Grant usage on sequences (for auto-generated IDs if any)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA staging TO app_connector;
ALTER DEFAULT PRIVILEGES IN SCHEMA staging GRANT USAGE, SELECT ON SEQUENCES TO app_connector;

-- ------------------------------------------------------------
-- 6. Security audit: Verify RLS is forced
-- ------------------------------------------------------------
-- This query can be run to verify FORCE ROW LEVEL SECURITY is active
-- SELECT relname, relrowsecurity, relforcerowsecurity
-- FROM pg_class
-- WHERE relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'staging')
--   AND relkind = 'r';
-- Should show relrowsecurity = true AND relforcerowsecurity = true for all 4 tables

-- ------------------------------------------------------------
-- 7. Migration metadata
-- ------------------------------------------------------------
-- Migration: 005_rls_policies.sql
-- Description: Enable RLS with org_id isolation, create least-privilege roles
-- Depends on: 004_3nf_normalize.sql
-- Checksum: sha256 of this file content (run: sha256sum 005_rls_policies.sql)