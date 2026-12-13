-- Migration 0001: Flat Sales Staging Table
-- Purpose: Creates the staging schema and flat_sales table representing an unnormalized,
-- messy business spreadsheet with one calendar year of sales history.
-- This demonstrates database anomalies (1NF, 2NF, 3NF violations) before normalization.

-- 1. Create staging schema
CREATE SCHEMA IF NOT EXISTS staging;

-- 2. Create the unnormalized flat sales table
-- Represents a flat spreadsheet export where each row is an order line item,
-- with customer details, product details, and order details repeated on every row.
CREATE TABLE IF NOT EXISTS staging.flat_sales (
    row_id SERIAL PRIMARY KEY,
    org_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    order_date DATE NOT NULL,
    customer_id TEXT,
    customer_name TEXT,
    customer_email TEXT,
    customer_city TEXT,
    product_id TEXT,
    product_name TEXT,
    product_category TEXT,
    unit_price NUMERIC(10,2),
    quantity INTEGER,
    line_total NUMERIC(10,2)
);

-- 3. Insert realistic sales records spanning January 2024 to December 2024 for demo org 'org-demo-123'
-- Demonstrates:
-- - Repeated customer data across orders (2NF/3NF violation)
-- - Repeated product data across orders (2NF violation)
-- - Multi-value cells with comma-separated items in two rows (1NF violation)
-- - Update anomaly (inconsistent customer city across orders)
-- - Delete anomaly (single-order customer CUST-104 and single-order product PROD-207)
-- - Insert anomaly (inability to store catalog products or registered customers without an order)
INSERT INTO staging.flat_sales (
    org_id, order_id, order_date,
    customer_id, customer_name, customer_email, customer_city,
    product_id, product_name, product_category,
    unit_price, quantity, line_total
) VALUES
-- Month 1 (January 2024)
('org-demo-123', 'ORD-2024-001', '2024-01-12', 'CUST-101', 'Apex Hardware', 'alex@apexhardware.com', 'Chicago', 'PROD-201', 'Heavy Duty Bolt Pack', 'Fasteners', 12.50, 10, 125.00),
('org-demo-123', 'ORD-2024-001', '2024-01-12', 'CUST-101', 'Apex Hardware', 'alex@apexhardware.com', 'Chicago', 'PROD-203', 'Safety Goggles Clear', 'Safety Gear', 8.75, 4, 35.00),
('org-demo-123', 'ORD-2024-002', '2024-01-25', 'CUST-102', 'Beacon Retail', 'billing@beaconretail.com', 'New York', 'PROD-202', 'Industrial Drill Bit Set', 'Power Tools', 45.00, 2, 90.00),

-- Month 2 (February 2024)
('org-demo-123', 'ORD-2024-003', '2024-02-08', 'CUST-102', 'Beacon Retail', 'billing@beaconretail.com', 'New York', 'PROD-204', 'High-Torque Impact Wrench', 'Power Tools', 120.00, 1, 120.00),
('org-demo-123', 'ORD-2024-003', '2024-02-08', 'CUST-102', 'Beacon Retail', 'billing@beaconretail.com', 'New York', 'PROD-206', 'Kevlar Work Gloves L', 'Safety Gear', 18.50, 6, 111.00),

-- Month 3 (March 2024)
('org-demo-123', 'ORD-2024-004', '2024-03-05', 'CUST-101', 'Apex Hardware', 'alex@apexhardware.com', 'Chicago', 'PROD-202', 'Industrial Drill Bit Set', 'Power Tools', 45.00, 3, 135.00),
('org-demo-123', 'ORD-2024-005', '2024-03-19', 'CUST-103', 'Crestview Goods', 'procurement@crestview.com', 'Austin', 'PROD-201', 'Heavy Duty Bolt Pack', 'Fasteners', 12.50, 25, 312.50),

-- Month 4 (April 2024) - Single order for CUST-104 (Demonstrates Delete Anomaly)
('org-demo-123', 'ORD-2024-006', '2024-04-11', 'CUST-104', 'Driftwood Supply', 'dave@driftwoodsupply.com', 'Seattle', 'PROD-205', 'Steel Measuring Tape 25ft', 'Hand Tools', 15.00, 4, 60.00),
('org-demo-123', 'ORD-2024-007', '2024-04-22', 'CUST-105', 'Echo Logistics', 'elena@echologistics.com', 'Denver', 'PROD-203', 'Safety Goggles Clear', 'Safety Gear', 8.75, 12, 105.00),

-- Month 5 (May 2024) - Multi-value cell violating 1NF (repeating group / multiple products in one cell)
('org-demo-123', 'ORD-2024-008', '2024-05-09', 'CUST-102', 'Beacon Retail', 'billing@beaconretail.com', 'New York', 'PROD-201, PROD-203', 'Heavy Duty Bolt Pack, Safety Goggles Clear', 'Fasteners, Safety Gear', NULL, NULL, 33.75),
('org-demo-123', 'ORD-2024-009', '2024-05-27', 'CUST-101', 'Apex Hardware', 'alex@apexhardware.com', 'Chicago', 'PROD-206', 'Kevlar Work Gloves L', 'Safety Gear', 18.50, 5, 92.50),

-- Month 6 (June 2024)
('org-demo-123', 'ORD-2024-010', '2024-06-14', 'CUST-106', 'Falcon Dynamics', 'frank@falcondynamics.com', 'Atlanta', 'PROD-204', 'High-Torque Impact Wrench', 'Power Tools', 120.00, 2, 240.00),
('org-demo-123', 'ORD-2024-010', '2024-06-14', 'CUST-106', 'Falcon Dynamics', 'frank@falcondynamics.com', 'Atlanta', 'PROD-202', 'Industrial Drill Bit Set', 'Power Tools', 45.00, 4, 180.00),

-- Month 7 (July 2024)
('org-demo-123', 'ORD-2024-011', '2024-07-03', 'CUST-103', 'Crestview Goods', 'procurement@crestview.com', 'Austin', 'PROD-205', 'Steel Measuring Tape 25ft', 'Hand Tools', 15.00, 8, 120.00),
('org-demo-123', 'ORD-2024-012', '2024-07-21', 'CUST-105', 'Echo Logistics', 'elena@echologistics.com', 'Denver', 'PROD-201', 'Heavy Duty Bolt Pack', 'Fasteners', 12.50, 15, 187.50),

-- Month 8 (August 2024)
('org-demo-123', 'ORD-2024-013', '2024-08-16', 'CUST-102', 'Beacon Retail', 'billing@beaconretail.com', 'New York', 'PROD-203', 'Safety Goggles Clear', 'Safety Gear', 8.75, 20, 175.00),
('org-demo-123', 'ORD-2024-014', '2024-08-30', 'CUST-106', 'Falcon Dynamics', 'frank@falcondynamics.com', 'Atlanta', 'PROD-201', 'Heavy Duty Bolt Pack', 'Fasteners', 12.50, 30, 375.00),

-- Month 9 (September 2024) - Second multi-value cell violating 1NF
('org-demo-123', 'ORD-2024-015', '2024-09-11', 'CUST-103', 'Crestview Goods', 'procurement@crestview.com', 'Austin', 'PROD-205, PROD-206', 'Steel Measuring Tape 25ft, Kevlar Work Gloves L', 'Hand Tools, Safety Gear', NULL, NULL, 33.50),
('org-demo-123', 'ORD-2024-016', '2024-09-26', 'CUST-105', 'Echo Logistics', 'elena@echologistics.com', 'Denver', 'PROD-204', 'High-Torque Impact Wrench', 'Power Tools', 120.00, 1, 120.00),

-- Month 10 (October 2024) - Update Anomaly demonstration: Apex Hardware has inconsistent city 'Evanston'
('org-demo-123', 'ORD-2024-017', '2024-10-08', 'CUST-101', 'Apex Hardware', 'alex@apexhardware.com', 'Evanston', 'PROD-201', 'Heavy Duty Bolt Pack', 'Fasteners', 12.50, 12, 150.00),
('org-demo-123', 'ORD-2024-018', '2024-10-23', 'CUST-102', 'Beacon Retail', 'billing@beaconretail.com', 'New York', 'PROD-206', 'Kevlar Work Gloves L', 'Safety Gear', 18.50, 8, 148.00),

-- Month 11 (November 2024) - Price Update Anomaly: PROD-202 price increased to 48.00 in catalog
('org-demo-123', 'ORD-2024-019', '2024-11-04', 'CUST-103', 'Crestview Goods', 'procurement@crestview.com', 'Austin', 'PROD-202', 'Industrial Drill Bit Set', 'Power Tools', 48.00, 5, 240.00),
('org-demo-123', 'ORD-2024-020', '2024-11-18', 'CUST-106', 'Falcon Dynamics', 'frank@falcondynamics.com', 'Atlanta', 'PROD-205', 'Steel Measuring Tape 25ft', 'Hand Tools', 15.00, 10, 150.00),

-- Month 12 (December 2024) - Single order for PROD-207 (Demonstrates Delete Anomaly for product)
('org-demo-123', 'ORD-2024-021', '2024-12-05', 'CUST-101', 'Apex Hardware', 'alex@apexhardware.com', 'Evanston', 'PROD-203', 'Safety Goggles Clear', 'Safety Gear', 8.75, 15, 131.25),
('org-demo-123', 'ORD-2024-022', '2024-12-19', 'CUST-105', 'Echo Logistics', 'elena@echologistics.com', 'Denver', 'PROD-207', 'Precision Level 48in', 'Hand Tools', 65.00, 2, 130.00);
