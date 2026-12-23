/** Turning camera bytes into an upright RGB image, and cutting faces out of it. */

export interface RgbImage {
  /** 3 bytes per pixel, row by row, no padding. */
  data: Uint8Array;
  width: number;
  height: number;
}

export type Point = [number, number];

export type FrameOrientation = 'up' | 'right' | 'down' | 'left';

/** A camera frame, with the names and meanings that VisionCamera uses. */
export interface CameraFrame {
  data: Uint8Array;
  width: number;
  height: number;
  /** Rows can be padded, so this can be more than width x bytes per pixel. */
  bytesPerRow: number;
  pixelFormat: string;
  /** How the pixels are rotated away from upright. 'left' needs a clockwise quarter turn. */
  orientation: FrameOrientation;
  isMirrored: boolean;
}

/** Bytes per pixel, then where red, green and blue are inside a pixel. */
const PIXEL_LAYOUTS: Record<string, [number, number, number, number]> = {
  'rgb-bgra-8-bit': [4, 2, 1, 0],
  'rgb-rgba-8-bit': [4, 0, 1, 2],
  'rgb-rgb-8-bit': [3, 0, 1, 2],
};

/** Larger frames are thinned out so the longer side is at most about this. */
const MAX_SIDE = 640;

export function decodeFrame(frame: CameraFrame): RgbImage {
  const { data, width, height, bytesPerRow, orientation, isMirrored } = frame;
  const layout = PIXEL_LAYOUTS[frame.pixelFormat];
  if (!layout) {
    throw new Error(`Unsupported camera pixel format: ${frame.pixelFormat}`);
  }
  const [bpp, red, green, blue] = layout;
  // The last row may come without its padding.
  if (
    !(width > 0 && height > 0) ||
    bytesPerRow < width * bpp ||
    data.length < bytesPerRow * (height - 1) + width * bpp
  ) {
    throw new Error(
      `Camera frame does not fit its size: ${width}x${height}, ${bytesPerRow} bytes per row, ${data.length} bytes`,
    );
  }

  const step = Math.max(1, Math.ceil(Math.max(width, height) / MAX_SIDE));
  const cols = Math.floor(width / step);
  const rows = Math.floor(height / step);
  const sideways = orientation === 'left' || orientation === 'right';
  const outWidth = sideways ? rows : cols;
  const outHeight = sideways ? cols : rows;
  const out = new Uint8Array(outWidth * outHeight * 3);

  // Where the first output pixel is in the source, and how far each output
  // step right or down moves in the source.
  const px = step * bpp;
  const row = step * bytesPerRow;
  const lastCol = (cols - 1) * px;
  const lastRow = (rows - 1) * row;
  let [start, right, down] = {
    up: [0, px, row],
    left: [lastRow, -row, px],
    down: [lastRow + lastCol, -px, -row],
    right: [lastCol, row, -px],
  }[orientation];
  if (isMirrored) {
    start += right * (outWidth - 1);
    right = -right;
  }

  let o = 0;
  for (let y = 0; y < outHeight; y++) {
    let i = start + y * down;
    for (let x = 0; x < outWidth; x++, i += right) {
      out[o++] = data[i + red];
      out[o++] = data[i + green];
      out[o++] = data[i + blue];
    }
  }
  return { data: out, width: outWidth, height: outHeight };
}

/**
 * Read `image` through a similarity transform into a planar float tensor.
 * Output pixel (x, y) comes from (a*x - b*y + tx, b*x + a*y + ty), bilinear,
 * black outside the image. No scaling of values: all three models take 0-255.
 */
export function sampleToTensor(
  image: RgbImage,
  outWidth: number,
  outHeight: number,
  [a, b, tx, ty]: readonly [number, number, number, number],
  order: 'rgb' | 'bgr',
): Float32Array {
  const { data, width, height } = image;
  const plane = outWidth * outHeight;
  const out = new Float32Array(plane * 3);
  const firstPlane = order === 'rgb' ? 0 : 2 * plane;
  const lastPlane = 2 * plane - firstPlane;
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const sx = a * x - b * y + tx;
      const sy = b * x + a * y + ty;
      if (sx <= -1 || sy <= -1 || sx >= width || sy >= height) continue;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      let r = 0;
      let g = 0;
      let bl = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const xi = x0 + dx;
          const yi = y0 + dy;
          if (xi < 0 || yi < 0 || xi >= width || yi >= height) continue;
          const w = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
          const i = (yi * width + xi) * 3;
          r += w * data[i];
          g += w * data[i + 1];
          bl += w * data[i + 2];
        }
      }
      const o = y * outWidth + x;
      out[firstPlane + o] = r;
      out[plane + o] = g;
      out[lastPlane + o] = bl;
    }
  }
  return out;
}

/**
 * Least-squares rotation, scale and shift that takes `from` to `to`, in the
 * form `sampleToTensor` uses. No shear or mirroring: that would bend the face
 * in a way the recognition model has not been trained on.
 */
export function fitSimilarity(
  from: readonly Point[],
  to: readonly Point[],
): [number, number, number, number] {
  const n = from.length;
  let mfx = 0;
  let mfy = 0;
  let mtx = 0;
  let mty = 0;
  for (let i = 0; i < n; i++) {
    mfx += from[i][0] / n;
    mfy += from[i][1] / n;
    mtx += to[i][0] / n;
    mty += to[i][1] / n;
  }
  let dot = 0;
  let cross = 0;
  let size = 0;
  for (let i = 0; i < n; i++) {
    const x = from[i][0] - mfx;
    const y = from[i][1] - mfy;
    const u = to[i][0] - mtx;
    const v = to[i][1] - mty;
    dot += x * u + y * v;
    cross += x * v - y * u;
    size += x * x + y * y;
  }
  if (size < 1e-9) throw new Error('Landmarks are all in one place');
  const a = dot / size;
  const b = cross / size;
  return [a, b, mtx - a * mfx + b * mfy, mty - b * mfx - a * mfy];
}
