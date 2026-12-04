export interface ConversionOutput {
  filename: string;
  blob: Blob;
  originalSize: number;
  newSize: number;
}

export interface ConvertOptions {
  quality: number;
  maxDimension?: number;
  outputFormat?: string;
  scale?: number;
  icoSizes?: number[];
  webmCodec?: 'vp8' | 'vp9';
  gifFps?: number;
  gifWidth?: number;
  gifStart?: number;
  gifEnd?: number;
  resize720?: boolean;
}

export interface ConvertContext {
  signal: AbortSignal;
  onProgress: (percent: number, message: string) => void;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

export function formatDelta(originalSize: number, newSize: number): string {
  if (originalSize <= 0) return '';
  const diff = originalSize - newSize;
  const pct = Math.round((Math.abs(diff) / originalSize) * 100);
  if (diff > 0) return `${pct}% smaller`;
  if (diff < 0) return `${pct}% larger`;
  return 'same size';
}

export function replaceExtension(filename: string, newExt: string): string {
  const cleanExt = newExt.replace(/^\./, '').toLowerCase();
  const base = filename.replace(/\.[^/.]+$/, '') || 'converted';
  return `${base}.${cleanExt}`;
}

export function extensionFromMime(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    case 'image/x-icon':
      return 'ico';
    case 'image/gif':
      return 'gif';
    case 'video/mp4':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/wav':
      return 'wav';
    case 'audio/mp4':
      return 'm4a';
    default:
      return 'bin';
  }
}

export function fileMatchesAccept(file: File, accept: string): boolean {
  const tokens = accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const fileName = file.name.toLowerCase();
  const fileType = (file.type || '').toLowerCase();

  return tokens.some((token) => {
    if (token.startsWith('.')) {
      return fileName.endsWith(token);
    }
    if (token.endsWith('/*')) {
      const prefix = token.slice(0, -1);
      return fileType.startsWith(prefix);
    }
    return fileType === token;
  });
}

export function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException('Conversion cancelled.', 'AbortError');
  }
}
