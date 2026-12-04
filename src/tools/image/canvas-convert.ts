import {
  assertNotAborted,
  extensionFromMime,
  replaceExtension,
  type ConversionOutput,
  type ConvertContext,
  type ConvertOptions,
} from '../common/format-bytes';
import type { WorkerRequest, WorkerResponse } from './image-worker';

function computeTargetSize(
  width: number,
  height: number,
  maxDimension?: number,
): { width: number; height: number } {
  if (!maxDimension || maxDimension <= 0) return { width, height };
  const longest = Math.max(width, height);
  if (longest <= maxDimension) return { width, height };
  const ratio = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

async function decodeBitmapMain(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(file);
  }
}

async function encodeWithJsquash(
  raw: { buffer: ArrayBuffer; width: number; height: number },
  targetMime: string,
  quality: number,
): Promise<Blob> {
  const imageData = new ImageData(new Uint8ClampedArray(raw.buffer), raw.width, raw.height);
  const q100 = Math.max(1, Math.min(100, Math.round(quality * 100)));

  if (targetMime === 'image/webp') {
    const { default: encodeWebp } = await import('@jsquash/webp/encode');
    const encoded = await encodeWebp(imageData, { quality: q100 });
    return new Blob([encoded], { type: 'image/webp' });
  }

  if (targetMime === 'image/avif') {
    const { default: encodeAvif } = await import('@jsquash/avif/encode');
    const encoded = await encodeAvif(imageData, { quality: q100, speed: 6 });
    return new Blob([encoded], { type: 'image/avif' });
  }

  throw new Error(`No WebAssembly fallback encoder available for ${targetMime}.`);
}

async function convertViaMainCanvas(
  file: Blob,
  targetMime: string,
  quality: number,
  maxDimension: number | undefined,
  fillWhite: boolean,
  forceImageData: boolean,
): Promise<Blob> {
  const bitmap = await decodeBitmapMain(file);
  try {
    const { width, height } = computeTargetSize(bitmap.width, bitmap.height, maxDimension);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D Canvas context.');

    if (fillWhite) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    if (!forceImageData) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, targetMime, quality),
      );
      if (blob && blob.type === targetMime) {
        return blob;
      }
    }

    const imgData = ctx.getImageData(0, 0, width, height);
    return await encodeWithJsquash(
      { buffer: imgData.data.buffer.slice(0), width, height },
      targetMime,
      quality,
    );
  } finally {
    bitmap.close();
  }
}

function runInWorker(
  worker: Worker,
  request: WorkerRequest,
  signal: AbortSignal,
): Promise<WorkerResponse> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Conversion cancelled.', 'AbortError'));
    };

    const onMessage = (event: MessageEvent<WorkerResponse>) => {
      if (event.data.id !== request.id) return;
      cleanup();
      resolve(event.data);
    };

    const onError = (event: ErrorEvent) => {
      cleanup();
      reject(new Error(event.message || 'Image worker crashed.'));
    };

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };

    if (signal.aborted) {
      onAbort();
      return;
    }

    signal.addEventListener('abort', onAbort, { once: true });
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage(request);
  });
}

function detectCompressorMime(file: File): string {
  const type = (file.type || '').toLowerCase();
  if (type === 'image/jpeg' || type === 'image/png' || type === 'image/webp') {
    return type;
  }
  const name = file.name.toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export async function convertCanvasImages(
  slug: string,
  files: File[],
  options: ConvertOptions,
  ctx: ConvertContext,
): Promise<ConversionOutput[]> {
  const outputs: ConversionOutput[] = [];
  const supportsOffscreen = typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined';

  let worker: Worker | null = null;
  if (supportsOffscreen) {
    try {
      worker = new Worker(new URL('./image-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
  }

  const abortWorker = () => {
    if (worker) {
      worker.terminate();
      worker = null;
    }
  };
  ctx.signal.addEventListener('abort', abortWorker, { once: true });

  try {
    let requestId = 1;
    for (let i = 0; i < files.length; i += 1) {
      assertNotAborted(ctx.signal);
      const file = files[i];
      ctx.onProgress(Math.round((i / files.length) * 100), `Converting ${file.name} (${i + 1} of ${files.length})...`);

      let targetMime = 'image/webp';
      if (slug === 'webp-to-jpg' || slug === 'avif-to-jpg') {
        targetMime = 'image/jpeg';
      } else if (slug === 'webp-to-png') {
        targetMime = 'image/png';
      } else if (slug === 'jpg-to-avif') {
        targetMime = 'image/avif';
      } else if (slug === 'image-compressor') {
        targetMime = detectCompressorMime(file);
      }

      const fillWhite = targetMime === 'image/jpeg';
      const forceImageData = targetMime === 'image/avif';

      let outputBlob: Blob;
      if (worker) {
        const res = await runInWorker(
          worker,
          {
            id: requestId++,
            file,
            targetMime,
            quality: options.quality,
            maxDimension: options.maxDimension,
            fillWhite,
            forceImageData,
          },
          ctx.signal,
        );

        if (!res.ok) {
          throw new Error(res.error || `Could not convert ${file.name}.`);
        }

        if (res.blob && res.blob.type === targetMime) {
          outputBlob = res.blob;
        } else if (res.imageData) {
          outputBlob = await encodeWithJsquash(res.imageData, targetMime, options.quality);
        } else {
          throw new Error(`Browser returned unexpected format for ${file.name}.`);
        }
      } else {
        outputBlob = await convertViaMainCanvas(
          file,
          targetMime,
          options.quality,
          options.maxDimension,
          fillWhite,
          forceImageData,
        );
      }

      if (outputBlob.type !== targetMime) {
        throw new Error(`Could not encode ${file.name} as ${targetMime} in this browser.`);
      }

      outputs.push({
        filename: replaceExtension(file.name, extensionFromMime(targetMime)),
        blob: outputBlob,
        originalSize: file.size,
        newSize: outputBlob.size,
      });
    }

    ctx.onProgress(100, `Converted ${outputs.length} ${outputs.length === 1 ? 'file' : 'files'}.`);
    return outputs;
  } finally {
    ctx.signal.removeEventListener('abort', abortWorker);
    abortWorker();
  }
}
