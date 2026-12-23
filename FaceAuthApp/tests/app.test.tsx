/** Renders every screen with the phone's own parts replaced. Not a test on a phone. */

import React from 'react';
import { Alert } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';

import { SettingsScreen } from '../src/screens/SettingsScreen';
import { SyncScreen } from '../src/screens/SyncScreen';
import { AuthScreen } from '../src/screens/AuthScreen';
import { EnrollScreen } from '../src/screens/EnrollScreen';
import { eraseEverything, initializeStore } from '../src/storage/SecureDB';
import { sync } from '../src/sync/SyncManager';
import App from '../App';

const mockKeychain = new Map<string, string>();
const mockStores = new Map<string, Map<string, string>>();
let mockLocked = false;

// The home screen has endless animations.
jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'device' },
  getGenericPassword: async ({ service }: any) => {
    if (mockLocked) throw new Error('Keychain is locked');
    const password = mockKeychain.get(service);
    return password ? { password } : false;
  },
  setGenericPassword: async (_: string, key: string, { service }: any) => mockKeychain.set(service, key),
  resetGenericPassword: async ({ service }: any) => mockKeychain.delete(service),
}));
jest.mock('react-native-mmkv', () => ({
  existsMMKV: (id: string) => mockStores.has(id),
  deleteMMKV: (id: string) => mockStores.delete(id),
  createMMKV: ({ id }: any) => {
    const data = mockStores.get(id) ?? new Map<string, string>();
    mockStores.set(id, data);
    return {
      getString: (k: string) => data.get(k),
      set: (k: string, v: string) => data.set(k, v),
      remove: (k: string) => data.delete(k),
      getAllKeys: () => [...data.keys()],
      clearAll: () => data.clear(),
    };
  },
}));
jest.mock('@react-native-community/netinfo', () => ({
  addEventListener: (listener: any) => {
    listener({ isConnected: true });
    return () => {};
  },
}));
jest.mock('react-native-vision-camera', () => ({
  Camera: () => null,
  CommonResolutions: { VGA_4_3: {} },
  useCameraDevice: () => ({}),
  useCameraPermission: () => ({ hasPermission: true, requestPermission: jest.fn() }),
  useFrameOutput: () => ({}),
}));
jest.mock('react-native-worklets', () => ({
  createSynchronizable: () => ({ setBlocking: jest.fn(), getBlocking: () => false }),
  scheduleOnRN: jest.fn(),
}));
jest.mock('../src/ml/ModelManager', () => ({ loadModels: async () => ({}) }));

let tree: ReactTestRenderer.ReactTestRenderer;
const text = () => JSON.stringify(tree.toJSON());
const show = async (element: React.ReactElement) => {
  await act(async () => {
    tree = ReactTestRenderer.create(element);
  });
};
const button = (label: string) =>
  tree.root.findAll(
    n => typeof n.props.onPress === 'function' && n.findAll(c => c.props.children === label).length > 0,
  ).pop()!;

beforeEach(async () => {
  mockLocked = false;
  await eraseEverything();
});
afterEach(() => act(() => tree.unmount()));

test('starts, and says that it is offline only', async () => {
  await show(<App />);
  expect(text()).toContain('Offline only');
  expect(text()).not.toContain('Synced');
});

test('keeps the data when the key cannot be read, and erases only after a yes', async () => {
  mockStores.set('faceauth-v2', new Map([['enrollments', '[]']]));
  mockLocked = true;
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await show(<App />);
  expect(text()).toContain('could not be opened');
  await act(async () => button('Erase and start afresh').props.onPress());
  expect(mockStores.has('faceauth-v2')).toBe(true);

  mockLocked = false;
  const yes = alert.mock.calls[0][2]!.find(b => b.text === 'Erase')!;
  await act(async () => yes.onPress!());
  expect(mockStores.get('faceauth-v2')!.size).toBe(0);
  expect(text()).toContain('Offline only');
  alert.mockRestore();
});

test('settings show no speed before it is measured', async () => {
  await initializeStore();
  await show(<SettingsScreen />);
  expect(text().match(/Not measured/g)).toHaveLength(4);
  expect(text()).toContain('Nobody is enrolled');
});

test('the upload screen refuses http and keeps uploads off', async () => {
  await initializeStore();
  await show(<SyncScreen />);
  expect(text()).toContain('Offline only');
  const field = tree.root.findAllByProps({ accessibilityLabel: 'Upload address' })[0];
  await act(async () => field.props.onChangeText('http://example.com'));
  await act(async () => button('Save address').props.onPress());
  expect(text()).toContain('must start with https');
  expect(sync()).toBeNull();
});

test('sign-in waits for an enrolment, and enrolment shows its progress', async () => {
  await initializeStore();
  await show(<AuthScreen />);
  expect(text()).toContain('Nobody is enrolled yet');
  await act(() => tree.unmount());
  const props: any = { navigation: { goBack: jest.fn() } };
  await show(<EnrollScreen {...props} />);
  expect(text()).toContain('Save');
});
