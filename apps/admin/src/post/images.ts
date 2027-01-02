// Makes a picture ready for a post, by the rules of `pnpm post:image`: at most 1600 px wide and 500 KB, upright, no EXIF.
export const MAX_WIDTH = 1600;
export const MAX_BYTES = 500 * 1024;
const QUALITIES = [0.88, 0.78, 0.65, 0.5];

export interface ReadyImage {
  blob: Blob;
  width: number;
  height: number;
  /** webp, or jpg where the browser cannot write WebP */
  extension: string;
}

export const isImageName = (name: string): boolean => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);

/** A first suggestion. Names that say nothing, like those of a pasted screenshot, give an empty one. */
export function suggestName(fileName: string): string {
  const name = fileName
    .replace(/\.\w+$/, '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return /^(?:image|img|screenshot|screen-shot|picture|photo|untitled|dsc|kakaotalk)?(?:-|\d|at|am|pm)*$/.test(name) ? '' : name;
}

/** `[` and `]` would end the alt text. */
export const imageMarkdown = (alt: string, address: string): string => `![${alt.trim().replace(/\s+/g, ' ').replace(/[[\]\\]/g, '\\$&')}](${address})`;

const contains = (bytes: Uint8Array, text: string): boolean => {
  const codes = [...text].map((c) => c.charCodeAt(0));
  for (let i = bytes.indexOf(codes[0]!); i >= 0; i = bytes.indexOf(codes[0]!, i + 1)) if (codes.every((code, j) => bytes[i + j] === code)) return true;
  return false;
};

/** A GIF with a repeat count, or a PNG or WebP with the chunk for animation. Only the first frame would be left of it. */
export function isAnimated(bytes: Uint8Array): boolean {
  const start = bytes.subarray(0, 4096);
  const kind = String.fromCharCode(...start.subarray(0, 12));
  if (kind.startsWith('GIF8')) return contains(start, 'NETSCAPE2.0');
  if (kind.slice(1, 4) === 'PNG') return contains(start, 'acTL');
  return kind.startsWith('RIFF') && contains(start, 'ANIM');
}

const encode = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

export async function readyImage(file: Blob): Promise<ReadyImage> {
  if (isAnimated(new Uint8Array(await file.arrayBuffer()))) throw new Error('움직이는 이미지는 첫 장면만 남습니다. 멈춘 이미지를 쓰세요.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('이 브라우저가 읽지 못하는 이미지입니다. PNG, JPEG, WebP로 바꿔 주세요.');
  }
  const width = Math.min(MAX_WIDTH, bitmap.width);
  const height = Math.max(1, Math.round((bitmap.height * width) / bitmap.width));
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  if (!context) throw new Error('이미지를 줄이지 못했습니다.');
  context.imageSmoothingQuality = 'high';
  const draw = (): void => context.drawImage(bitmap, 0, 0, width, height);
  draw();
  try {
    // Only the pixels are written, so EXIF with the place and the device is gone.
    for (const quality of QUALITIES) {
      const blob = await encode(canvas, 'image/webp', quality);
      // Safari answers with a PNG.
      if (blob?.type !== 'image/webp') break;
      if (blob.size <= MAX_BYTES) return { blob, width, height, extension: 'webp' };
    }
    // JPEG has no transparency
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    for (const quality of QUALITIES) {
      const blob = await encode(canvas, 'image/jpeg', quality);
      if (blob?.type === 'image/jpeg' && blob.size <= MAX_BYTES) return { blob, width, height, extension: 'jpg' };
    }
  } finally {
    bitmap.close();
  }
  throw new Error('줄여도 500KB보다 큽니다. 필요한 부분만 잘라서 넣으세요.');
}
