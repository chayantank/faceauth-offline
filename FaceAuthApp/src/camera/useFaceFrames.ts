/** Gives a screen upright camera pictures, one at a time, no faster than it can use them. */

import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { CommonResolutions, useFrameOutput } from 'react-native-vision-camera';
import type { Frame } from 'react-native-vision-camera';
import { createSynchronizable, scheduleOnRN } from 'react-native-worklets';

import { decodeFrame } from '../core/image';
import type { RgbImage } from '../core/image';

/** True while a picture is being worked on. The camera thread reads it too. */
const busy = createSynchronizable(false);

/**
 * `onImage` gets each picture and the time it was taken, in milliseconds. New
 * camera frames are dropped until its promise is done. The Camera component
 * needs `mirrorMode="off"`, or left and right are swapped.
 */
export function useFaceFrames(onImage: (image: RgbImage, time: number) => Promise<void>) {
  const latest = useRef(onImage);
  useEffect(() => {
    latest.current = onImage;
  }, [onImage]);

  const handle = useCallback(async (frame: Frame) => {
    try {
      let image: RgbImage;
      try {
        image = decodeFrame({
          data: new Uint8Array(frame.getPixelBuffer()),
          width: frame.width,
          height: frame.height,
          bytesPerRow: frame.bytesPerRow,
          // On Android 'rgb' always arrives as RGBA, but VisionCamera 5.0 calls that 'unknown'.
          pixelFormat:
            Platform.OS === 'android' && frame.pixelFormat === 'unknown'
              ? 'rgb-rgba-8-bit'
              : frame.pixelFormat,
          orientation: frame.orientation,
          isMirrored: frame.isMirrored,
        });
      } finally {
        // The pixels are copied, so the camera can have its buffer back.
        frame.dispose();
      }
      await latest.current(image, Date.now());
    } catch (e) {
      console.warn('Could not use a camera frame:', e);
    } finally {
      busy.setBlocking(false);
    }
  }, []);

  useEffect(() => {
    busy.setBlocking(false);
  }, []);

  return useFrameOutput({
    targetResolution: CommonResolutions.VGA_4_3,
    pixelFormat: 'rgb',
    // Frames arrive upright, so rotation doesn't depend on how the sensor is mounted.
    enablePhysicalBufferRotation: true,
    onFrame: frame => {
      'worklet';
      if (busy.getBlocking()) {
        frame.dispose();
        return;
      }
      busy.setBlocking(true);
      // The frame itself is passed on. An ArrayBuffer would arrive empty:
      // react-native-worklets 0.8 can't send one from here to the main thread.
      try {
        scheduleOnRN(handle, frame);
      } catch (e) {
        frame.dispose();
        busy.setBlocking(false);
        throw e;
      }
    },
  });
}
