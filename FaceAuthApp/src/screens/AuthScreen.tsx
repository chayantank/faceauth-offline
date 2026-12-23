/**
 * @file AuthScreen.tsx
 * @description Sign-in: recognises the face, then asks for head turns.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Camera, useCameraDevice, useCameraPermission } from 'react-native-vision-camera';

import { useFaceFrames } from '../camera/useFaceFrames';
import { randomChallenge } from '../core/challenge';
import type { RgbImage } from '../core/image';
import { canMatch } from '../core/matching';
import type { Sessions } from '../core/models';
import { AuthSession } from '../core/session';
import type { AuthOutcome, AuthStatus } from '../core/session';
import { loadModels } from '../ml/ModelManager';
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

/** Maps pipeline phase to a human-readable status label. */
const SEARCH_HINTS: Record<Extract<AuthStatus, { state: 'searching' }>['hint'], string> = {
  no_face: 'Put your face in the circle',
  several_faces: 'Only one person, please',
  too_small: 'Come a little closer',
  face_camera: 'Look straight at the camera',
  hold_still: 'Hold still…',
};

const TURNS = {
  left: 'Turn your head to your left',
  right: 'Turn your head to your right',
};

const FAILURES: Record<NonNullable<AuthOutcome['reason']>, string> = {
  timeout: 'The head turns took too long',
  wrong_direction: 'That was a different direction',
  face_lost: 'The face went out of the picture',
  several_faces: 'A second face came into the picture',
  face_changed: 'The face moved too suddenly',
};

function describe(status: AuthStatus): string {
  switch (status.state) {
    case 'searching':
      return SEARCH_HINTS[status.hint];
    case 'turn':
      return `${TURNS[status.direction]} (${status.step} of ${status.steps})`;
    case 'centre':
      return 'Now look at the camera again';
    case 'done':
      return {
        match: 'Recognised',
        no_match: 'Not recognised',
        spoof_suspected: 'This looks like a photo or a screen',
        challenge_failed: FAILURES[status.outcome.reason ?? 'timeout'],
      }[status.outcome.result];
  }
}

export const AuthScreen: React.FC = () => {
  const device = useCameraDevice('front');
  const { hasPermission, requestPermission } = useCameraPermission();
  const [models, setModels] = useState<Sessions | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [slowestMs, setSlowestMs] = useState(0);
  const session = useRef<AuthSession | null>(null);
  const [enrolled] = useState(() => getStore().people().filter(canMatch).length);

  useEffect(() => {
    loadModels().then(setModels, e => setProblem(`The models could not be loaded: ${e}`));
  }, []);

  useEffect(() => {
    if (!hasPermission) requestPermission();
  }, [hasPermission, requestPermission]);

  const onImage = useCallback(async (image: RgbImage, time: number) => {
    const current = session.current;
    if (!current) return;
    try {
      const next = await current.next(image, time);
      // The user may have started again in the meantime.
      if (session.current !== current) return;
      setSlowestMs(ms => Math.max(ms, Date.now() - time));
      setStatus(next);
      if (next.state === 'done') {
        session.current = null;
        getStore().addLog(next.outcome);
      }
    } catch (e) {
      session.current = null;
      setStatus(null);
      setProblem(`The sign-in stopped: ${e}`);
    }
  }, []);
  const frameOutput = useFaceFrames(onImage);

  const start = () => {
    const store = getStore();
    session.current = new AuthSession(
      models!,
      store.people(),
      store.settings().threshold,
      randomChallenge(),
    );
    setProblem(null);
    setSlowestMs(0);
    setStatus({ state: 'searching', hint: 'no_face' });
  };

  if (!hasPermission) {
    return (
      <View style={styles.centered}>
        <Text style={styles.guardText}>Recognising a face needs the camera.</Text>
        <TouchableOpacity style={styles.guardButton} onPress={requestPermission}>
          <Text style={styles.guardButtonText}>Allow camera</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (!device) {
    return (
      <View style={styles.centered}>
        <Text style={styles.guardText}>This device has no front camera.</Text>
      </View>
    );
  }

  const outcome = status?.state === 'done' ? status.outcome : null;
  const success = outcome?.result === 'match';
  const running = status !== null && !outcome;
  const ready = models !== null && enrolled > 0 && !running;
  const guideColor = !outcome ? COLORS.accent : success ? COLORS.success : COLORS.danger;

  return (
    <View style={styles.root}>
      <View style={styles.cameraContainer}>
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={true}
          mirrorMode="off"
          outputs={[frameOutput]}
        />
        <View style={styles.guideWrapper}>
          <View style={[styles.guideRing, { borderColor: guideColor }]} />
        </View>
        {outcome && (
          <View style={styles.resultOverlay}>
            <Text style={styles.resultIcon}>{success ? '\u2713' : '\u2717'}</Text>
            {outcome.person && <Text style={styles.matchedName}>{outcome.person.name}</Text>}
            <Text style={[styles.resultTitle, { color: guideColor }]}>{describe(status!)}</Text>
          </View>
        )}
        {running && (
          <View style={styles.challengeBanner}>
            <Text style={styles.challengeText} accessibilityLiveRegion="polite">
              {describe(status)}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.infoPanel}>
        {problem && <Text style={styles.statusText}>{problem}</Text>}
        {outcome && (
          <Text style={styles.detailText}>
            Similarity {outcome.similarity.toFixed(2)} · live score {outcome.liveScore.toFixed(2)} ·
            slowest picture {slowestMs} ms
          </Text>
        )}
        <TouchableOpacity
          style={[styles.actionButton, !ready && styles.actionButtonDisabled]}
          onPress={start}
          disabled={!ready}
          activeOpacity={0.8}
        >
          <Text style={styles.actionButtonText}>
            {enrolled === 0
              ? 'Nobody is enrolled yet'
              : !models
                ? 'Loading models…'
                : running
                  ? 'Working…'
                  : outcome
                    ? 'Try again'
                    : 'Start'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const GUIDE_SIZE = 260;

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
  guardText: {
    fontSize: 16,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: 20,
  },
  guardButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.accent,
  },
  guardButtonText: {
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
    marginTop: 8,
    backgroundColor: '#000',
  },
  guideWrapper: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  guideRing: {
    width: GUIDE_SIZE,
    height: GUIDE_SIZE,
    borderRadius: GUIDE_SIZE / 2,
    borderWidth: 3,
    borderStyle: 'dashed',
  },
  resultOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  resultIcon: {
    fontSize: 72,
    fontWeight: '200',
    color: COLORS.textPrimary,
    marginBottom: 8,
  },
  resultTitle: {
    fontSize: 24,
    fontWeight: '700',
  },
  matchedName: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 4,
    letterSpacing: 0.5,
  },
  challengeBanner: {
    position: 'absolute',
    top: 24,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 184, 0, 0.85)',
  },
  challengeText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.bg,
  },
  /* Info panel */
  infoPanel: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 32,
    alignItems: 'center',
  },
  statusText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginBottom: 12,
  },
  detailText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginBottom: 12,
    textAlign: 'center',
  },
  actionButton: {
    width: '100%',
    height: 52,
    borderRadius: 14,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonDisabled: {
    backgroundColor: 'rgba(0, 217, 255, 0.3)',
  },
  actionButtonText: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.bg,
  },
});
