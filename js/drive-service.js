/**
 * Google Drive Media Service
 * Parses Google Drive file & folder URLs, fetches folder listings via /api/drive,
 * builds zero-storage CDN image URLs & video preview embeds, and merges live Drive items
 * with the structured Census 2027 manifest.
 */

export function extractDriveFileId(input = '') {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim();

  // https://drive.google.com/file/d/FILE_ID/view?...
  let match = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (match) return match[1];

  // https://drive.google.com/open?id=FILE_ID or ?id=FILE_ID
  match = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (match) return match[1];

  // https://lh3.googleusercontent.com/d/FILE_ID
  match = trimmed.match(/googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/);
  if (match) return match[1];

  // Bare ID
  if (/^[a-zA-Z0-9_-]{15,80}$/.test(trimmed) && !trimmed.includes('http')) {
    return trimmed;
  }
  return '';
}

export function extractDriveFolderId(input = '') {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim();
  const match = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (match) return match[1];
  if (/^[a-zA-Z0-9_-]{15,80}$/.test(trimmed) && !trimmed.includes('http')) {
    return trimmed;
  }
  return '';
}

export function buildDriveUrls(fileId, type = 'image') {
  if (!fileId) return null;
  const isRawImage = type === 'image';
  return {
    id: fileId,
    thumbUrl: `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`,
    imageUrl: isRawImage
      ? `https://lh3.googleusercontent.com/d/${fileId}=w1600`
      : `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`,
    fallbackImageUrl: `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`,
    videoEmbedUrl: `https://drive.google.com/file/d/${fileId}/preview`,
    driveViewUrl: `https://drive.google.com/file/d/${fileId}/view`,
  };
}

/**
 * Generates an inline SVG cinematic placeholder artwork when a Google Drive ID
 * has not yet been attached, ensuring zero broken images and cohesive civic elegance.
 */
export function createCinematicPlaceholder({ title = 'Census 2027', subtitle = 'Nagar Nigam Madhubani', tag = 'Google Drive Ready', type = 'image', accent = '#d97706' }) {
  const safe = (str) => String(str || '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = type === 'video'
    ? `<circle cx="400" cy="215" r="34" fill="rgba(245,158,11,0.18)" stroke="#f59e0b" stroke-width="2"/><polygon points="392,200 418,215 392,230" fill="#fbbf24"/>`
    : `<rect x="366" y="185" width="68" height="50" rx="8" fill="rgba(245,158,11,0.12)" stroke="#f59e0b" stroke-width="1.8"/><circle cx="386" cy="203" r="6" fill="#fbbf24"/><path d="M372 229 L392 211 L407 223 L418 214 L428 229 Z" fill="rgba(251,191,36,0.65)"/>`;

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0b1120"/>
          <stop offset="55%" stop-color="#131c31"/>
          <stop offset="100%" stop-color="#1e1b2e"/>
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stop-color="${accent}" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
        </radialGradient>
        <pattern id="mithila" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M0 20 L20 0 L40 20 L20 40 Z" fill="none" stroke="rgba(245,158,11,0.08)" stroke-width="1"/>
          <circle cx="20" cy="20" r="2.2" fill="rgba(245,158,11,0.10)"/>
        </pattern>
      </defs>
      <rect width="800" height="450" fill="url(#bg)"/>
      <rect width="800" height="450" fill="url(#mithila)"/>
      <rect width="800" height="450" fill="url(#glow)"/>
      <rect x="20" y="20" width="760" height="410" rx="14" fill="none" stroke="rgba(245,158,11,0.28)" stroke-width="1.2"/>
      ${icon}
      <rect x="315" y="268" width="170" height="24" rx="12" fill="rgba(245,158,11,0.14)" stroke="rgba(245,158,11,0.4)" stroke-width="1"/>
      <text x="400" y="284" text-anchor="middle" fill="#fcd34d" font-family="system-ui, sans-serif" font-size="11" font-weight="600" letter-spacing="1.2">${safe(tag.toUpperCase())}</text>
      <text x="400" y="325" text-anchor="middle" fill="#f8fafc" font-family="Georgia, serif" font-size="22" font-weight="700">${safe(title.slice(0, 46))}</text>
      <text x="400" y="354" text-anchor="middle" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="13">${safe(subtitle.slice(0, 64))}</text>
    </svg>
  `.trim();

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

/**
 * Fetches media items from the Vercel/local /api/drive endpoint.
 */
export async function fetchDriveFolderMedia({ folderId = '', category = 'all', recursive = true } = {}) {
  const cleanFolder = extractDriveFolderId(folderId);
  const params = new URLSearchParams({
    category,
    recursive: recursive ? 'true' : 'false',
  });
  if (cleanFolder) params.set('folderId', cleanFolder);

  try {
    const resp = await fetch(`/api/drive?${params.toString()}`);
    if (!resp.ok) {
      return { configured: false, items: [], folders: [], error: `HTTP ${resp.status}` };
    }
    return await resp.json();
  } catch (err) {
    return { configured: false, items: [], folders: [], error: err.message };
  }
}

/**
 * Resolves a manifest media entry (which may have driveUrl / driveId) into a full media item.
 */
export function resolveManifestMedia(entry, fallbackCategory = 'moments') {
  const fileId = extractDriveFileId(entry.driveUrl || entry.driveId || entry.id || '');
  const localUrl = entry.photoUrl || entry.imageUrl || '';
  const type = entry.type === 'video' ? 'video' : entry.type === 'document' ? 'document' : 'image';
  const urls = buildDriveUrls(fileId, type);

  return {
    id: fileId || entry.id || `local-${Math.random().toString(36).slice(2, 9)}`,
    driveFileId: fileId,
    isDriveConnected: Boolean(fileId || localUrl),
    type,
    category: entry.category || fallbackCategory,
    batch: entry.batch || '',
    titleEn: entry.titleEn || entry.title || 'Census 2027 Moment',
    titleHi: entry.titleHi || entry.titleEn || entry.title || 'जनगणना 2027 झलक',
    captionEn: entry.captionEn || entry.description || '',
    captionHi: entry.captionHi || entry.captionEn || entry.description || '',
    date: entry.date || '',
    thumbUrl: urls ? urls.thumbUrl : (localUrl || createCinematicPlaceholder({
      title: entry.titleEn || 'Census 2027',
      subtitle: entry.date || 'Nagar Nigam Madhubani',
      tag: type === 'video' ? 'Drive Video Slot' : type === 'document' ? 'Drive PPTX Slot' : 'Drive Photo Slot',
      type,
    })),
    imageUrl: urls ? urls.imageUrl : (localUrl || createCinematicPlaceholder({
      title: entry.titleEn || 'Census 2027',
      subtitle: 'Connect Google Drive to load HD photo',
      tag: 'Google Drive Ready',
      type,
    })),
    fallbackImageUrl: urls ? urls.fallbackImageUrl : localUrl,
    videoEmbedUrl: urls ? urls.videoEmbedUrl : '',
    driveViewUrl: urls ? urls.driveViewUrl : '',
  };
}
