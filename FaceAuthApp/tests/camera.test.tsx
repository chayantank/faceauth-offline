/**
 * Camera frames through the real screens, from the frame callback to the
 * decision. Only the phone's parts and the three models are replaced: here, the
 * colour of a picture says who is in it and where that person looks.
 */

import React from 'react';
import { Platform } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';

import type { RgbImage } from '../src/core/image';
import { AuthScreen } from '../src/screens/AuthScreen';
import { EnrollScreen } from '../src/screens/EnrollScreen';
import { getStore, initializeStore } from '../src/storage/SecureDB';

jest.setTimeout(30_000);

let mockCamera: any;
let mockHandled: unknown;
let mockStorage: any;

jest.mock('react-native-keychain', () => {
  let password = '';
  return {
    ACCESSIBLE: {},
    getGenericPassword: async () => (password ? { password } : false),
    setGenericPassword: async (_: string, key: string) => {
      password = key;
    },
  };
});
jest.mock('react-native-mmkv', () => ({
  existsMMKV: () => false,
  createMMKV: (options: any) => {
    mockStorage = options;
    const data = new Map<string, string>();
    return {
      getString: (k: string) => data.get(k),
      set: (k: string, v: string) => data.set(k, v),
      getAllKeys: () => [...data.keys()],
    };
  },
}));
jest.mock('react-native-vision-camera', () => ({
  Camera: () => null,
  CommonResolutions: { VGA_4_3: {} },
  useCameraDevice: () => ({}),
  useCameraPermission: () => ({ hasPermission: true, requestPermission: jest.fn() }),
  useFrameOutput: (options: any) => {
    mockCamera = options;
    return {};
  },
}));
jest.mock('react-native-worklets', () => ({
  createSynchronizable: (value: boolean) => ({
    getBlocking: () => value,
    setBlocking: (v: boolean) => {
      value = v;
    },
  }),
  scheduleOnRN: (run: any, ...args: unknown[]) => {
    mockHandled = run(...args);
  },
}));
jest.mock('../src/ml/ModelManager', () => ({ loadModels: async () => ({}) }));
jest.mock('../src/core/models', () => {
  const { HEAD, see } = require('./headPoints');
  return {
    ...jest.requireActual('../src/core/models'),
    // Green: which way the head is turned.
    detectFaces: async (_: unknown, { data }: RgbImage) => [
      { landmarks: see(HEAD, data[1] - 100), box: [140, 200, 340, 460], score: 0.9 },
    ],
    // Red or blue: who it is.
    embedFace: async (_: unknown, { data }: RgbImage) => new Float32Array([data[0] / 250, data[2] / 250]),
    liveScore: async () => 0.9,
  };
});

const ANNA = [250, 0];
const BEN = [0, 250];
const phone = Platform.OS;
afterEach(() => {
  Platform.OS = phone;
});

/** A frame as VisionCamera 5.0.10 gives it for `pixelFormat: 'rgb'`. */
function frame([red, blue]: number[], yaw: number) {
  const [width, height, bytesPerRow] = [480, 640, 1984];
  const data = new Uint8Array(bytesPerRow * height).fill(77);
  const pixel = Platform.OS === 'android' ? [red, 100 + yaw, blue, 255] : [blue, 100 + yaw, red, 255];
  for (let y = 0; y < height; y++) {
    for (let i = 0; i < width * 4; i++) data[y * bytesPerRow + i] = pixel[i % 4];
  }
  return {
    width, height, bytesPerRow, orientation: 'up', isMirrored: false,
    // It has no name for Android's PixelFormat.RGBA_8888.
    pixelFormat: Platform.OS === 'android' ? 'unknown' : 'rgb-bgra-8-bit',
    getPixelBuffer: () => data.buffer,
    dispose: jest.fn(),
  };
}

let tree: ReactTestRenderer.ReactTestRenderer;
const text = () => JSON.stringify(tree.toJSON());
const show = (element: React.ReactElement) =>
  act(async () => {
    tree = ReactTestRenderer.create(element);
  });
const press = (label: string) =>
  act(async () =>
    tree.root
      .findAll(n => typeof n.props.onPress === 'function' && n.findAll(c => c.props.children === label).length > 0)
      .pop()!
      .props.onPress(),
  );
const lookIn = async (who: number[], yaw = 0) => {
  const f = frame(who, yaw);
  await act(async () => {
    mockCamera.onFrame(f);
    await mockHandled;
  });
  expect(f.dispose).toHaveBeenCalledTimes(1);
};

test.each(['ios', 'android'] as const)('%s: enrols a person, recognises them, and nobody else', async os => {
  Platform.OS = os;
  await initializeStore();
  getStore().people().forEach(p => getStore().deletePerson(p.id));

  const goBack = jest.fn();
  await show(<EnrollScreen {...({ navigation: { goBack } } as any)} />);
  expect(tree.root.findAllByProps({ mirrorMode: 'off' }).length).toBeGreaterThan(0);
  for (let i = 0; i < 5; i++) await lookIn(ANNA);
  expect(text()).toContain('Face read');
  await act(async () => tree.root.findAllByProps({ accessibilityLabel: 'Name' })[0].props.onChangeText('Anna'));
  await press('Save');
  expect(goBack).toHaveBeenCalled();
  await act(async () => tree.unmount());

  await show(<AuthScreen />);
  expect(tree.root.findAllByProps({ mirrorMode: 'off' }).length).toBeGreaterThan(0);
  await press('Start');
  for (let i = 0; i < 3; i++) await lookIn(ANNA);
  for (let i = 0; i < 4; i++) {
    // Turning to your own left moves the nose to the right in a picture that isn't mirrored.
    await lookIn(ANNA, text().includes('to your left') ? -30 : 30);
    await lookIn(ANNA);
  }
  expect(text()).toContain('Recognised');
  expect(text()).toContain('Anna');

  await press('Try again');
  for (let i = 0; i < 3; i++) await lookIn(BEN);
  expect(text()).toContain('Not recognised');
  expect(text()).not.toContain('Anna');
  const logs = getStore().logs().slice(-2);
  expect(logs.map(l => l.result).sort()).toEqual(['match', 'no_match']);
  expect(logs.find(l => l.result === 'match')!.personId).toBe(getStore().people()[0].id);
  // Logs can be uploaded, so no name may be in them.
  expect(JSON.stringify(logs)).not.toContain('Anna');
  await act(async () => tree.unmount());
});

test('the storage is opened with AES-256 and a full key', async () => {
  await initializeStore();
  expect(mockStorage).toMatchObject({ encryptionType: 'AES-256', encryptionKey: expect.stringMatching(/^.{32}$/) });
});
