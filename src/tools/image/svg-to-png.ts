import {
  assertNotAborted,
  replaceExtension,
  type ConversionOutput,
  type ConvertContext,
  type ConvertOptions,
} from '../common/format-bytes';

function parseSvgDimensions(svgEl: SVGSVGElement): { width: number; height: number } {
  const rawW = svgEl.getAttribute('width');
  const rawH = svgEl.getAttribute('height');
  const numW = rawW ? parseFloat(rawW) : NaN;
  const numH = rawH ? parseFloat(rawH) : NaN;

  if (Number.isFinite(numW) && numW > 0 && Number.isFinite(numH) && numH > 0) {
    return { width: numW, height: numH };
  }

  const viewBox = svgEl.getAttribute('viewBox');
  if (viewBox) {
    const parts = viewBox
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && parts[2] > 0 && Number.isFinite(parts[3]) && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }

  return { width: 512, height: 512 };
}

export async function loadSvgAsImage(file: Blob): Promise<{
  image: HTMLImageElement;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  const text = await file.text();
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const parseError = doc.querySelector('parsererror');
  const root = doc.documentElement;

  if (parseError || !root || root.tagName.toLowerCase() !== 'svg') {
    throw new Error('The selected file is not a valid SVG document.');
  }

  const svgEl = root as unknown as SVGSVGElement;
  const { width, height } = parseSvgDimensions(svgEl);

  if (!svgEl.getAttribute('xmlns')) {
    svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  if (!svgEl.getAttribute('width')) {
    svgEl.setAttribute('width', String(width));
  }
  if (!svgEl.getAttribute('height')) {
    svgEl.setAttribute('height', String(height));
  }

  const serialized = new XMLSerializer().serializeToString(svgEl);
  const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Browser could not render the SVG image.'));
    img.src = url;
  }).catch((err) => {
    URL.revokeObjectURL(url);
    throw err;
  });

  return {
    image,
    width: Math.max(1, Math.round(image.naturalWidth || width)),
    height: Math.max(1, Math.round(image.naturalHeight || height)),
    cleanup: () => URL.revokeObjectURL(url),
  };
}

export async function convertSvgToPng(
  files: File[],
  options: ConvertOptions,
  ctx: ConvertContext,
): Promise<ConversionOutput[]> {
  const scale = options.scale && options.scale > 0 ? options.scale : 2;
  const outputs: ConversionOutput[] = [];

  for (let i = 0; i < files.length; i += 1) {
    assertNotAborted(ctx.signal);
    const file = files[i];
    ctx.onProgress(Math.round((i / files.length) * 100), `Rendering ${file.name} at ${scale}x...`);

    const { image, width, height, cleanup } = await loadSvgAsImage(file);
    try {
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      if (targetW > 16384 || targetH > 16384) {
        throw new Error(`Scaled SVG (${targetW}×${targetH}) exceeds browser canvas limits.`);
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('Could not initialize 2D Canvas context.');
      }

      context.drawImage(image, 0, 0, targetW, targetH);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob || blob.type !== 'image/png') {
        throw new Error(`Failed to export PNG for ${file.name}.`);
      }

      outputs.push({
        filename: replaceExtension(file.name, 'png'),
        blob,
        originalSize: file.size,
        newSize: blob.size,
      });
    } finally {
      cleanup();
    }
  }

  ctx.onProgress(100, `Converted ${outputs.length} ${outputs.length === 1 ? 'SVG' : 'SVGs'} to PNG.`);
  return outputs;
}
