-- AI features (smart import, substitutes, assistant) share the review usage
-- table. feature separates the quotas; existing rows are reviews. The other
-- columns record which provider, model and prompt version ran and what it cost.
ALTER TABLE a4_review_usage
  ADD COLUMN feature        VARCHAR(20)  NOT NULL DEFAULT 'review',
  ADD COLUMN provider       VARCHAR(20)  NULL,
  ADD COLUMN model          VARCHAR(80)  NULL,
  ADD COLUMN prompt_version VARCHAR(40)  NULL,
  ADD COLUMN input_tokens   INTEGER      NULL,
  ADD COLUMN output_tokens  INTEGER      NULL,
  ADD COLUMN cost_micros    INTEGER      NULL,
  ADD COLUMN latency_ms     INTEGER      NULL,
  ADD CONSTRAINT ck_a4_review_usage_tokens CHECK (input_tokens IS NULL OR input_tokens >= 0);
CREATE INDEX ix_a4_review_usage_feature ON a4_review_usage (feature, account_id, created_at);
