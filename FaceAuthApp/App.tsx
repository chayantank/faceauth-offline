/**
 * FaceAuth: face recognition on the phone, without a connection
 *
 * Main application entry point.
 * Sets up navigation, theming, and global providers.
 *
 * @format
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';

import { AppNavigator } from './src/navigation/AppNavigator';
import { eraseEverything, initializeStore } from './src/storage/SecureDB';
import { startAutoSync } from './src/sync/SyncManager';

// ─── Dark Theme ──────────────────────────────────────────────────────────────

const FaceAuthDarkTheme = {
  ...DefaultTheme,
  dark: true,
  colors: {
    ...DefaultTheme.colors,
    primary: '#00D9FF',
    background: '#0B1120',
    card: '#131B2E',
    text: '#FFFFFF',
    border: '#1E293B',
    notification: '#FFB800',
  },
};

// ─── App Component ───────────────────────────────────────────────────────────

function App(): React.JSX.Element {
  const [isInitialized, setIsInitialized] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  const open = useCallback(async () => {
    setInitError(null);
    try {
      await initializeStore();
      setIsInitialized(true);
    } catch (error) {
      setInitError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    open();
  }, [open]);

  useEffect(() => (isInitialized ? startAutoSync() : undefined), [isInitialized]);

  const confirmErase = () =>
    Alert.alert('Erase everything?', 'All enrolled people and logs will be gone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Erase',
        style: 'destructive',
        onPress: () => eraseEverything().then(open, e => setInitError(String(e))),
      },
    ]);

  if (initError) {
    return (
      <SafeAreaProvider>
        <View style={styles.errorContainer}>
          <StatusBar barStyle="light-content" backgroundColor="#0B1120" />
          <Text style={styles.errorIcon}>⚠️</Text>
          <Text style={styles.errorTitle}>The saved data could not be opened</Text>
          <Text style={styles.errorMessage}>{initError}</Text>
          <TouchableOpacity style={styles.errorButton} onPress={open}>
            <Text style={styles.errorButtonText}>Try again</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.errorButton} onPress={confirmErase}>
            <Text style={styles.errorTitle}>Erase and start afresh</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaProvider>
    );
  }

  if (!isInitialized) {
    return (
      <SafeAreaProvider>
        <View style={styles.loadingContainer}>
          <StatusBar barStyle="light-content" backgroundColor="#0B1120" />
          <Text style={styles.loadingIcon}>🔐</Text>
          <Text style={styles.loadingTitle}>FaceAuth</Text>
          <Text style={styles.loadingSubtitle}>Opening the storage…</Text>
          <ActivityIndicator size="large" color="#00D9FF" style={styles.spinner} />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" backgroundColor="#0B1120" />
      <NavigationContainer theme={FaceAuthDarkTheme}>
        <AppNavigator />
      </NavigationContainer>
    </SafeAreaProvider>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: '#0B1120',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  loadingIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  loadingTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 8,
  },
  loadingSubtitle: {
    fontSize: 14,
    color: '#94A3B8',
    marginBottom: 24,
  },
  spinner: {
    marginTop: 8,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: '#0B1120',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  errorIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  errorTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FF4444',
    marginBottom: 12,
  },
  errorButton: {
    marginTop: 24,
    padding: 8,
  },
  errorButtonText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#00D9FF',
  },
  errorMessage: {
    fontSize: 14,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 20,
  },
});

export default App;
