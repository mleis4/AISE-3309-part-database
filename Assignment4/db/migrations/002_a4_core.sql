-- 002_a4_core.sql: additive Assignment 4 tables on top of the A3 schema.
-- A3 tables (lower-case names from the dump) are reused, not replaced.
-- Every new table references A3 keys with the A3 conventions: composite part
-- key (ManufacturerName, Manufacturer_PartNum), BOM key (CustomerEmail, BOM_name),
-- ON UPDATE CASCADE so a renamed key follows.

-- Legacy profile fields the A4 app does not collect may be absent for new
-- accounts. A3 rows keep their values. Password is never used for A4 sign-in
-- (Better Auth stores its own hash in auth_account).
ALTER TABLE customer
  MODIFY Password     VARCHAR(255) NULL,
  MODIFY HouseAddress VARCHAR(100) NULL,
  MODIFY City         VARCHAR(50)  NULL,
  MODIFY Province     VARCHAR(50)  NULL,
  MODIFY Country      VARCHAR(56)  NULL,
  MODIFY PostCode     VARCHAR(10)  NULL;

-- Better Auth user -> A3 customer
CREATE TABLE app_account (
  auth_user_id   VARCHAR(36)  NOT NULL,
  customer_email VARCHAR(254) NOT NULL,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_app_account PRIMARY KEY (auth_user_id),
  CONSTRAINT ak_app_account_email UNIQUE (customer_email),
  CONSTRAINT fk_app_account_user FOREIGN KEY (auth_user_id)
    REFERENCES auth_user (id) ON DELETE CASCADE,
  CONSTRAINT fk_app_account_customer FOREIGN KEY (customer_email)
    REFERENCES customer (Email) ON DELETE CASCADE ON UPDATE CASCADE
);

-- Opaque BOM id + optimistic-concurrency revision for each (CustomerEmail, BOM_name)
CREATE TABLE a4_bom_meta (
  bom_id         VARCHAR(32)  NOT NULL,
  CustomerEmail  VARCHAR(254) NOT NULL,
  BOM_name       VARCHAR(100) NOT NULL,
  revision       INTEGER      NOT NULL DEFAULT 1,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_a4_bom_meta PRIMARY KEY (bom_id),
  CONSTRAINT ak_a4_bom_meta_bom UNIQUE (CustomerEmail, BOM_name),
  CONSTRAINT fk_a4_bom_meta_bom FOREIGN KEY (CustomerEmail, BOM_name)
    REFERENCES bom (CustomerEmail, BOM_name) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT ck_a4_bom_meta_rev CHECK (revision >= 1)
);

-- Backfill every A3 BOM with an opaque id (hex digest of the key plus a UUID)
INSERT INTO a4_bom_meta (bom_id, CustomerEmail, BOM_name)
SELECT SUBSTRING(SHA2(CONCAT(CustomerEmail, '|', BOM_name, '|', UUID()), 256), 1, 20),
       CustomerEmail, BOM_name
FROM bom;

-- Manual entries and unmatched CSV rows, kept with the workspace until resolved
CREATE TABLE a4_draft_line (
  draft_id          INTEGER       NOT NULL AUTO_INCREMENT,
  bom_id            VARCHAR(32)   NOT NULL,
  label             VARCHAR(200)  NOT NULL,
  quantity          INTEGER       NOT NULL,
  manufacturer_hint VARCHAR(60),
  mpn_hint          VARCHAR(60),
  note              VARCHAR(500),
  created_at        TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_a4_draft_line PRIMARY KEY (draft_id),
  CONSTRAINT fk_a4_draft_line_bom FOREIGN KEY (bom_id)
    REFERENCES a4_bom_meta (bom_id) ON DELETE CASCADE,
  CONSTRAINT ck_a4_draft_line_qty CHECK (quantity > 0)
);

-- Optional sourcing details for an A3 listing (kept beside it, A3 table unchanged)
CREATE TABLE a4_listing_ext (
  DistributorName     VARCHAR(60)   NOT NULL,
  Distributor_PartNum VARCHAR(60)   NOT NULL,
  product_url         VARCHAR(2048),
  currency            CHAR(3)       NOT NULL DEFAULT 'CAD',
  source_type         VARCHAR(30)   NOT NULL DEFAULT 'planning_estimate',
  min_order           INTEGER       NOT NULL DEFAULT 1,
  order_multiple      INTEGER       NOT NULL DEFAULT 1,
  stock_unknown       BOOLEAN       NOT NULL DEFAULT FALSE,
  checked_at          DATE,
  CONSTRAINT pk_a4_listing_ext PRIMARY KEY (DistributorName, Distributor_PartNum),
  CONSTRAINT fk_a4_listing_ext_listing FOREIGN KEY (DistributorName, Distributor_PartNum)
    REFERENCES listing (DistributorName, Distributor_PartNum) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT ck_a4_listing_ext_moq CHECK (min_order >= 1 AND order_multiple >= 1)
);

-- A saved manual planning quote for one BOM line. At most one choice per line:
-- the app clears the matching bomselection row in the same transaction.
CREATE TABLE a4_manual_quote (
  bom_id               VARCHAR(32)   NOT NULL,
  ManufacturerName     VARCHAR(60)   NOT NULL,
  Manufacturer_PartNum VARCHAR(60)   NOT NULL,
  distributor          VARCHAR(60)   NOT NULL,
  unit_price           DECIMAL(10,2) NOT NULL,
  currency             CHAR(3)       NOT NULL DEFAULT 'CAD',
  shipping_estimate    DECIMAL(10,2),
  product_url          VARCHAR(2048),
  estimate_type        VARCHAR(30)   NOT NULL DEFAULT 'planning_estimate',
  updated_at           TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_a4_manual_quote PRIMARY KEY (bom_id, ManufacturerName, Manufacturer_PartNum),
  CONSTRAINT fk_a4_manual_quote_bom FOREIGN KEY (bom_id)
    REFERENCES a4_bom_meta (bom_id) ON DELETE CASCADE,
  CONSTRAINT fk_a4_manual_quote_part FOREIGN KEY (ManufacturerName, Manufacturer_PartNum)
    REFERENCES part (ManufacturerName, Manufacturer_PartNum) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT ck_a4_manual_quote_price CHECK (unit_price >= 0 AND (shipping_estimate IS NULL OR shipping_estimate >= 0))
);

-- Named collaborators. Owner is derived from the BOM key, never stored here.
CREATE TABLE a4_bom_access (
  bom_id     VARCHAR(32) NOT NULL,
  account_id VARCHAR(36) NOT NULL,
  role       VARCHAR(10) NOT NULL DEFAULT 'viewer',
  granted_at TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_a4_bom_access PRIMARY KEY (bom_id, account_id),
  CONSTRAINT fk_a4_bom_access_bom FOREIGN KEY (bom_id)
    REFERENCES a4_bom_meta (bom_id) ON DELETE CASCADE,
  CONSTRAINT fk_a4_bom_access_account FOREIGN KEY (account_id)
    REFERENCES auth_user (id) ON DELETE CASCADE,
  CONSTRAINT ck_a4_bom_access_role CHECK (role IN ('viewer', 'editor'))
);
CREATE INDEX ix_a4_bom_access_account ON a4_bom_access (account_id);

-- Public publication of a BOM: opaque guest token, visibility and a frozen snapshot.
-- Title/description live in the A3 sharedproject row for the same BOM.
CREATE TABLE a4_publication (
  publication_id INTEGER      NOT NULL AUTO_INCREMENT,
  bom_id         VARCHAR(32)  NOT NULL,
  token          VARCHAR(40)  NOT NULL,
  visibility     VARCHAR(12)  NOT NULL,
  category       VARCHAR(30)  NOT NULL,
  published_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_a4_publication PRIMARY KEY (publication_id),
  CONSTRAINT ak_a4_publication_bom UNIQUE (bom_id),
  CONSTRAINT ak_a4_publication_token UNIQUE (token),
  CONSTRAINT fk_a4_publication_bom FOREIGN KEY (bom_id)
    REFERENCES a4_bom_meta (bom_id) ON DELETE CASCADE,
  CONSTRAINT ck_a4_publication_vis CHECK (visibility IN ('link', 'marketplace'))
);
CREATE INDEX ix_a4_publication_vis ON a4_publication (visibility, category);

-- Snapshot rows: only publishable fields, copied at publish time
CREATE TABLE a4_publication_line (
  publication_id       INTEGER       NOT NULL,
  position             INTEGER       NOT NULL,
  ManufacturerName     VARCHAR(60)   NOT NULL,
  Manufacturer_PartNum VARCHAR(60)   NOT NULL,
  part_name            VARCHAR(100)  NOT NULL,
  quantity             INTEGER       NOT NULL,
  supplier_name        VARCHAR(60),
  supplier_url         VARCHAR(2048),
  CONSTRAINT pk_a4_publication_line PRIMARY KEY (publication_id, ManufacturerName, Manufacturer_PartNum),
  CONSTRAINT fk_a4_publication_line_pub FOREIGN KEY (publication_id)
    REFERENCES a4_publication (publication_id) ON DELETE CASCADE,
  CONSTRAINT fk_a4_publication_line_part FOREIGN KEY (ManufacturerName, Manufacturer_PartNum)
    REFERENCES part (ManufacturerName, Manufacturer_PartNum) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_a4_publication_line_qty CHECK (quantity > 0)
);

-- Gemini review requests for a server-enforced quota
CREATE TABLE a4_review_usage (
  usage_id   INTEGER     NOT NULL AUTO_INCREMENT,
  account_id VARCHAR(36) NOT NULL,
  bom_id     VARCHAR(32),
  outcome    VARCHAR(20) NOT NULL,
  created_at TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_a4_review_usage PRIMARY KEY (usage_id),
  CONSTRAINT fk_a4_review_usage_account FOREIGN KEY (account_id)
    REFERENCES auth_user (id) ON DELETE CASCADE
);
CREATE INDEX ix_a4_review_usage_account ON a4_review_usage (account_id, created_at);
CREATE INDEX ix_a4_review_usage_time ON a4_review_usage (created_at);
