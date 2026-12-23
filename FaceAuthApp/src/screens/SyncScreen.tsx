/**
 * @file SyncScreen.tsx
 * @description The upload address, waiting logs, and uploading or deleting them.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

import { StatusBadge } from '../components/StatusBadge';
import { getStore } from '../storage/SecureDB';
import { sync } from '../sync/SyncManager';

const COLORS = {
  bg: '#0B1120',
  accent: '#00D9FF',
  amber: '#FFB800',
  success: '#00E676',
  danger: '#FF5252',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255, 255, 255, 0.55)',
  cardBg: 'rgba(255, 255, 255, 0.06)',
  cardBorder: 'rgba(255, 255, 255, 0.08)',
};

export const SyncScreen: React.FC = () => {
  const store = getStore();
  const [isOnline, setIsOnline] = useState(false);
  const [saved, setSaved] = useState(() => store.settings().syncAddress);
  const [address, setAddress] = useState(saved ?? '');
  const [waiting, setWaiting] = useState(() => store.logs().length);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => NetInfo.addEventListener(state => setIsOnline(state.isConnected ?? false)), []);

  const save = () => {
    try {
      store.setSyncAddress(address);
      const { syncAddress } = store.settings();
      setSaved(syncAddress);
      setMessage(syncAddress ? 'Address saved' : 'Uploads are off');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const upload = useCallback(async () => {
    setUploading(true);
    setMessage(null);
    try {
      const result = await sync();
      if (result) {
        setMessage(
          result.error
            ? `${result.uploaded} uploaded, then: ${result.error}. The other logs stay on this phone.`
            : `${result.uploaded} uploaded`,
        );
      }
    } catch (e) {
      setMessage(String(e));
    } finally {
      setWaiting(getStore().logs().length);
      setUploading(false);
    }
  }, []);

  const deleteLogs = () => {
    const logs = store.logs();
    Alert.alert('Delete logs?', `${logs.length} logs will be gone. They were not uploaded.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          store.deleteLogs(logs.map(l => l.id));
          setWaiting(store.logs().length);
        },
      },
    ]);
  };

  const canUpload = saved !== null && isOnline && waiting > 0 && !uploading;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>{saved ? 'Uploads are on' : 'Offline only'}</Text>
          <StatusBadge
            status={isOnline ? 'online' : 'offline'}
            label={isOnline ? 'Online' : 'Offline'}
          />
        </View>
        <Text style={styles.note}>
          {saved
            ? 'Logs go to the address below. They are deleted here once the server confirms them.'
            : 'No address is set, so nothing leaves this phone.'}{' '}
          Names and face data are never uploaded.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Upload address</Text>
        <TextInput
          style={styles.input}
          value={address}
          onChangeText={setAddress}
          placeholder="https://… (empty turns uploads off)"
          placeholderTextColor={COLORS.textSecondary}
          accessibilityLabel="Upload address"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <TouchableOpacity style={styles.syncButton} onPress={save} activeOpacity={0.8}>
          <Text style={styles.syncButtonText}>Save address</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Logs on this phone</Text>
          <Text style={styles.infoValue}>{waiting}</Text>
        </View>
      </View>
      {message && (
        <Text style={styles.message} accessibilityLiveRegion="polite">
          {message}
        </Text>
      )}
      <TouchableOpacity
        style={[styles.syncButton, !canUpload && styles.syncButtonDisabled]}
        onPress={upload}
        disabled={!canUpload}
        activeOpacity={0.8}
      >
        <Text style={styles.syncButtonText}>{uploading ? 'Uploading…' : 'Upload now'}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.purgeButton}
        onPress={deleteLogs}
        disabled={waiting === 0 || uploading}
        activeOpacity={0.7}
      >
        <Text style={styles.purgeButtonText}>Delete logs</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  /* Card */
  card: {
    backgroundColor: COLORS.cardBg,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  /* Info rows */
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  infoLabel: {
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    marginVertical: 6,
  },
  /* Sync button */
  syncButton: {
    height: 52,
    borderRadius: 14,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  syncButtonDisabled: {
    backgroundColor: 'rgba(0, 217, 255, 0.25)',
  },
  syncButtonText: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.bg,
  },
  message: {
    fontSize: 14,
    color: COLORS.amber,
    marginBottom: 12,
  },
  note: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
    marginTop: 8,
  },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: 12,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginVertical: 10,
  },
  /* Purge */
  purgeButton: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  purgeButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.danger,
  },
});
