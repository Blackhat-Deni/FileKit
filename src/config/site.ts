export const SITE_NAME = import.meta.env?.PUBLIC_SITE_NAME || 'FileKit';
export const SITE_URL = (import.meta.env?.PUBLIC_SITE_URL || 'https://example.com').replace(/\/+$/, '');
export const ADSENSE_CLIENT = import.meta.env?.PUBLIC_ADSENSE_CLIENT || '';
export const CONTACT_EMAIL = import.meta.env?.PUBLIC_CONTACT_EMAIL || 'contact@example.com';
export const FFMPEG_CORE_VERSION = '0.12.10';
export const FFMPEG_CORE_BASE_URL = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${FFMPEG_CORE_VERSION}/dist/esm`;
