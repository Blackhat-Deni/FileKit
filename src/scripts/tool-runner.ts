import type { ToolControlsConfig, ToolSlug } from '../data/types';
import {
  fileMatchesAccept,
  formatBytes,
  formatDelta,
  type ConversionOutput,
  type ConvertOptions,
} from '../tools/common/format-bytes';

interface ShellConfig {
  slug: ToolSlug;
  category: 'image' | 'video';
  multiple: boolean;
  maxFileSizeMb: number;
  accept: string;
  controls: ToolControlsConfig;
}

interface StoredResult extends ConversionOutput {
  url: string;
}

function initToolShell(root: HTMLElement): void {
  const rawConfig = root.getAttribute('data-tool-config');
  if (!rawConfig) return;
  const config: ShellConfig = JSON.parse(rawConfig);

  const dropzone = root.querySelector<HTMLElement>('[data-dropzone]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-file-input]');
  const selectedSummary = root.querySelector<HTMLElement>('[data-selected-summary]');
  const convertBtn = root.querySelector<HTMLButtonElement>('[data-convert-btn]');
  const cancelBtn = root.querySelector<HTMLButtonElement>('[data-cancel-btn]');
  const clearBtn = root.querySelector<HTMLButtonElement>('[data-clear-btn]');
  const zipBtn = root.querySelector<HTMLButtonElement>('[data-zip-btn]');
  const progressWrap = root.querySelector<HTMLElement>('[data-progress-wrap]');
  const progressTrack = root.querySelector<HTMLElement>('[data-progress-track]');
  const progressBar = root.querySelector<HTMLElement>('[data-progress-bar]');
  const statusText = root.querySelector<HTMLElement>('[data-status-text]');
  const errorBox = root.querySelector<HTMLElement>('[data-error-box]');
  const resultsList = root.querySelector<HTMLUListElement>('[data-results-list]');
  const mobileVideoNote = root.querySelector<HTMLElement>('[data-mobile-video-note]');

  if (
    !dropzone ||
    !fileInput ||
    !selectedSummary ||
    !convertBtn ||
    !cancelBtn ||
    !clearBtn ||
    !zipBtn ||
    !progressWrap ||
    !progressTrack ||
    !progressBar ||
    !statusText ||
    !errorBox ||
    !resultsList
  ) {
    return;
  }

  if (mobileVideoNote && config.category === 'video') {
    const isMobile =
      window.matchMedia('(pointer: coarse)').matches ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isMobile) {
      mobileVideoNote.hidden = false;
    }
  }

  const qualityInput = root.querySelector<HTMLInputElement>('[data-opt="quality"]');
  const qualityValue = root.querySelector<HTMLElement>('[data-quality-value]');
  if (qualityInput && qualityValue) {
    qualityInput.addEventListener('input', () => {
      qualityValue.textContent = `${Math.round(Number(qualityInput.value) * 100)}%`;
    });
  }

  let selectedFiles: File[] = [];
  let results: StoredResult[] = [];
  let activeAbort: AbortController | null = null;

  const revokeResults = () => {
    for (const item of results) {
      URL.revokeObjectURL(item.url);
    }
    results = [];
    resultsList.innerHTML = '';
    zipBtn.hidden = true;
  };

  const showError = (message: string) => {
    errorBox.textContent = message;
    errorBox.hidden = false;
  };

  const clearError = () => {
    errorBox.textContent = '';
    errorBox.hidden = true;
  };

  const setProgress = (percent: number, message: string) => {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    progressWrap.hidden = false;
    progressBar.style.width = `${clamped}%`;
    progressTrack.setAttribute('aria-valuenow', String(clamped));
    statusText.textContent = message;
  };

  const updateSelectionUi = () => {
    if (selectedFiles.length === 0) {
      selectedSummary.hidden = true;
      selectedSummary.textContent = '';
      convertBtn.disabled = true;
      clearBtn.hidden = results.length === 0;
      return;
    }

    const totalBytes = selectedFiles.reduce((sum, f) => sum + f.size, 0);
    selectedSummary.hidden = false;
    selectedSummary.textContent = `Selected ${selectedFiles.length} ${
      selectedFiles.length === 1 ? 'file' : 'files'
    } (${formatBytes(totalBytes)})`;
    convertBtn.disabled = false;
    clearBtn.hidden = false;
  };

  const acceptIncomingFiles = (incoming: FileList | File[]) => {
    clearError();
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const maxBytes = config.maxFileSizeMb * 1024 * 1024;
    const valid: File[] = [];

    for (const file of list) {
      if (!fileMatchesAccept(file, config.accept)) {
        showError(`"${file.name}" is not an accepted file type (${file.type || 'unknown'}).`);
        return;
      }
      if (file.size === 0) {
        showError(`"${file.name}" is empty (0 bytes).`);
        return;
      }
      if (file.size > maxBytes) {
        showError(
          `"${file.name}" (${formatBytes(file.size)}) exceeds the ${config.maxFileSizeMb} MB limit for browser processing.`,
        );
        return;
      }
      valid.push(file);
    }

    selectedFiles = config.multiple ? valid : [valid[0]];
    revokeResults();
    progressWrap.hidden = true;
    statusText.textContent = '';
    updateSelectionUi();
  };

  const readOptions = (): ConvertOptions => {
    const outputFormatEl = root.querySelector<HTMLSelectElement>('[data-opt="outputFormat"]');
    const maxDimEl = root.querySelector<HTMLInputElement>('[data-opt="maxDimension"]');
    const scaleEl = root.querySelector<HTMLSelectElement>('[data-opt="scale"]');
    const webmCodecEl = root.querySelector<HTMLSelectElement>('[data-opt="webmCodec"]');
    const gifFpsEl = root.querySelector<HTMLInputElement>('[data-opt="gifFps"]');
    const gifWidthEl = root.querySelector<HTMLInputElement>('[data-opt="gifWidth"]');
    const gifStartEl = root.querySelector<HTMLInputElement>('[data-opt="gifStart"]');
    const gifEndEl = root.querySelector<HTMLInputElement>('[data-opt="gifEnd"]');
    const resize720El = root.querySelector<HTMLInputElement>('[data-opt="resize720"]');
    const icoCheckboxes = root.querySelectorAll<HTMLInputElement>('[data-opt-ico-size]:checked');

    const maxDimVal = maxDimEl?.value ? Number(maxDimEl.value) : undefined;
    const gifStartVal = gifStartEl?.value !== '' && gifStartEl?.value !== undefined ? Number(gifStartEl.value) : undefined;
    const gifEndVal = gifEndEl?.value !== '' && gifEndEl?.value !== undefined ? Number(gifEndEl.value) : undefined;

    return {
      quality: qualityInput ? Number(qualityInput.value) : 0.85,
      maxDimension: maxDimVal && Number.isFinite(maxDimVal) && maxDimVal > 0 ? maxDimVal : undefined,
      outputFormat: outputFormatEl?.value,
      scale: scaleEl ? Number(scaleEl.value) : undefined,
      icoSizes: icoCheckboxes.length > 0 ? Array.from(icoCheckboxes).map((c) => Number(c.value)) : undefined,
      webmCodec: (webmCodecEl?.value as 'vp8' | 'vp9' | undefined) || 'vp8',
      gifFps: gifFpsEl?.value ? Number(gifFpsEl.value) : 12,
      gifWidth: gifWidthEl?.value ? Number(gifWidthEl.value) : 480,
      gifStart: gifStartVal,
      gifEnd: gifEndVal,
      resize720: Boolean(resize720El?.checked),
    };
  };

  const renderResults = (items: ConversionOutput[]) => {
    revokeResults();
    results = items.map((item) => ({
      ...item,
      url: URL.createObjectURL(item.blob),
    }));

    for (const item of results) {
      const li = document.createElement('li');
      li.className = 'result-item';

      const meta = document.createElement('div');
      meta.className = 'result-meta';

      const nameEl = document.createElement('span');
      nameEl.className = 'result-name';
      nameEl.textContent = item.filename;

      const statsEl = document.createElement('span');
      statsEl.className = 'result-stats';
      const delta = formatDelta(item.originalSize, item.newSize);
      statsEl.innerHTML = `${formatBytes(item.originalSize)} → ${formatBytes(item.newSize)}${
        delta ? ` · <span class="result-saved">${delta}</span>` : ''
      }`;

      meta.append(nameEl, statsEl);

      const dlLink = document.createElement('a');
      dlLink.className = 'btn btn-primary';
      dlLink.href = item.url;
      dlLink.download = item.filename;
      dlLink.textContent = 'Download';

      li.append(meta, dlLink);
      resultsList.append(li);
    }

    zipBtn.hidden = results.length <= 1;
    clearBtn.hidden = false;
  };

  fileInput.addEventListener('change', () => {
    if (fileInput.files) {
      acceptIncomingFiles(fileInput.files);
    }
  });

  dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropzone.classList.add('is-dragover');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('is-dragover');
  });

  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropzone.classList.remove('is-dragover');
    if (event.dataTransfer?.files) {
      acceptIncomingFiles(event.dataTransfer.files);
    }
  });

  if (config.category === 'image') {
    document.addEventListener('paste', (event) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file) pastedFiles.push(file);
        }
      }
      if (pastedFiles.length > 0) {
        acceptIncomingFiles(pastedFiles);
      }
    });
  }

  convertBtn.addEventListener('click', async () => {
    if (selectedFiles.length === 0 || activeAbort) return;
    clearError();
    revokeResults();

    activeAbort = new AbortController();
    convertBtn.disabled = true;
    cancelBtn.hidden = false;
    clearBtn.disabled = true;

    const options = readOptions();
    const ctx = {
      signal: activeAbort.signal,
      onProgress: setProgress,
    };

    try {
      let outputs: ConversionOutput[];
      if (config.slug === 'heic-to-jpg') {
        const { convertHeicImages } = await import('../tools/image/heic');
        outputs = await convertHeicImages(selectedFiles, options, ctx);
      } else if (config.slug === 'png-to-ico') {
        const { convertToIco } = await import('../tools/image/ico');
        outputs = await convertToIco(selectedFiles, options, ctx);
      } else if (config.slug === 'svg-to-png') {
        const { convertSvgToPng } = await import('../tools/image/svg-to-png');
        outputs = await convertSvgToPng(selectedFiles, options, ctx);
      } else if (config.category === 'image') {
        const { convertCanvasImages } = await import('../tools/image/canvas-convert');
        outputs = await convertCanvasImages(config.slug, selectedFiles, options, ctx);
      } else {
        const { convertVideoFile } = await import('../tools/video/ffmpeg-run');
        outputs = await convertVideoFile(config.slug, selectedFiles[0], options, ctx);
      }

      renderResults(outputs);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        statusText.textContent = 'Conversion cancelled.';
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'Conversion failed. The file may be corrupted or unsupported by this browser.';
        showError(msg);
        statusText.textContent = 'Conversion failed.';
      }
    } finally {
      activeAbort = null;
      cancelBtn.hidden = true;
      clearBtn.disabled = false;
      convertBtn.disabled = selectedFiles.length === 0;
    }
  });

  cancelBtn.addEventListener('click', () => {
    if (activeAbort) {
      activeAbort.abort();
    }
  });

  clearBtn.addEventListener('click', () => {
    if (activeAbort) {
      activeAbort.abort();
    }
    selectedFiles = [];
    fileInput.value = '';
    revokeResults();
    clearError();
    progressWrap.hidden = true;
    statusText.textContent = '';
    updateSelectionUi();
  });

  zipBtn.addEventListener('click', async () => {
    if (results.length <= 1) return;
    zipBtn.disabled = true;
    const prevLabel = zipBtn.textContent;
    zipBtn.textContent = 'Creating ZIP...';
    try {
      const { createZipBlob } = await import('../tools/common/zip');
      const zipBlob = await createZipBlob(results);
      const zipUrl = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = zipUrl;
      a.download = `${config.slug}-converted.zip`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(zipUrl), 10000);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create ZIP archive.');
    } finally {
      zipBtn.disabled = false;
      zipBtn.textContent = prevLabel || 'Download all as ZIP';
    }
  });

  window.addEventListener('pagehide', revokeResults);
}

document.querySelectorAll<HTMLElement>('[data-tool-shell]').forEach(initToolShell);
