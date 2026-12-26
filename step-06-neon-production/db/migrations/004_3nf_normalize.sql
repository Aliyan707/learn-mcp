-- =============================================================================
-- Migration 004: Normalize to Third Normal Form (3NF)
-- =============================================================================
-- Purpose: Eliminate transitive dependencies from 2NF tables.
--          In 2NF we already eliminated partial dependencies. Now we check for
--          transitive dependencies where non-key attributes depend on other
--          non-key attributes.
--
-- 2NF Analysis:
--   customers_2nf:   PK=customer_id, attrs={name, email, city} -- all depend on PK ✅
--   products_2nf:    PK=product_id, attrs={name, category, unit_price} -- all depend on PK ✅
--   orders_2nf:      PK=order_id, attrs={order_date, customer_id} -- all depend on PK ✅
--   order_lines_2nf: PK=(order_id, product_id), attrs={quantity, line_total}
--                     line_total is a stored fact (actual charged amount)
--                     quantity * unit_price (from products) = calculated line total
--                     Both are kept: stored fact + ability to verify calculation ✅
--
-- Conclusion: The 2NF schema is already in 3NF! No transitive dependencies exist
-- within tables. All non-key attributes depend only on their respective primary keys.
--
-- This migration creates the final 3NF tables (as copies of 2NF) to demonstrate
-- the normalization is complete and provide the canonical 3NF schema names.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Step 1: Create 3NF schema (idempotent)
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS staging;

-- -----------------------------------------------------------------------------
-- Step 2: Create customers_3nf (identical to 2NF - already 3NF)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staging.customers_3nf (
    customer_id   TEXT PRIMARY KEY,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_city  TEXT,
    created_at    TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.customers_3nf IS '3NF: Customer dimension - no transitive dependencies (PK=customer_id)';

-- -----------------------------------------------------------------------------
-- Step 3: Create products_3nf (identical to 2NF - already 3NF)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staging.products_3nf (
    product_id       TEXT PRIMARY KEY,
    product_name     TEXT NOT NULL,
    product_category TEXT NOT NULL,
    unit_price       NUMERIC(10,2),
    created_at       TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.products_3nf IS '3NF: Product dimension - no transitive dependencies (PK=product_id)';

-- -----------------------------------------------------------------------------
-- Step 4: Create orders_3nf (identical to 2NF - already 3NF)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staging.orders_3nf (
    order_id     TEXT PRIMARY KEY,
    order_date   DATE NOT NULL,
    customer_id  TEXT NOT NULL REFERENCES staging.customers_3nf(customer_id),
    created_at   TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.orders_3nf IS '3NF: Order header - no transitive dependencies (PK=order_id)';

-- -----------------------------------------------------------------------------
-- Step 5: Create order_lines_3nf (identical to 2NF - already 3NF)
--         line_total is the stored fact (actual amount charged)
--         unit_price lives in products_3nf, available for calculation/verification
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staging.order_lines_3nf (
    order_id    TEXT NOT NULL REFERENCES staging.orders_3nf(order_id),
    product_id  TEXT NOT NULL REFERENCES staging.products_3nf(product_id),
    quantity    INTEGER,
    line_total  NUMERIC(12,2),
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (order_id, product_id)
);

COMMENT ON TABLE staging.order_lines_3nf IS '3NF: Order line facts - line_total is stored fact - unit_price in products_3nf for verification';

-- -----------------------------------------------------------------------------
-- Step 6: Populate 3NF tables from 2NF tables
-- -----------------------------------------------------------------------------
INSERT INTO staging.customers_3nf (customer_id, customer_name, customer_email, customer_city)
SELECT customer_id, customer_name, customer_email, customer_city
FROM staging.customers_2nf;

INSERT INTO staging.products_3nf (product_id, product_name, product_category, unit_price)
SELECT product_id, product_name, product_category, unit_price
FROM staging.products_2nf;

INSERT INTO staging.orders_3nf (order_id, order_date, customer_id)
SELECT order_id, order_date, customer_id
FROM staging.orders_2nf;

INSERT INTO staging.order_lines_3nf (order_id, product_id, quantity, line_total)
SELECT order_id, product_id, quantity, line_total
FROM staging.order_lines_2nf;

-- -----------------------------------------------------------------------------
-- Step 7: Verification - Show row counts for each 3NF table
-- -----------------------------------------------------------------------------
SELECT 'customers_3nf' AS table_name, COUNT(*) AS row_count FROM staging.customers_3nf
UNION ALL
SELECT 'products_3nf', COUNT(*) FROM staging.products_3nf
UNION ALL
SELECT 'orders_3nf', COUNT(*) FROM staging.orders_3nf
UNION ALL
SELECT 'order_lines_3nf', COUNT(*) FROM staging.order_lines_3nf;

COMMIT;

-- =============================================================================
-- 3NF Normalization Summary:
-- =============================================================================
-- The 2NF schema was already in 3NF - no transitive dependencies existed within tables.
-- This migration creates the canonical 3NF table names as copies of 2NF.
--
-- Final Normalized Schema (Star Schema):
--   DIMENSION TABLES:
--     staging.customers_3nf(customer_id PK, customer_name, customer_email, customer_city)
--     staging.products_3nf(product_id PK, product_name, product_category, unit_price)
--   FACT TABLE:
--     staging.orders_3nf(order_id PK, order_date, customer_id FK)
--     staging.order_lines_3nf(order_id FK, product_id FK, quantity, line_total, PK(order_id, product_id))
--
-- Normalization Achieved:
--   1NF: Atomic values - multi-value cells split into separate rows
--   2NF: No partial dependencies - customer/product/order attributes in dimension tables
--   3NF: No transitive dependencies - all non-key attributes depend only on their PK
-- =============================================================================