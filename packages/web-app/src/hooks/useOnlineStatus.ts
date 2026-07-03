/**
 * Hook that monitors browser connectivity using navigator.onLine and event listeners.
 * Returns { isOnline: boolean } reflecting the current network state.
 * Compatible with last 2 major versions of Chrome, Safari, Firefox, Edge.
 * Validates: Requirements 14.3, 14.5, 14.6
 */

import { useEffect, useState } from 'react';

export interface OnlineStatus {
  isOnline: boolean;
}

export function useOnlineStatus(): OnlineStatus {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof window !== 'undefined' ? window.navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return { isOnline };
}
