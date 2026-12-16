const MAX_SIDE = 512;
const MAX_BYTES = 256 * 1024;
// Smaller sides go after lower qualities, so a photo keeps its size before its detail.
const ATTEMPTS: ReadonlyArray<{ readonly side: number; readonly quality: number }> = [
  { side: MAX_SIDE, quality: 0.9 },
  { side: MAX_SIDE, quality: 0.75 },
  { side: 384, quality: 0.75 },
  { side: 256, quality: 0.7 },
];

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * An image file as a WebP data URL (JPEG where the browser can't encode WebP), at most 512 px on
 * a side and 256 KB. Null when the file isn't an image the browser can decode, or won't fit.
 */
export async function avatarDataUrl(file: File): Promise<string | null> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return null;
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return null;
    for (const { side, quality } of ATTEMPTS) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let blob = await encode(canvas, "image/webp", quality);
      // Safari encodes PNG when asked for WebP.
      if (blob?.type !== "image/webp") blob = await encode(canvas, "image/jpeg", quality);
      if (blob && blob.size <= MAX_BYTES) return dataUrl(blob);
    }
    return null;
  } finally {
    bitmap.close();
  }
}
