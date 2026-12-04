import type { FFmpeg } from '@ffmpeg/ffmpeg';
import { FFMPEG_CORE_BASE_URL } from '../../config/site';
import {
  assertNotAborted,
  replaceExtension,
  type ConversionOutput,
  type ConvertContext,
  type ConvertOptions,
} from '../common/format-bytes';

let ffmpegInstance: FFmpeg | null = null;
let coreBlobUrls: { coreURL: string; wasmURL: string } | null = null;

function sanitizeInputName(file: File): string {
  const match = file.name.toLowerCase().match(/\.[a-z0-9]{1,8}$/);
  const ext = match ? match[0] : '.mp4';
  return `input_${Date.now()}${ext}`;
}

async function getFFmpeg(ctx: ConvertContext): Promise<FFmpeg> {
  assertNotAborted(ctx.signal);

  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }

  ctx.onProgress(5, 'Loading FFmpeg WebAssembly engine (first run only)...');
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
    import('@ffmpeg/ffmpeg'),
    import('@ffmpeg/util'),
  ]);

  assertNotAborted(ctx.signal);

  if (!coreBlobUrls) {
    const [coreURL, wasmURL] = await Promise.all([
      toBlobURL(`${FFMPEG_CORE_BASE_URL}/ffmpeg-core.js`, 'text/javascript'),
      toBlobURL(`${FFMPEG_CORE_BASE_URL}/ffmpeg-core.wasm`, 'application/wasm'),
    ]);
    coreBlobUrls = { coreURL, wasmURL };
  }

  assertNotAborted(ctx.signal);

  const ffmpeg = new FFmpeg();
  await ffmpeg.load({
    coreURL: coreBlobUrls.coreURL,
    wasmURL: coreBlobUrls.wasmURL,
  });

  ffmpegInstance = ffmpeg;
  return ffmpeg;
}

function terminateFFmpeg(): void {
  if (ffmpegInstance) {
    try {
      ffmpegInstance.terminate();
    } catch {
      // Ignore worker termination errors.
    }
    ffmpegInstance = null;
  }
}

function qualityToCrf(quality: number): number {
  const clamped = Math.max(0.3, Math.min(0.95, quality));
  // 0.72 -> ~28, 0.95 -> 18, 0.30 -> 36
  return Math.round(42 - clamped * 20);
}

export async function convertVideoFile(
  slug: string,
  file: File,
  options: ConvertOptions,
  ctx: ConvertContext,
): Promise<ConversionOutput[]> {
  const onAbort = () => {
    terminateFFmpeg();
  };
  ctx.signal.addEventListener('abort', onAbort, { once: true });

  let ffmpeg: FFmpeg | null = null;
  let inputName = '';
  let outputName = '';

  const logs: string[] = [];
  const logListener = ({ message }: { message: string }) => {
    logs.push(message);
    if (logs.length > 40) logs.shift();
  };
  const progressListener = ({ progress }: { progress: number }) => {
    const pct = Math.max(10, Math.min(98, Math.round(10 + progress * 88)));
    ctx.onProgress(pct, `Processing ${file.name} (${pct}%)...`);
  };

  try {
    ffmpeg = await getFFmpeg(ctx);
    assertNotAborted(ctx.signal);

    ffmpeg.on('log', logListener);
    ffmpeg.on('progress', progressListener);

    ctx.onProgress(10, `Reading ${file.name} into memory...`);
    const { fetchFile } = await import('@ffmpeg/util');
    inputName = sanitizeInputName(file);
    await ffmpeg.writeFile(inputName, await fetchFile(file), { signal: ctx.signal });
    assertNotAborted(ctx.signal);

    let outExt = 'mp4';
    let outMime = 'video/mp4';
    let exitCode = 1;

    if (slug === 'mov-to-mp4') {
      outputName = `output_${Date.now()}.mp4`;
      outExt = 'mp4';
      outMime = 'video/mp4';
      ctx.onProgress(15, 'Trying fast stream copy (-c copy)...');
      exitCode = await ffmpeg.exec(
        ['-i', inputName, '-c', 'copy', '-movflags', '+faststart', outputName],
        undefined,
        { signal: ctx.signal },
      );

      if (exitCode !== 0) {
        assertNotAborted(ctx.signal);
        try {
          await ffmpeg.deleteFile(outputName);
        } catch {
          // Ignore if no partial output exists.
        }
        ctx.onProgress(20, 'Stream copy incompatible; re-encoding to H.264/AAC MP4...');
        exitCode = await ffmpeg.exec(
          ['-i', inputName, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-movflags', '+faststart', outputName],
          undefined,
          { signal: ctx.signal },
        );
      }
    } else if (slug === 'video-compressor') {
      outputName = `output_${Date.now()}.mp4`;
      outExt = 'mp4';
      outMime = 'video/mp4';
      const crf = String(qualityToCrf(options.quality));
      const args = ['-i', inputName, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf];
      if (options.resize720) {
        args.push('-vf', 'scale=-2:720');
      }
      args.push('-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputName);
      ctx.onProgress(15, 'Compressing video...');
      exitCode = await ffmpeg.exec(args, undefined, { signal: ctx.signal });
    } else if (slug === 'video-to-gif') {
      outputName = `output_${Date.now()}.gif`;
      outExt = 'gif';
      outMime = 'image/gif';
      const fps = Math.max(2, Math.min(30, Math.round(options.gifFps || 12)));
      const width = Math.max(120, Math.min(1280, Math.round(options.gifWidth || 480)));
      const args: string[] = [];
      if (options.gifStart !== undefined && options.gifStart > 0) {
        args.push('-ss', String(options.gifStart));
      }
      if (options.gifEnd !== undefined && options.gifEnd > 0) {
        if (options.gifStart !== undefined && options.gifEnd <= options.gifStart) {
          throw new Error('GIF end time must be greater than start time.');
        }
        args.push('-to', String(options.gifEnd));
      }
      args.push(
        '-i',
        inputName,
        '-vf',
        `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
        outputName,
      );
      ctx.onProgress(15, 'Generating GIF palette and frames...');
      exitCode = await ffmpeg.exec(args, undefined, { signal: ctx.signal });
    } else if (slug === 'mp4-to-webm') {
      outputName = `output_${Date.now()}.webm`;
      outExt = 'webm';
      outMime = 'video/webm';
      const codecArgs =
        options.webmCodec === 'vp9'
          ? ['-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-c:a', 'libopus']
          : ['-c:v', 'libvpx', '-crf', '10', '-b:v', '1M', '-c:a', 'libopus'];
      ctx.onProgress(15, `Encoding WebM (${options.webmCodec === 'vp9' ? 'VP9' : 'VP8'})...`);
      exitCode = await ffmpeg.exec(['-i', inputName, ...codecArgs, outputName], undefined, {
        signal: ctx.signal,
      });
    } else if (slug === 'mp4-to-mp3') {
      const audioFmt = options.outputFormat || 'mp3';
      if (audioFmt === 'wav') {
        outExt = 'wav';
        outMime = 'audio/wav';
        outputName = `output_${Date.now()}.wav`;
        exitCode = await ffmpeg.exec(
          ['-i', inputName, '-vn', '-c:a', 'pcm_s16le', outputName],
          undefined,
          { signal: ctx.signal },
        );
      } else if (audioFmt === 'm4a') {
        outExt = 'm4a';
        outMime = 'audio/mp4';
        outputName = `output_${Date.now()}.m4a`;
        exitCode = await ffmpeg.exec(
          ['-i', inputName, '-vn', '-c:a', 'aac', '-b:a', '192k', outputName],
          undefined,
          { signal: ctx.signal },
        );
      } else {
        outExt = 'mp3';
        outMime = 'audio/mpeg';
        outputName = `output_${Date.now()}.mp3`;
        exitCode = await ffmpeg.exec(
          ['-i', inputName, '-vn', '-c:a', 'libmp3lame', '-q:a', '2', outputName],
          undefined,
          { signal: ctx.signal },
        );
      }
    } else {
      throw new Error(`Unsupported video tool: ${slug}`);
    }

    assertNotAborted(ctx.signal);

    if (exitCode !== 0) {
      const tail = logs.slice(-4).join(' | ');
      throw new Error(`FFmpeg conversion failed (exit code ${exitCode}). ${tail}`);
    }

    const raw = await ffmpeg.readFile(outputName, 'binary', { signal: ctx.signal });
    if (typeof raw === 'string' || raw.byteLength === 0) {
      throw new Error('Conversion produced an empty output file.');
    }

    const copied = new Uint8Array(raw.byteLength);
    copied.set(raw);
    const outBlob = new Blob([copied.buffer], { type: outMime });

    ctx.onProgress(100, 'Conversion complete.');
    return [
      {
        filename: replaceExtension(file.name, outExt),
        blob: outBlob,
        originalSize: file.size,
        newSize: outBlob.size,
      },
    ];
  } finally {
    ctx.signal.removeEventListener('abort', onAbort);
    if (ffmpeg && ffmpeg.loaded) {
      ffmpeg.off('log', logListener);
      ffmpeg.off('progress', progressListener);
      if (inputName) {
        try {
          await ffmpeg.deleteFile(inputName);
        } catch {
          // Ignore cleanup errors.
        }
      }
      if (outputName) {
        try {
          await ffmpeg.deleteFile(outputName);
        } catch {
          // Ignore cleanup errors.
        }
      }
    }
  }
}
