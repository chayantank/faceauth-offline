/**
 * @file EnrollScreen.tsx
 * @description Enrolment: reads one person's face a few times and saves the average.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Camera, useCameraDevice, useCameraPermission } from 'react-native-vision-camera';

import { useFaceFrames } from '../camera/useFaceFrames';
import type { RgbImage } from '../core/image';
import { ENROLMENT_FRAMES } from '../core/matching';
import { EnrolSession } from '../core/session';
import type { EnrolStatus } from '../core/session';
import { loadModels } from '../ml/ModelManager';
import type { RootStackParamList } from '../navigation/AppNavigator';
import { getStore } from '../storage/SecureDB';

type Props = NativeStackScreenProps<RootStackParamList, 'Enroll'>;

const COLORS = {
  bg: '#0B1120',
  accent: '#00D9FF',
  amber: '#FFB800',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255, 255, 255, 0.55)',
  cardBg: 'rgba(255, 255, 255, 0.06)',
  cardBorder: 'rgba(255, 255, 255, 0.08)',
  success: '#00E676',
  danger: '#FF5252',
};

const HINTS = {
  no_face: 'Put your face in the picture',
  several_faces: 'Only one person, please',
  too_small: 'Come a little closer',
  face_camera: 'Look straight at the camera',
};

function describe(status: EnrolStatus | null): string {
  if (!status) return 'Loading models…';
  if (status.state === 'searching') return HINTS[status.hint];
  return status.state === 'collecting' ? 'Hold still…' : 'Done';
}

export const EnrollScreen: React.FC<Props> = ({ navigation }) => {
  const device = useCameraDevice('front');
  const { hasPermission, requestPermission } = useCameraPermission();
  const [name, setName] = useState('');
  const [status, setStatus] = useState<EnrolStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const session = useRef<EnrolSession | null>(null);

  useEffect(() => {
    if (!hasPermission) requestPermission();
  }, [hasPermission, requestPermission]);

  useEffect(() => {
    loadModels().then(
      models => {
        session.current = new EnrolSession(models, getStore().settings().threshold);
      },
      e => setProblem(`The models could not be loaded: ${e}`),
    );
  }, []);

  const onImage = useCallback(async (image: RgbImage) => {
    if (!session.current) return;
    try {
      const next = await session.current.next(image);
      setStatus(next);
      if (next.state === 'done') session.current = null;
    } catch (e) {
      session.current = null;
      setProblem(`The enrolment stopped: ${e}`);
    }
  }, []);
  const frameOutput = useFaceFrames(onImage);

  if (!hasPermission) {
    return (
      <View style={styles.centered}>
        <Text style={styles.permissionText}>Enrolling a face needs the camera.</Text>
        <TouchableOpacity style={styles.permissionButton} onPress={requestPermission}>
          <Text style={styles.permissionButtonText}>Allow camera</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (!device) {
    return (
      <View style={styles.centered}>
        <Text style={styles.permissionText}>This device has no front camera.</Text>
      </View>
    );
  }

  const embeddings = status?.state === 'done' ? status.embeddings : null;
  const count = !status ? 0 : status.state === 'done' ? ENROLMENT_FRAMES : status.count;
  const canSave = embeddings !== null && name.trim() !== '';

  const save = () => {
    try {
      getStore().enrol(name, embeddings!);
      navigation.goBack();
    } catch (e) {
      Alert.alert('Not saved', String(e));
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.cameraContainer}>
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={!embeddings}
          mirrorMode="off"
          outputs={[frameOutput]}
        />
        {embeddings ? (
          <View style={styles.successOverlay}>
            <Text style={styles.successIcon}>{'\u2713'}</Text>
            <Text style={styles.successText}>Face read</Text>
          </View>
        ) : (
          <View style={styles.qualityPill}>
            <Text style={styles.qualityText} accessibilityLiveRegion="polite">
              {problem ?? describe(status)}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.controls}>
        <View style={styles.progressRow}>
          {Array.from({ length: ENROLMENT_FRAMES }, (_, i) => (
            <View key={i} style={[styles.progressDot, i < count && styles.progressDotFilled]} />
          ))}
          <Text style={styles.progressText}>
            {count}/{ENROLMENT_FRAMES}
          </Text>
        </View>
        <TextInput
          style={styles.nameInput}
          placeholder="Name"
          accessibilityLabel="Name"
          placeholderTextColor="rgba(255,255,255,0.55)"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          returnKeyType="done"
        />
        <TouchableOpacity
          style={[styles.saveButton, !canSave && styles.saveButtonDisabled]}
          onPress={save}
          disabled={!canSave}
          activeOpacity={0.8}
        >
          <Text style={styles.saveButtonText}>Save</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  centered: {
    flex: 1,
    backgroundColor: COLORS.bg,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  permissionText: {
    fontSize: 16,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: 20,
  },
  permissionButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.accent,
  },
  permissionButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.bg,
  },
  /* Camera */
  cameraContainer: {
    flex: 1,
    borderRadius: 20,
    overflow: 'hidden',
    marginHorizontal: 12,
    marginVertical: 8,
    backgroundColor: '#000',
  },
  qualityPill: {
    position: 'absolute',
    bottom: 16,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  qualityText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  successOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  successIcon: {
    fontSize: 64,
    color: COLORS.success,
    marginBottom: 12,
  },
  successText: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.success,
  },
  /* Controls */
  controls: {
    paddingHorizontal: 24,
    paddingVertical: 16,
    alignItems: 'center',
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  progressDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(255,255,255,0.12)',
    marginHorizontal: 4,
  },
  progressDotFilled: {
    backgroundColor: COLORS.accent,
  },
  progressText: {
    marginLeft: 10,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  nameInput: {
    width: '100%',
    height: 48,
    borderRadius: 12,
    backgroundColor: COLORS.cardBg,
    borderWidth: 1,
    borderColor: COLORS.cardBorder,
    paddingHorizontal: 16,
    fontSize: 15,
    color: COLORS.textPrimary,
    marginBottom: 16,
  },
  saveButton: {
    width: '100%',
    height: 52,
    borderRadius: 14,
    backgroundColor: COLORS.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: {
    opacity: 0.35,
  },
  saveButtonText: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.bg,
  },
});
