-- 004_catalogue_indexes.sql: keep the Marketplace fast with 100+ published projects.
-- Additive: one secondary index, no table or column changes. (The catalogue
-- already has A3's ix_Part_Category and ix_Listing_Part_Price.)
CREATE INDEX ix_a4_publication_published ON a4_publication (visibility, published_at);
