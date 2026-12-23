/**
 * @file SettingsScreen.tsx
 * @description Enrolled people, match threshold, speed measurement and deletion.
 */

import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { canMatch } from '../core/matching';
import { MODEL_FILES } from '../core/models';
import { loadModels } from '../ml/ModelManager';
import { measureSpeed } from '../ml/measureSpeed';
import type { Speed } from '../ml/measureSpeed';
import { getStore } from '../storage/SecureDB';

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

const MODELS = [
  { name: 'Finds the face', version: 'YuNet', ...MODEL_FILES.detector },
  { name: 'Recognises the face', version: 'SFace', ...MODEL_FILES.recognizer },
  { name: 'Looks for photos and screens', version: 'MiniFASNetV2', ...MODEL_FILES.antispoof },
];

export const SettingsScreen: React.FC = () => {
  const store = getStore();
  const [threshold, setThreshold] = useState(() => store.settings().threshold);
  const [people, setPeople] = useState(() => store.people());
  const [speed, setSpeed] = useState<Speed | 'running' | null>(null);

  const changeThreshold = (value: number) => {
    const rounded = Math.round(value * 100) / 100;
    store.setThreshold(rounded);
    setThreshold(rounded);
  };

  const measure = async () => {
    setSpeed('running');
    try {
      setSpeed(await measureSpeed(await loadModels()));
    } catch (e) {
      setSpeed(null);
      Alert.alert('Not measured', String(e));
    }
  };

  const confirmDelete = (title: string, message: string, action: () => void) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: action },
    ]);

  const shown = (value: keyof Speed) =>
    speed && speed !== 'running' ? `${speed[value].toFixed(0)} ms` : 'Not measured';

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.sectionTitle}>People</Text>
      <View style={styles.card}>
        {people.length === 0 && <Text style={styles.infoLabel}>Nobody is enrolled</Text>}
        {people.map(person => (
          <View key={person.id} style={styles.infoRow}>
            <View style={styles.personText}>
              <Text style={styles.infoValue}>{person.name}</Text>
              <Text style={styles.metaLabel}>
                {canMatch(person)
                  ? `ID ${person.id.slice(0, 8)}`
                  : 'From an older version: please enrol again'}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityLabel={`Delete ${person.name}`}
              onPress={() =>
                confirmDelete(`Delete ${person.name}?`, 'The saved face data will be gone.', () => {
                  store.deletePerson(person.id);
                  setPeople(store.people());
                })
              }
            >
              <Text style={styles.clearButtonText}>Delete</Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>

      <Text style={styles.sectionTitle}>Matching</Text>
      <View style={styles.card}>
        <SliderRow
          label="Match threshold"
          value={threshold}
          min={0.3}
          max={0.7}
          onChange={changeThreshold}
          formatValue={v => v.toFixed(2)}
          color={COLORS.accent}
        />
        <Text style={styles.note}>Lower lets more strangers in. Higher turns more people away.</Text>
      </View>

      <Text style={styles.sectionTitle}>Models</Text>
      {MODELS.map(model => (
        <View key={model.file} style={styles.card}>
          <Text style={styles.modelName}>{model.name}</Text>
          <View style={styles.modelMeta}>
            <ModelMetaItem label="Model" value={model.version} />
            <ModelMetaItem label="Size" value={`${(model.bytes / 1e6).toFixed(2)} MB`} />
            <ModelMetaItem label="File" value={model.file} />
          </View>
        </View>
      ))}

      <Text style={styles.sectionTitle}>Speed on this phone</Text>
      <View style={styles.card}>
        <SpeedRow label="Read a camera picture" value={shown('decode')} />
        <SpeedRow label="Find the face" value={shown('detect')} />
        <SpeedRow label="Recognise it" value={shown('embed')} />
        <SpeedRow label="Check for a photo" value={shown('live')} />
      </View>
      <TouchableOpacity
        style={[styles.benchmarkButton, speed === 'running' && styles.benchmarkButtonDisabled]}
        onPress={measure}
        disabled={speed === 'running'}
        activeOpacity={0.8}
      >
        <Text style={styles.benchmarkButtonText}>
          {speed === 'running' ? 'Measuring…' : 'Measure now'}
        </Text>
      </TouchableOpacity>
      <Text style={styles.note}>Middle value of 10 runs on a made-up picture of 480 x 640.</Text>

      <Text style={styles.sectionTitle}>Data</Text>
      <TouchableOpacity
        style={styles.clearButton}
        onPress={() =>
          confirmDelete(
            'Delete everything?',
            'All people, settings and logs, also logs that were not uploaded. This cannot be undone.',
            () => {
              store.clearAll();
              setPeople([]);
              setThreshold(store.settings().threshold);
            },
          )
        }
        activeOpacity={0.7}
      >
        <Text style={styles.clearButtonText}>Delete everything</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

const SpeedRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <View style={styles.infoRow}>
    <Text style={styles.infoLabel}>{label}</Text>
    <Text style={styles.infoValue}>{value}</Text>
  </View>
);

// ── Internal sub-components ─────────────────────────────────────────────

/** Props for the model metadata item. */
interface ModelMetaItemProps {
  label: string;
  value: string;
}

/** Small label–value pair for model metadata. */
const ModelMetaItem: React.FC<ModelMetaItemProps> = ({ label, value }) => (
  <View style={styles.metaItem}>
    <Text style={styles.metaLabel}>{label}</Text>
    <Text style={styles.metaValue}>{value}</Text>
  </View>
);

/** Props for the slider row component. */
interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  formatValue: (v: number) => string;
  color: string;
}

/**
 * A simple slider row built with TouchableOpacity ± buttons.
 *
 * React Native doesn't ship a cross-platform Slider on the new arch so we
 * use increment/decrement buttons as a reliable alternative. A community
 * slider library can be swapped in later.
 */
const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  onChange,
  formatValue,
  color,
}) => {
  const step = 0.01;
  const decrement = () => onChange(Math.max(min, value - step));
  const increment = () => onChange(Math.min(max, value + step));

  // Calculate fill percentage for visual bar
  const pct = ((value - min) / (max - min)) * 100;

  return (
    <View style={styles.sliderContainer}>
      <View style={styles.sliderHeader}>
        <Text style={styles.sliderLabel}>{label}</Text>
        <Text style={[styles.sliderValue, { color }]}>
          {formatValue(value)}
        </Text>
      </View>
      <View style={styles.sliderRow}>
        <TouchableOpacity
          style={styles.sliderBtn}
          onPress={decrement}
          accessibilityLabel={`Lower ${label}`}
          activeOpacity={0.6}
        >
          <Text style={styles.sliderBtnText}>−</Text>
        </TouchableOpacity>
        <View style={styles.sliderTrack}>
          <View
            style={[
              styles.sliderFill,
              { width: `${pct}%`, backgroundColor: color },
            ]}
          />
        </View>
        <TouchableOpacity
          style={styles.sliderBtn}
          onPress={increment}
          accessibilityLabel={`Raise ${label}`}
          activeOpacity={0.6}
        >
          <Text style={styles.sliderBtnText}>+</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

// ── Styles ──────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 10,
    marginTop: 20,
  },
  card: {
    backgroundColor: COLORS.cardBg,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
  },
  /* Model card */
  modelName: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  modelMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  metaItem: {
    marginRight: 4,
  },
  metaLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  metaValue: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  personText: {
    flexShrink: 1,
  },
  note: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 6,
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
    marginVertical: 8,
  },
  /* Slider */
  sliderContainer: {
    marginVertical: 4,
  },
  sliderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sliderLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  sliderValue: {
    fontSize: 16,
    fontWeight: '800',
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sliderBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderBtnText: {
    fontSize: 20,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  sliderTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginHorizontal: 12,
    overflow: 'hidden',
  },
  sliderFill: {
    height: 6,
    borderRadius: 3,
  },
  /* Benchmark */
  benchmarkButton: {
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 217, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 217, 255, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  benchmarkButtonDisabled: {
    opacity: 0.5,
  },
  benchmarkButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.accent,
  },
  /* Clear data */
  clearButton: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  clearButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.danger,
  },
  /* Version */
  versionContainer: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  versionText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  versionSubtext: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.3)',
    marginTop: 4,
  },
});
