import { Pool } from 'pg';

export interface PushPayload {
  recipientId: string;
  title: string;
  body: string;
}

/**
 * Push notification service.
 * Dispatches FCM/APNs push notifications asynchronously.
 * All failures are silently discarded — never propagated to the sender.
 */
export class PushService {
  constructor(private pool: Pool) {}

  /**
   * Send a push notification to all registered devices for a user.
   * Fire-and-forget — caller does not await. Failures are silently discarded.
   */
  async sendPushNotification(payload: PushPayload): Promise<void> {
    try {
      // Fetch device tokens for the recipient
      const result = await this.pool.query<{ token: string; platform: string }>(
        'SELECT token, platform FROM device_tokens WHERE user_id = $1',
        [payload.recipientId],
      );

      if (result.rows.length === 0) {
        // No registered devices — silently discard per Requirement 15.4
        return;
      }

      // In production, this would call FCM/APNs APIs.
      // For now, log and return (mock implementation).
      for (const device of result.rows) {
        await this.dispatchToProvider(device.platform, device.token, payload);
      }
    } catch {
      // Silently discard all push notification failures per design spec
    }
  }

  /**
   * Dispatch to the actual push provider. This is a no-op placeholder.
   * In production, use firebase-admin for FCM or @parse/node-apn for APNs.
   */
  private async dispatchToProvider(
    _platform: string,
    _token: string,
    _payload: PushPayload,
  ): Promise<void> {
    // No-op — real implementation would call FCM/APNs here
    // console.log(`[push] Sending to ${platform} device: ${token}`);
  }
}
