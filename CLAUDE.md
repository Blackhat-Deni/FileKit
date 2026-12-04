# Free Converter Tools Site — Engineering Rules

This project is a static, 100% client-side file converter web app built with **Astro + TypeScript** and deployed to **Cloudflare Pages**.

## Hard Rules (Non-Negotiable)

1. **No file ever leaves the browser.**
   - No upload endpoints, no backend, no database, no serverless functions that touch user files.
   - All image and video conversions execute locally on the visitor's device (Web Workers / Canvas / `OffscreenCanvas` / WebAssembly).

2. **Do NOT set COOP/COEP headers.**
   - Never add `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` headers—they break third-party ad scripts.
   - Always use the **single-thread** `@ffmpeg/ffmpeg` core.

3. **Do NOT bundle the ffmpeg `.wasm` core.**
   - The ffmpeg core `.wasm` (~30 MB) exceeds Cloudflare Pages' 25 MiB per-file limit.
   - Load it at runtime from jsDelivr using `toBlobURL` (and only after the user initiates a conversion).

4. **Lazy-load every tool library.**
   - Tool libraries (`heic2any`, `@jsquash/webp`, `@jsquash/avif`, `fflate`, `@ffmpeg/ffmpeg`, `@ffmpeg/util`) must be dynamically imported (`import(...)`) only after the visitor picks a file or clicks Convert—never on initial page load.

5. **Verify encoded MIME types.**
   - After `canvas.toBlob(type, quality)` or `OffscreenCanvas.convertToBlob`, verify that the returned Blob's `type` matches the requested MIME type. Some browsers silently fall back to `image/png` when Canvas cannot encode WebP or AVIF; fall back to `@jsquash/webp` or `@jsquash/avif` when needed.

6. **Single ad component & placeholder config.**
   - Keep `SITE_NAME`, `SITE_URL`, and `ADSENSE_CLIENT` centralized in `src/config/site.ts`. Never hard-code site name or domain elsewhere.
   - All display ads must go through `src/components/AdSlot.astro`, which reserves fixed layout height (for Core Web Vitals) and renders nothing while `ADSENSE_CLIENT` is empty.
   - Never place ads adjacent to or styled like Convert/Download buttons.

7. **Quality & testing bar.**
   - Clean up object URLs (`URL.revokeObjectURL`) and ffmpeg virtual filesystem files (`ffmpeg.deleteFile`) after use.
   - Announce conversion status via `aria-live` regions, support keyboard navigation, and work cleanly down to 360px viewport width.
   - Every tool must have Playwright browser tests verifying output magic bytes (not just file existence) and confirming zero network requests carry user files.
