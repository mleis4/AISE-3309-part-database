import { query } from '../db/pool.js';

/*
 * Part reviews on the unchanged A3 `review` table.
 * C1: StarRating 1..5 (CHECK). C6: one review per customer per part (the PK
 * CustomerEmail + ManufacturerName + Manufacturer_PartNum), enforced by the
 * upsert below. Reviewers are shown as "First L." and never by email.
 */
const KEY = 'ManufacturerName = ? AND Manufacturer_PartNum = ?';

export async function partExists(manufacturer, mpn) {
  const rows = await query(`SELECT 1 FROM part WHERE ${KEY}`, [manufacturer, mpn]);
  return rows.length > 0;
}

/** Summary (A2 /AvgStarRating), histogram, top 20 reviews and the user's own review. */
export async function partReviews(manufacturer, mpn, customerEmail, limit = 20) {
  const [summary] = await query(
    `SELECT ROUND(AVG(StarRating), 1) AS avg, COUNT(*) AS n,
            SUM(StarRating = 1) AS s1, SUM(StarRating = 2) AS s2, SUM(StarRating = 3) AS s3,
            SUM(StarRating = 4) AS s4, SUM(StarRating = 5) AS s5
       FROM review WHERE ${KEY}`, [manufacturer, mpn]);
  // A3 reviews carry no timestamp, so "top" means the longest written reviews first.
  const rows = await query(
    `SELECT CONCAT(c.FirstName, ' ', LEFT(c.LastName, 1), '.') AS reviewer, r.StarRating AS stars,
            r.ReviewText AS text, (r.CustomerEmail = ?) AS mine
       FROM review r JOIN customer c ON c.Email = r.CustomerEmail
      WHERE r.ManufacturerName = ? AND r.Manufacturer_PartNum = ?
      ORDER BY CHAR_LENGTH(COALESCE(r.ReviewText, '')) DESC, r.StarRating DESC, c.FirstName
      LIMIT ${Number(limit)}`, [customerEmail || '', manufacturer, mpn]);
  let mine = null;
  if (customerEmail) {
    const own = await query(`SELECT StarRating AS stars, ReviewText AS text FROM review WHERE CustomerEmail = ? AND ${KEY}`,
      [customerEmail, manufacturer, mpn]);
    if (own.length) mine = { stars: Number(own[0].stars), text: own[0].text };
  }
  const n = Number(summary.n);
  return {
    manufacturer, mpn,
    avgStarRating: summary.avg === null ? null : Number(summary.avg),
    reviewCount: n,
    histogram: { 1: Number(summary.s1 || 0), 2: Number(summary.s2 || 0), 3: Number(summary.s3 || 0), 4: Number(summary.s4 || 0), 5: Number(summary.s5 || 0) },
    reviews: rows.map((r) => ({ reviewer: r.reviewer, stars: Number(r.stars), text: r.text, mine: Boolean(Number(r.mine)) })),
    mine,
  };
}

/** Create or replace the customer's review of a part (C6 via the primary key). */
export async function upsertReview(customerEmail, manufacturer, mpn, stars, text) {
  await query(
    `INSERT INTO review (CustomerEmail, ManufacturerName, Manufacturer_PartNum, ReviewText, StarRating)
     VALUES (?, ?, ?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE ReviewText = new.ReviewText, StarRating = new.StarRating`,
    [customerEmail, manufacturer, mpn, text, stars]);
}

export async function deleteReview(customerEmail, manufacturer, mpn) {
  const res = await query(`DELETE FROM review WHERE CustomerEmail = ? AND ${KEY}`, [customerEmail, manufacturer, mpn]);
  return res.affectedRows > 0;
}
