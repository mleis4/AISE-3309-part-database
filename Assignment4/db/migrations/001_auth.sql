-- 001_auth.sql: Better Auth tables (generated with scripts/print-auth-schema.js,
-- then edited). Better Auth's generator writes inline column REFERENCES, which
-- MySQL parses but silently ignores, so the foreign keys are written as table
-- constraints here. Native MySQL 8 and TiDB both accept this file.

CREATE TABLE auth_user (
  id            VARCHAR(36)  NOT NULL,
  name          VARCHAR(255) NOT NULL,
  email         VARCHAR(255) NOT NULL,
  emailVerified BOOLEAN      NOT NULL,
  image         TEXT,
  createdAt     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updatedAt     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_auth_user PRIMARY KEY (id),
  CONSTRAINT ak_auth_user_email UNIQUE (email)
);

CREATE TABLE auth_session (
  id        VARCHAR(36)  NOT NULL,
  expiresAt TIMESTAMP(3) NOT NULL,
  token     VARCHAR(255) NOT NULL,
  createdAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updatedAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ipAddress TEXT,
  userAgent TEXT,
  userId    VARCHAR(36)  NOT NULL,
  CONSTRAINT pk_auth_session PRIMARY KEY (id),
  CONSTRAINT ak_auth_session_token UNIQUE (token),
  CONSTRAINT fk_auth_session_user FOREIGN KEY (userId) REFERENCES auth_user (id) ON DELETE CASCADE
);

CREATE TABLE auth_account (
  id                    VARCHAR(36)  NOT NULL,
  accountId             TEXT         NOT NULL,
  providerId            TEXT         NOT NULL,
  userId                VARCHAR(36)  NOT NULL,
  accessToken           TEXT,
  refreshToken          TEXT,
  idToken               TEXT,
  accessTokenExpiresAt  TIMESTAMP(3) NULL,
  refreshTokenExpiresAt TIMESTAMP(3) NULL,
  scope                 TEXT,
  password              TEXT,
  createdAt             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updatedAt             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_auth_account PRIMARY KEY (id),
  CONSTRAINT fk_auth_account_user FOREIGN KEY (userId) REFERENCES auth_user (id) ON DELETE CASCADE
);

CREATE TABLE auth_verification (
  id         VARCHAR(36)  NOT NULL,
  identifier VARCHAR(255) NOT NULL,
  value      TEXT         NOT NULL,
  expiresAt  TIMESTAMP(3) NOT NULL,
  createdAt  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updatedAt  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_auth_verification PRIMARY KEY (id)
);

CREATE INDEX ix_auth_verification_identifier ON auth_verification (identifier);
