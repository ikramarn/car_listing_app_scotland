/**
 * Root component for the Scotland Vehicle Marketplace mobile app.
 * Renders the OfflineIndicator and navigation stack.
 * Validates: Requirements 14.1, 14.2, 14.6
 */

import React from 'react';
import { SafeAreaView, StatusBar, StyleSheet } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AppNavigator } from './navigation/AppNavigator';

export function App(): React.ReactElement {
  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <SafeAreaView style={styles.root}>
          <StatusBar barStyle="dark-content" />
          <OfflineIndicator />
          <AppNavigator />
        </SafeAreaView>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
