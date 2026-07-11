import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator(): React.ReactElement | null {
  const { isOnline } = useOnlineStatus();

  if (isOnline) return null;

  return (
    <View style={styles.container} accessibilityRole="alert">
      <Text style={styles.text}>You are offline. Data shown may be stale.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#dc2626',
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  text: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
});
