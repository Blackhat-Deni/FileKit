import { expect, test, type Download, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const FIXTURES = path.resolve(process.cwd(), 'tests/fixtures');

async function readDownloadBytes(download: Download): Promise<Uint8Array> {
  const filePath = await download.path();
  if (!filePath) throw new Error('Download path was null');
  const buf = await fs.readFile(filePath);
  return new Uint8Array(buf);
}

function ascii(bytes: Uint8Array, start: number, len: number): string {
  return String.fromCharCode(...bytes.slice(start, start + len));
}

async function assertNoFileUpload(page: Page, action: () => Promise<void>) {
  const unexpectedRequests: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (req.method() !== 'GET' || (!url.startsWith('http://127.0.0.1:4399') && !url.startsWith('blob:') && !url.startsWith('data:') && !url.startsWith('https://cdn.jsdelivr.net/npm/@ffmpeg/core'))) {
      unexpectedRequests.push(`${req.method()} ${url}`);
    }
  });
  await action();
  expect(unexpectedRequests).toEqual([]);
}

test('home, hubs, legal pages, sitemap, and robots render cleanly', async ({ page, request }) => {
  for (const route of ['/', '/image-tools/', '/video-tools/', '/about/', '/contact/', '/privacy/', '/terms/']) {
    const res = await page.goto(route);
    expect(res?.status()).toBe(200);
    await expect(page.locator('h1')).toBeVisible();
  }

  const robotsRes = await request.get('/robots.txt');
  expect(robotsRes.status()).toBe(200);

  const sitemapRes = await request.get('/sitemap-index.xml');
  expect(sitemapRes.status()).toBe(200);
});

test('responsive 360px layout and lazy-loading check on tool page', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const loadedScripts: string[] = [];
  page.on('request', (req) => {
    if (req.resourceType() === 'script') {
      loadedScripts.push(req.url());
    }
  });

  await page.goto('/convert/jpg-to-webp/');
  await expect(page.locator('h1')).toContainText('Convert JPG to WebP');

  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasOverflow).toBe(false);

  // Heavy encoders must not load on initial page view
  expect(loadedScripts.some((u) => u.includes('ffmpeg') || u.includes('heic2any') || u.includes('jsquash'))).toBe(false);
});

test('jpg-to-webp converts single and batch ZIP with valid magic bytes', async ({ page }) => {
  await assertNoFileUpload(page, async () => {
    await page.goto('/convert/jpg-to-webp/');
    await page.locator('[data-file-input]').setInputFiles([
      path.join(FIXTURES, 'sample.jpg'),
      path.join(FIXTURES, 'sample2.jpg'),
    ]);
    await page.locator('[data-convert-btn]').click();
    await expect(page.locator('.result-item')).toHaveCount(2);

    const downloadPromise = page.waitForEvent('download');
    await page.locator('.result-item a[download]').first().click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('sample.webp');
    const bytes = await readDownloadBytes(download);
    expect(ascii(bytes, 0, 4)).toBe('RIFF');
    expect(ascii(bytes, 8, 4)).toBe('WEBP');

    const zipPromise = page.waitForEvent('download');
    await page.locator('[data-zip-btn]').click();
    const zipDownload = await zipPromise;
    const zipBytes = await readDownloadBytes(zipDownload);
    expect(zipBytes[0]).toBe(0x50); // P
    expect(zipBytes[1]).toBe(0x4b); // K
  });
});

test('webp-to-jpg and webp-to-png produce valid JPEG and PNG bytes', async ({ page }) => {
  await page.goto('/convert/webp-to-jpg/');
  await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.webp'));
  await page.locator('[data-convert-btn]').click();
  await expect(page.locator('.result-item')).toHaveCount(1);

  const jpgDlPromise = page.waitForEvent('download');
  await page.locator('.result-item a[download]').first().click();
  const jpgBytes = await readDownloadBytes(await jpgDlPromise);
  expect(jpgBytes[0]).toBe(0xff);
  expect(jpgBytes[1]).toBe(0xd8);
  expect(jpgBytes[2]).toBe(0xff);

  await page.goto('/convert/webp-to-png/');
  await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.webp'));
  await page.locator('[data-convert-btn]').click();
  await expect(page.locator('.result-item')).toHaveCount(1);

  const pngDlPromise = page.waitForEvent('download');
  await page.locator('.result-item a[download]').first().click();
  const pngBytes = await readDownloadBytes(await pngDlPromise);
  expect(Array.from(pngBytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
});

test('png-to-webp and image-compressor produce valid outputs', async ({ page }) => {
  await page.goto('/convert/png-to-webp/');
  await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.png'));
  await page.locator('[data-convert-btn]').click();
  const webpDl = page.waitForEvent('download');
  await page.locator('.result-item a[download]').first().click();
  const webpBytes = await readDownloadBytes(await webpDl);
  expect(ascii(webpBytes, 0, 4)).toBe('RIFF');
  expect(ascii(webpBytes, 8, 4)).toBe('WEBP');

  await page.goto('/convert/image-compressor/');
  await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.jpg'));
  await page.locator('[data-convert-btn]').click();
  const compDl = page.waitForEvent('download');
  await page.locator('.result-item a[download]').first().click();
  const compBytes = await readDownloadBytes(await compDl);
  expect(compBytes[0]).toBe(0xff);
  expect(compBytes[1]).toBe(0xd8);
});

test('png-to-ico and svg-to-png produce valid ICO and PNG outputs', async ({ page }) => {
  await page.goto('/convert/png-to-ico/');
  await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.png'));
  await page.locator('[data-convert-btn]').click();
  const icoDl = page.waitForEvent('download');
  await page.locator('.result-item a[download]').first().click();
  const icoBytes = await readDownloadBytes(await icoDl);
  expect(Array.from(icoBytes.slice(0, 4))).toEqual([0x00, 0x00, 0x01, 0x00]);

  await page.goto('/convert/svg-to-png/');
  await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.svg'));
  await page.locator('[data-convert-btn]').click();
  const pngDl = page.waitForEvent('download');
  await page.locator('.result-item a[download]').first().click();
  const pngBytes = await readDownloadBytes(await pngDl);
  expect(Array.from(pngBytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
});

test('jpg-to-avif and avif-to-jpg produce valid AVIF and JPEG outputs', async ({ page }) => {
  await page.goto('/convert/jpg-to-avif/');
  await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.jpg'));
  await page.locator('[data-convert-btn]').click();
  await expect(page.locator('.result-item')).toHaveCount(1, { timeout: 45_000 });
  const avifDl = page.waitForEvent('download');
  await page.locator('.result-item a[download]').first().click();
  const avifBytes = await readDownloadBytes(await avifDl);
  expect(ascii(avifBytes, 4, 4)).toBe('ftyp');

  await page.goto('/convert/avif-to-jpg/');
  await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.avif'));
  await page.locator('[data-convert-btn]').click();
  await expect(page.locator('.result-item')).toHaveCount(1);
  const jpgDl = page.waitForEvent('download');
  await page.locator('.result-item a[download]').first().click();
  const jpgBytes = await readDownloadBytes(await jpgDl);
  expect(jpgBytes[0]).toBe(0xff);
  expect(jpgBytes[1]).toBe(0xd8);
});

test('heic-to-jpg handles HEIC conversion or clear error on invalid file', async ({ page }) => {
  await page.goto('/convert/heic-to-jpg/');
  const heicPath = path.join(FIXTURES, 'sample.heic');
  let hasHeic = false;
  try {
    await fs.access(heicPath);
    hasHeic = true;
  } catch {
    hasHeic = false;
  }

  if (hasHeic) {
    await page.locator('[data-file-input]').setInputFiles(heicPath);
    await page.locator('[data-convert-btn]').click();
    await expect(page.locator('.result-item')).toHaveCount(1, { timeout: 45_000 });
    const dl = page.waitForEvent('download');
    await page.locator('.result-item a[download]').first().click();
    const bytes = await readDownloadBytes(await dl);
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xd8);
  } else {
    await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.jpg'));
    await expect(page.locator('[data-error-box]')).toBeVisible();
  }
});

test('video tools convert sample clips with valid output magic bytes', async ({ page }) => {
  test.setTimeout(240_000);
  await assertNoFileUpload(page, async () => {
    // 1. mov-to-mp4
    await page.goto('/convert/mov-to-mp4/');
    await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.mov'));
    await page.locator('[data-convert-btn]').click();
    await expect(page.locator('.result-item')).toHaveCount(1, { timeout: 60_000 });
    const mp4Dl = page.waitForEvent('download');
    await page.locator('.result-item a[download]').first().click();
    const mp4Bytes = await readDownloadBytes(await mp4Dl);
    expect(ascii(mp4Bytes, 4, 4)).toBe('ftyp');

    // 2. video-compressor
    await page.goto('/convert/video-compressor/');
    await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.mp4'));
    await page.locator('[data-convert-btn]').click();
    await expect(page.locator('.result-item')).toHaveCount(1, { timeout: 60_000 });
    const compDl = page.waitForEvent('download');
    await page.locator('.result-item a[download]').first().click();
    const compBytes = await readDownloadBytes(await compDl);
    expect(ascii(compBytes, 4, 4)).toBe('ftyp');

    // 3. video-to-gif
    await page.goto('/convert/video-to-gif/');
    await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.mp4'));
    await page.locator('[data-convert-btn]').click();
    await expect(page.locator('.result-item')).toHaveCount(1, { timeout: 60_000 });
    const gifDl = page.waitForEvent('download');
    await page.locator('.result-item a[download]').first().click();
    const gifBytes = await readDownloadBytes(await gifDl);
    expect(ascii(gifBytes, 0, 4)).toBe('GIF8');

    // 4. mp4-to-webm
    await page.goto('/convert/mp4-to-webm/');
    await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.mp4'));
    await page.locator('[data-convert-btn]').click();
    await expect(page.locator('.result-item')).toHaveCount(1, { timeout: 60_000 });
    const webmDl = page.waitForEvent('download');
    await page.locator('.result-item a[download]').first().click();
    const webmBytes = await readDownloadBytes(await webmDl);
    expect(Array.from(webmBytes.slice(0, 4))).toEqual([0x1a, 0x45, 0xdf, 0xa3]);

    // 5. mp4-to-mp3
    await page.goto('/convert/mp4-to-mp3/');
    await page.locator('[data-file-input]').setInputFiles(path.join(FIXTURES, 'sample.mp4'));
    await page.locator('[data-convert-btn]').click();
    await expect(page.locator('.result-item')).toHaveCount(1, { timeout: 60_000 });
    const mp3Dl = page.waitForEvent('download');
    await page.locator('.result-item a[download]').first().click();
    const mp3Bytes = await readDownloadBytes(await mp3Dl);
    const isId3 = ascii(mp3Bytes, 0, 3) === 'ID3';
    const isMpegSync = mp3Bytes[0] === 0xff && (mp3Bytes[1] & 0xe0) === 0xe0;
    expect(isId3 || isMpegSync).toBe(true);
  });
});
