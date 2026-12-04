# Free Converter Tools Site - Build Blueprint

Dec 4, 2026 · @Deni pun magar

## Project summary

Build a static website of free, browser-based file converters (images first, then video) that earns money from display ads. Every conversion runs on the visitor's device, so hosting stays near zero cost and files are never uploaded.

- **Goal:** 15 to 20 tools live, each on its own SEO-targeted page, before applying to Google AdSense.
- **Audience:** people who hit a format problem (HEIC photos from an iPhone, a WebP they cannot open, a video that is too big) and search for the exact conversion.
- **Constraints:** no server-side processing, no user accounts, no tracking beyond what ad consent requires.
- **Owner:** one developer, so prefer simple, boring tech and one shared page template over custom pages.
- **Placeholders:** the site name and domain are not decided. Keep them in one config file (`SITE_NAME`, `SITE_URL`) so they can be changed in one place.

## Tech stack and architecture

Use a static site generator with one reusable tool-page template. Each tool is a small client-side module that loads only on its own page.

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | Astro (static output) + TypeScript | Pages ship almost no JavaScript by default, so tool code loads only where needed |
| Styling | Tailwind CSS or plain CSS | Fast to write, small output |
| Image conversion | Canvas API / OffscreenCanvas in a Web Worker | Built into every browser, no dependency |
| HEIC decoding | `heic2any` | Browsers cannot decode HEIC natively (Safari aside) |
| WebP / AVIF encoding fallback | `@jsquash/webp`, `@jsquash/avif` | Use when the browser's canvas cannot encode the format |
| ZIP for batch downloads | `fflate` | Small, fast, runs in the browser |
| Video conversion | `@ffmpeg/ffmpeg` 0.12 + `@ffmpeg/util`, single-thread core | FFmpeg compiled to WebAssembly |
| Hosting | Cloudflare Pages (free tier) | Free bandwidth, global CDN, deploys from Git |
| Analytics | Cloudflare Web Analytics or Plausible, plus Google Search Console | Privacy-friendly, shows which searches bring visitors |

**Hard rules for Claude Code**

- No file ever leaves the browser. No upload endpoints, no backend, no serverless functions that touch user files.
- Do not set COOP/COEP headers. They enable multithreaded ffmpeg but break third-party ad scripts. Use the single-thread ffmpeg core.
- The ffmpeg core `.wasm` file is about 30 MB, which is over Cloudflare Pages' 25 MiB per-file limit (verify the current size). Do not bundle it. Load it at runtime from jsDelivr with `toBlobURL`.
- Lazy-load every tool library. Fetch it only after the visitor picks a file or presses Convert, never on page load.
- After encoding, check that the output Blob's `type` matches the requested format. Some browsers silently fall back to PNG when canvas cannot encode WebP or AVIF; if that happens, use the jSquash encoder instead.

## Folder structure and tool page template

Every tool page is generated from one data file and one template, so adding a tool means adding one entry plus one converter function.

```text
src/
  config/site.ts            SITE_NAME, SITE_URL, ADSENSE_CLIENT (from env)
  data/tools.ts             one entry per tool: slug, from, to, title, description, faq[], related[]
  layouts/Base.astro        head, meta, canonical, header, footer
  components/
    ToolShell.astro         drop zone, options, progress, results, download
    AdSlot.astro            renders nothing until ADSENSE_CLIENT is set
    Faq.astro
    RelatedTools.astro
  pages/
    index.astro
    convert/[slug].astro    builds every tool page from tools.ts
    image-tools.astro       hub page
    video-tools.astro       hub page
    about.astro  contact.astro  privacy.astro  terms.astro
  tools/
    image/canvas-convert.ts
    image/heic.ts
    image/ico.ts
    image/svg-to-png.ts
    video/ffmpeg-run.ts
public/
  robots.txt
  favicon.svg
```

**Tool page layout, top to bottom**

1. H1 with the exact conversion, for example "Convert HEIC to JPG".
2. One line: free, private, runs in your browser, no upload.
3. The tool (`ToolShell`).
4. Ad slot A, directly below the tool and clearly separated from the Convert and Download buttons.
5. "How to convert X to Y" in three or four steps.
6. Short, accurate text on both formats and when to choose each.
7. FAQ with four to six questions that people actually search.
8. Related tools, then ad slot B.

**`ToolShell` behaviour**

- Drag and drop, file picker, and paste from clipboard. Accept multiple files.
- Show original size, new size and percent saved per file.
- Quality slider and resize option only where they make sense (WebP, JPG, compressor).
- "Download all as ZIP" when more than one file is converted.
- Keep the original filename with the new extension.
- Cancel button, clear error messages (unsupported file, file too large, out of memory), and `URL.revokeObjectURL` after use.
- Status text in an `aria-live` region so screen readers announce progress.

## Image tool specs

Build these first. Most run on the Canvas API: decode with `createImageBitmap`, draw to a canvas, then export with `canvas.toBlob(type, quality)`. Run the work in a Web Worker with `OffscreenCanvas` where supported so the page never freezes.

| Slug | Input | Output | Implementation notes |
| --- | --- | --- | --- |
| `jpg-to-webp`, `png-to-webp` | JPG, PNG | WebP | Canvas export with a quality slider (default 0.8). Keep PNG transparency. |
| `webp-to-jpg`, `webp-to-png` | WebP | JPG, PNG | Canvas export. For JPG, fill the background white first because JPG has no transparency. |
| `heic-to-jpg` | HEIC, HEIF | JPG, PNG | Use `heic2any`. Handle multi-photo HEIC files and large iPhone photos in batches to avoid running out of memory. |
| `png-to-ico` | PNG, JPG, SVG | ICO | Write the ICO container by hand: an ICONDIR header plus PNG-encoded entries at 16, 32, 48, 64, 128 and 256 px. Let the user pick sizes. |
| `image-compressor` | JPG, PNG, WebP | Same format | Re-encode with a quality slider and optional max width or height. Show before and after size. |
| `svg-to-png` | SVG | PNG | Load the SVG into an `Image`, draw at a chosen scale (1x, 2x, 4x) onto a canvas. |
| `avif-to-jpg`, `jpg-to-avif` | AVIF, JPG | JPG, AVIF | Decode AVIF through `createImageBitmap`. Encode AVIF with `@jsquash/avif`, since canvas AVIF export is not reliable across browsers. |

**Acceptance checks for every image tool**

- The output file opens in a normal image viewer and has the correct extension and MIME type.
- Transparency is preserved where the target format supports it.
- A 20 MB photo converts without freezing the tab.
- EXIF orientation is respected, so phone photos do not come out rotated.
- Converting 10 files at once works, with a ZIP download.

## Video tool specs

Build video tools after the image tools are live. All of them use ffmpeg.wasm (single-thread core), loaded only when the visitor starts a conversion. Load the core from jsDelivr with `toBlobURL`, write the input with `ffmpeg.writeFile`, run `ffmpeg.exec`, read the result with `ffmpeg.readFile`, and delete both files afterwards to free memory.

| Slug | Output | Starting ffmpeg arguments (tune and test) |
| --- | --- | --- |
| `mov-to-mp4` | MP4 | Try `-c copy` first, which is near-instant when the MOV already holds H.264 and AAC. If that fails, re-encode with `-c:v libx264 -preset veryfast -crf 23 -c:a aac`. |
| `mp4-to-webm` | WebM | `-c:v libvpx -crf 10 -b:v 1M -c:a libopus`. VP8 is far faster than VP9 in WebAssembly; offer VP9 as a slow, smaller option. |
| `video-to-gif` | GIF | Two-pass palette filter: `-vf "fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse"`. Let the user set fps, width and start and end time. |
| `video-compressor` | MP4 | `-c:v libx264 -preset veryfast -crf 28 -c:a aac -b:a 128k`, with an optional `-vf scale=-2:720` resize. |
| `mp4-to-mp3` | MP3 | `-vn -c:a libmp3lame -q:a 2`. Also offer WAV and M4A output. |

**Rules for video tools**

- Show a progress bar driven by the ffmpeg `progress` event, plus a Cancel button that terminates the worker.
- Single-thread WebAssembly is slow, often several times slower than real time for re-encoding. Say so in the UI and recommend the fast `-c copy` path when it applies.
- Cap input at 200 MB at first. Show a clear message above the cap rather than letting the tab crash.
- Warn on mobile browsers, where memory limits are tighter.
- Process one file at a time. Do not batch video in the first version.
- Run ffmpeg inside a Web Worker so the interface stays responsive.

## SEO plan

Each tool targets one exact search phrase, such as "heic to jpg". Search traffic is the only growth channel in this plan, so the pages must be fast, clear and genuinely useful rather than thin templates.

- **URLs:** `/convert/heic-to-jpg/`, lowercase, hyphenated, one per conversion. Hub pages at `/image-tools/` and `/video-tools/`.
- **Title tag:** `HEIC to JPG Converter - Free, No Upload | SITE_NAME`. Keep under about 60 characters.
- **Meta description:** one sentence with the promise (free, private, in your browser), about 150 characters, unique per page.
- **Headings:** one H1 matching the search phrase, H2s for the how-to, format explainer and FAQ.
- **On-page text:** 300 to 500 words of real information per tool: what each format is, size and quality trade-offs, where each works. Write it by hand per tool. Do not generate near-identical text across pages, and do not invent statistics.
- **Technical:** canonical URL on every page, Open Graph tags, `sitemap.xml` via `@astrojs/sitemap`, `robots.txt`, and `BreadcrumbList` structured data. `WebApplication` structured data is optional.
- **Internal links:** every tool links to three or four related tools (for example HEIC to JPG links to HEIC to PNG and the image compressor), and every tool is reachable from a hub page.
- **Launch tasks for the owner:** add the site to Google Search Console and Bing Webmaster Tools, submit the sitemap, and check which queries bring impressions each week.

The FAQ text still helps readers and ranking, but do not count on FAQ rich results: Google shows them for few sites now.

## Ads and AdSense readiness

Build the site so it is ready for ads from day one, but do not load any ad code until the owner has been approved and the config is set. Apply to Google AdSense once about 15 tools and the legal pages are live.

- **`AdSlot` component:** takes a slot name, reserves a fixed height so the page does not jump when ads load (protects Core Web Vitals), and renders nothing when `ADSENSE_CLIENT` is empty.
- **Placement:** one slot directly below the tool, one near the end of the page, optionally one in a sidebar on desktop. Never place an ad next to or looking like the Convert or Download button. Accidental clicks violate AdSense policy and can get the account banned.
- **Loading:** load the AdSense script only after the page is interactive and after consent where required. Never block rendering or file processing on ads.
- **Required pages:** About, Contact (an email address is enough), Privacy Policy and Terms. The privacy policy must state plainly that files are processed in the browser and not uploaded, and must disclose ad cookies.
- **Consent:** visitors from the EEA, UK and Switzerland need a Google-certified consent banner before personalised ads. Add a consent management platform when ads go live, and make the banner not cover the tool.
- **`ads.txt`:** the owner adds `public/ads.txt` with the publisher line AdSense provides after approval.
- **Later:** once traffic grows, the owner can move to an ad network with higher payouts (Ezoic first; Mediavine needs far more traffic). Keep `AdSlot` as the only place ad code lives so switching is a one-file change.

## Quality bar

A fast, trustworthy tool page is the product. Do not mark a tool done until it meets all of these.

- **Privacy:** open browser DevTools, convert a file, and confirm no network request carries the file. Add this check to the test plan and keep the privacy claim on the page honest.
- **Performance:** Lighthouse mobile score of 90 or higher on a tool page with ad slots empty. Largest Contentful Paint under 2.5 seconds. Tool code and ffmpeg load only on interaction.
- **Accessibility:** every control reachable by keyboard, visible focus states, labelled inputs, sufficient colour contrast, progress announced through an `aria-live` region.
- **Responsive:** usable at 360 px width. Many visitors arrive from phones.
- **Errors:** wrong file type, corrupted file, file too large and out-of-memory all show a plain message and let the visitor try again.
- **Browsers:** test the latest Chrome, Firefox and Safari, plus Chrome on Android and Safari on iOS. Note any format a browser cannot handle on that tool's page.
- **Automated tests:** Playwright tests per tool using small sample files in `tests/fixtures/`. Verify the output by reading its first bytes (magic numbers for JPEG, PNG, WebP, ICO, GIF, MP4), not just by checking the file exists.
- **Design:** clean and calm. No pop-ups, no fake download buttons, no clutter around the tool. People distrust converter sites full of ads, and a clean page is an advantage.

## Build order and working instructions

Build in this order, and ship after each step so the site is live and indexed early.

1. **Scaffold:** Astro and TypeScript project, `Base` layout, `tools.ts` data file, `ToolShell` and `AdSlot` components, About, Contact, Privacy and Terms pages, deploy to Cloudflare Pages from Git.
2. **First three tools:** `jpg-to-webp`, `webp-to-jpg`, `heic-to-jpg`, each with full page text and tests. Deploy and submit the sitemap to Search Console.
3. **Remaining image tools:** `png-to-webp`, `webp-to-png`, `png-to-ico`, `image-compressor`, `svg-to-png`, `avif-to-jpg`, `jpg-to-avif`.
4. **Hub pages and SEO pass:** `/image-tools/`, internal links between related tools, structured data, Lighthouse fixes.
5. **Video tools, one at a time:** `mov-to-mp4` first, then `video-compressor`, `video-to-gif`, `mp4-to-webm`, `mp4-to-mp3`.
6. **Ads:** wire up consent and ad slots, then the owner applies to AdSense once about 15 tools are live.
7. **Iterate on data:** read Search Console, expand pages that get impressions, add tools for queries that show demand.

**Instructions for Claude Code**

- Read this whole document before writing code, then create a `CLAUDE.md` in the repo root that summarises the hard rules (no uploads, no COOP/COEP, lazy loading, one `AdSlot` for all ads).
- Ask the owner for the site name and domain. Until they answer, use `SITE_NAME` and `SITE_URL` from `src/config/site.ts` and never hard-code either.
- Work one tool at a time. For each tool: implement the converter, add the `tools.ts` entry, write the page text, add a Playwright test with a fixture file, then commit.
- Use small, well-maintained libraries and pin their versions. Check each library's current documentation before using it, since APIs change.
- Test the output of every tool for real. Do not report a tool as working until its test passes in the browser.
- If a requirement here conflicts with what the browser or a library actually supports, stop and tell the owner what you found instead of working around it silently.
- Keep the repository small and readable: no frameworks beyond those listed, no backend, no database.
