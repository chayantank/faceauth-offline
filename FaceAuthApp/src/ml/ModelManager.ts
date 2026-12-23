/** Loads the bundled models on the phone, once, when a screen first needs them. */

import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { InferenceSession } from 'onnxruntime-react-native';

import { MODEL_FILES } from '../core/models';
import type { Sessions } from '../core/models';

let loading: Promise<Sessions> | null = null;

export function loadModels(): Promise<Sessions> {
  if (!loading) {
    loading = openAll();
    // After a failure the next caller tries again.
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

async function openAll(): Promise<Sessions> {
  // One at a time, to keep the peak memory low.
  const detector = await open('detector');
  const recognizer = await open('recognizer');
  const antispoof = await open('antispoof');
  return { detector, recognizer, antispoof };
}

async function open(name: keyof typeof MODEL_FILES): Promise<InferenceSession> {
  return InferenceSession.create(await modelPath(name));
}

async function modelPath(name: keyof typeof MODEL_FILES): Promise<string> {
  const { file, bytes } = MODEL_FILES[name];
  if (Platform.OS === 'ios') return `${RNFS.MainBundlePath}/models/${file}`;

  // Android can't open a file inside the APK by path, so copy it out once. The
  // size check catches a copy that was cut short.
  const folder = `${RNFS.DocumentDirectoryPath}/models`;
  const path = `${folder}/${file}`;
  const complete = async () =>
    (await RNFS.exists(path)) && Number((await RNFS.stat(path)).size) === bytes;
  if (!(await complete())) {
    await RNFS.mkdir(folder);
    await RNFS.copyFileAssets(`models/${file}`, path);
    if (!(await complete())) throw new Error(`Could not copy ${file} out of the app`);
  }
  return path;
}
