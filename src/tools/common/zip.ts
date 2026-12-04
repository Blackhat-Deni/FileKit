import type { ConversionOutput } from './format-bytes';

function makeUniqueFilename(name: string, used: Map<string, number>): string {
  const count = used.get(name) ?? 0;
  used.set(name, count + 1);
  if (count === 0) return name;
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return `${name}-${count + 1}`;
  return `${name.slice(0, dot)}-${count + 1}${name.slice(dot)}`;
}

export async function createZipBlob(outputs: ConversionOutput[]): Promise<Blob> {
  const { zipSync } = await import('fflate');
  const entries: Record<string, Uint8Array> = {};
  const used = new Map<string, number>();

  for (const item of outputs) {
    const uniqueName = makeUniqueFilename(item.filename, used);
    const buf = new Uint8Array(await item.blob.arrayBuffer());
    entries[uniqueName] = buf;
  }

  const zipped = zipSync(entries, { level: 0 });
  const bytes = new Uint8Array(zipped.byteLength);
  bytes.set(zipped);
  return new Blob([bytes.buffer], { type: 'application/zip' });
}
