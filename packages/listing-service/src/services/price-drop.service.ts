import { pool } from '../db';
import { Pool } from 'pg';

/**
 * Price-drop detection and notification dispatch service.
 *
 * When a listing's asking_price is updated, detects if the price dropped ≥5%
 * from the last notified price. If so, sends push notifications to all users
 * who liked that listing.
 *
 * Requirements: 15.2, 15.3, 15.4
 */

/** Minimum percentage drop to trigger notifications */
const PRICE_DROP_THRESHOLD_PERCENT = 5;

/**
 * Pool for connecting to chat_db to read device_tokens.
 * In production, this would be configured separately from listing_db.
 */
let chatDbPool: Pool | null = null;

export function getChatDbPool(): Pool {
  if (!chatDbPool) {
    chatDbPool = new Pool({
      connectionString: process.env['CHAT_DATABASE_URL'] ?? process.env['DATABASE_URL'],
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      max: 5,
    });
    chatDbPool.on('error', (err) => {
      console.error('[price-drop] chat_db pool error', err);
    });
  }
  return chatDbPool;
}

/**
 * Replace the chat DB pool singleton (for testing).
 */
export function setChatDbPool(p: Pool): void {
  chatDbPool = p;
}

/**
 * Sends a push notification to a device token.
 * Fire-and-forget — failures are silently discarded (Requirement 15.4).
 */
async function sendPushNotification(
  deviceToken: string,
  _platform: string,
  title: string,
  body: string,
): Promise<void> {
  try {
    // In production, this would call FCM or APNs.
    // For now, we log and discard. Failures are silently swallowed.
    console.log(`[push] Sending to ${deviceToken}: ${title} - ${body}`);
  } catch {
    // Silent discard per Requirement 15.4
  }
}

/**
 * Handles a price update for a listing.
 * Called from updateListing() in listing.service.ts when asking_price changes.
 *
 * Steps:
 *  1. Query listing_price_history for the most recent row with notified_at IS NOT NULL
 *     If no previous notified price exists, use the listing's original asking_price
 *  2. Calculate: dropPercent = (lastNotifiedPrice - newPrice) / lastNotifiedPrice * 100
 *  3. If dropPercent >= 5:
 *     a. Insert a new row into listing_price_history with current price and notified_at = NOW()
 *     b. Query all user_ids from the likes table for this listing
 *     c. For each user: query device_tokens (from chat_db); if token exists, send push notification
 *     d. Push notifications are fire-and-forget (silent discard on failure)
 *  4. If dropPercent < 5: insert row without notified_at (tracking only)
 */
export async function handlePriceUpdate(listingId: string, newPrice: number): Promise<void> {
  // ── 1. Get the last notified price ──────────────────────────────────────────
  const lastNotifiedResult = await pool.query<{ asking_price: string }>(
    `SELECT asking_price
     FROM listing_price_history
     WHERE listing_id = $1 AND notified_at IS NOT NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [listingId],
  );

  let lastNotifiedPrice: number;

  if (lastNotifiedResult.rows.length > 0) {
    lastNotifiedPrice = parseFloat(lastNotifiedResult.rows[0]!.asking_price);
  } else {
    // No previous notified price — use the listing's original asking_price
    const listingResult = await pool.query<{ asking_price: string }>(
      `SELECT asking_price FROM listings WHERE id = $1`,
      [listingId],
    );
    if (listingResult.rows.length === 0) return;
    lastNotifiedPrice = parseFloat(listingResult.rows[0]!.asking_price);
  }

  // ── 2. Calculate drop percentage ────────────────────────────────────────────
  if (lastNotifiedPrice <= 0) return;
  const dropPercent = ((lastNotifiedPrice - newPrice) / lastNotifiedPrice) * 100;

  // ── 3. Drop >= 5%: notify users who liked this listing ─────────────────────
  if (dropPercent >= PRICE_DROP_THRESHOLD_PERCENT) {
    // 3a. Insert price history with notified_at
    await pool.query(
      `INSERT INTO listing_price_history (listing_id, asking_price, notified_at)
       VALUES ($1, $2, NOW())`,
      [listingId, newPrice],
    );

    // 3b. Query all users who liked this listing
    const likesResult = await pool.query<{ user_id: string }>(
      `SELECT user_id FROM likes WHERE listing_id = $1`,
      [listingId],
    );

    if (likesResult.rows.length === 0) return;

    // Get listing title for notification message
    const titleResult = await pool.query<{ make: string | null; model: string | null; year: number | null }>(
      `SELECT make, model, year FROM listings WHERE id = $1`,
      [listingId],
    );
    const listing = titleResult.rows[0];
    const listingTitle = listing
      ? [listing.year, listing.make, listing.model].filter(Boolean).join(' ') || 'Vehicle'
      : 'Vehicle';

    // 3c. For each user, send push notification (fire-and-forget)
    const chatDb = getChatDbPool();
    for (const row of likesResult.rows) {
      try {
        const tokensResult = await chatDb.query<{ token: string; platform: string }>(
          `SELECT token, platform FROM device_tokens WHERE user_id = $1`,
          [row.user_id],
        );

        for (const tokenRow of tokensResult.rows) {
          // 3d. Fire-and-forget — silent discard on failure
          void sendPushNotification(
            tokenRow.token,
            tokenRow.platform,
            'Price Drop!',
            `${listingTitle} is now £${newPrice.toFixed(2)}`,
          );
        }
      } catch {
        // Silent discard per Requirement 15.4
      }
    }
  } else {
    // ── 4. Drop < 5%: tracking-only row without notified_at ──────────────────
    await pool.query(
      `INSERT INTO listing_price_history (listing_id, asking_price)
       VALUES ($1, $2)`,
      [listingId, newPrice],
    );
  }
}
