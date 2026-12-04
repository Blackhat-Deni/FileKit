import {
  assertNotAborted,
  replaceExtension,
  type ConversionOutput,
  type ConvertContext,
  type ConvertOptions,
} from '../common/format-bytes';
import { loadSvgAsImage } from './svg-to-png';

async function decodeSourceForIco(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
  if (isSvg) {
    const svg = await loadSvgAsImage(file);
    return {
      source: svg.image,
      width: svg.width,
      height: svg.height,
      cleanup: svg.cleanup,
    };
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await createImageBitmap(file);
  }

  return {
    source: bitmap,
    width: bitmap.width,
    height: bitmap.height,
    cleanup: () => bitmap.close(),
  };
}

async function renderPngEntry(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  size: number,
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D Canvas context.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const ratio = Math.min(size / srcWidth, size / srcHeight);
  const drawW = Math.max(1, Math.round(srcWidth * ratio));
  const drawH = Math.max(1, Math.round(srcHeight * ratio));
  const offsetX = Math.floor((size - drawW) / 2);
  const offsetY = Math.floor((size - drawH) / 2);

  ctx.drawImage(source, offsetX, offsetY, drawW, drawH);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error(`Failed to render ${size}×${size} PNG frame for ICO.`);
  }
  return new Uint8Array(await blob.arrayBuffer());
}

function buildIcoContainer(frames: { size: number; png: Uint8Array }[]): Blob {
  const headerSize = 6;
  const dirEntrySize = 16;
  const dataOffsetStart = headerSize + frames.length * dirEntrySize;
  const totalPayload = frames.reduce((sum, f) => sum + f.png.byteLength, 0);

  const buffer = new ArrayBuffer(dataOffsetStart + totalPayload);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // ICONDIR header
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = 1 (ICO)
  view.setUint16(4, frames.length, true);

  let currentOffset = dataOffsetStart;
  frames.forEach((frame, index) => {
    const entryOffset = headerSize + index * dirEntrySize;
    const dim = frame.size >= 256 ? 0 : frame.size;

    view.setUint8(entryOffset + 0, dim); // width
    view.setUint8(entryOffset + 1, dim); // height
    view.setUint8(entryOffset + 2, 0); // color palette count
    view.setUint8(entryOffset + 3, 0); // reserved
    view.setUint16(entryOffset + 4, 1, true); // color planes
    view.setUint16(entryOffset + 6, 32, true); // bits per pixel
    view.setUint32(entryOffset + 8, frame.png.byteLength, true); // image size
    view.setUint32(entryOffset + 12, currentOffset, true); // image offset

    bytes.set(frame.png, currentOffset);
    currentOffset += frame.png.byteLength;
  });

  return new Blob([buffer], { type: 'image/x-icon' });
}

export async function convertToIco(
  files: File[],
  options: ConvertOptions,
  ctx: ConvertContext,
): Promise<ConversionOutput[]> {
  const sizes = (options.icoSizes && options.icoSizes.length > 0 ? options.icoSizes : [16, 32, 48])
    .filter((s) => s >= 16 && s <= 256)
    .sort((a, b) => a - b);

  if (sizes.length === 0) {
    throw new Error('Select at least one icon size before converting.');
  }

  const outputs: ConversionOutput[] = [];

  for (let i = 0; i < files.length; i += 1) {
    assertNotAborted(ctx.signal);
    const file = files[i];
    ctx.onProgress(Math.round((i / files.length) * 100), `Building ICO for ${file.name}...`);

    const decoded = await decodeSourceForIco(file);
    try {
      const frames: { size: number; png: Uint8Array }[] = [];
      for (const size of sizes) {
        assertNotAborted(ctx.signal);
        const png = await renderPngEntry(decoded.source, decoded.width, decoded.height, size);
        frames.push({ size, png });
      }

      const icoBlob = buildIcoContainer(frames);
      outputs.push({
        filename: replaceExtension(file.name, 'ico'),
        blob: icoBlob,
        originalSize: file.size,
        newSize: icoBlob.size,
      });
    } finally {
      decoded.cleanup();
    }
  }

  ctx.onProgress(100, `Created ${outputs.length} ${outputs.length === 1 ? 'ICO file' : 'ICO files'}.`);
  return outputs;
}
