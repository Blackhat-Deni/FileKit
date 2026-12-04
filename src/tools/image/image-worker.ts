export interface WorkerRequest {
  id: number;
  file: Blob;
  targetMime: string;
  quality: number;
  maxDimension?: number;
  fillWhite: boolean;
  forceImageData?: boolean;
}

export interface WorkerResponse {
  id: number;
  ok: boolean;
  blob?: Blob;
  imageData?: {
    buffer: ArrayBuffer;
    width: number;
    height: number;
  };
  error?: string;
}

function computeTargetSize(
  width: number,
  height: number,
  maxDimension?: number,
): { width: number; height: number } {
  if (!maxDimension || maxDimension <= 0) {
    return { width, height };
  }
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return { width, height };
  }
  const ratio = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

async function decodeBitmap(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(file);
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, file, targetMime, quality, maxDimension, fillWhite, forceImageData } = event.data;

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await decodeBitmap(file);
    const { width, height } = computeTargetSize(bitmap.width, bitmap.height, maxDimension);

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D OffscreenCanvas context.');
    }

    if (fillWhite) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    if (!forceImageData) {
      const blob = await canvas.convertToBlob({ type: targetMime, quality });
      if (blob.type === targetMime) {
        const res: WorkerResponse = { id, ok: true, blob };
        self.postMessage(res);
        return;
      }
    }

    const imgData = ctx.getImageData(0, 0, width, height);
    const buffer = imgData.data.buffer.slice(0);
    const res: WorkerResponse = {
      id,
      ok: true,
      imageData: { buffer, width, height },
    };
    (self as unknown as Worker).postMessage(res, [buffer]);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to decode or convert image.';
    const res: WorkerResponse = { id, ok: false, error: message };
    self.postMessage(res);
  } finally {
    bitmap?.close();
  }
};
