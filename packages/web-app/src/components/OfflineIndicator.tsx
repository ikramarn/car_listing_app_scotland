/**
 * Banner displayed at the top of the page when the browser is offline.
 * Informs the user that displayed data may be stale.
 * Validates: Requirements 14.6
 */

import React from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator(): React.ReactElement | null {
  const { isOnline } = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      style={{
        backgroundColor: '#dc2626',
        color: '#ffffff',
        padding: '8px 16px',
        textAlign: 'center',
        fontSize: '14px',
        fontWeight: 600,
      }}
    >
      You are offline. Data shown may be stale.
    </div>
  );
}
