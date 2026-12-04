import {
  assertNotAborted,
  extensionFromMime,
  replaceExtension,
  type ConversionOutput,
  type ConvertContext,
  type ConvertOptions,
} from '../common/format-bytes';

export async function convertHeicImages(
  files: File[],
  options: ConvertOptions,
  ctx: ConvertContext,
): Promise<ConversionOutput[]> {
  ctx.onProgress(5, 'Loading HEIC decoder...');
  const { default: heic2any } = await import('heic2any');

  const targetMime = options.outputFormat === 'image/png' ? 'image/png' : 'image/jpeg';
  const ext = extensionFromMime(targetMime);
  const outputs: ConversionOutput[] = [];

  for (let i = 0; i < files.length; i += 1) {
    assertNotAborted(ctx.signal);
    const file = files[i];
    ctx.onProgress(
      Math.round(((i + 0.2) / files.length) * 100),
      `Decoding ${file.name} (${i + 1} of ${files.length})...`,
    );

    const result = await heic2any({
      blob: file,
      toType: targetMime,
      quality: targetMime === 'image/jpeg' ? options.quality : undefined,
      multiple: true,
    });

    assertNotAborted(ctx.signal);
    const blobs = Array.isArray(result) ? result : [result];
    if (blobs.length === 0) {
      throw new Error(`No images were decoded from ${file.name}.`);
    }

    const baseFilename = replaceExtension(file.name, ext);
    blobs.forEach((blob, idx) => {
      const filename =
        blobs.length === 1
          ? baseFilename
          : baseFilename.replace(new RegExp(`\\.${ext}$`), `-${idx + 1}.${ext}`);

      outputs.push({
        filename,
        blob: blob.type === targetMime ? blob : new Blob([blob], { type: targetMime }),
        originalSize: file.size,
        newSize: blob.size,
      });
    });
  }

  ctx.onProgress(100, `Converted ${outputs.length} ${outputs.length === 1 ? 'image' : 'images'}.`);
  return outputs;
}
