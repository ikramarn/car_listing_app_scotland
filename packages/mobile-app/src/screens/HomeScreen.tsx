/**
 * Placeholder Home Screen for the Scotland Vehicle Marketplace mobile app.
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export function HomeScreen(): React.ReactElement {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Scotland Vehicle Marketplace</Text>
      <Text style={styles.subtitle}>Browse vehicles for sale across Scotland</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#6b7280',
  },
});
