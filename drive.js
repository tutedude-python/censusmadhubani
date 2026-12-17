/**
 * Vercel Serverless Function: /api/drive
 * Fetches photos & videos from public/shared Google Drive folders without storing any media on Vercel.
 *
 * Modes:
 *   1. Official Google Drive API v3 (when GOOGLE_DRIVE_API_KEY is configured — full metadata + pagination)
 *   2. Zero-Key Public Folder Fallback (via Google Drive embeddedfolderview for "Anyone with the link" folders)
 */

const CATEGORY_ENV_MAP = {
  all: 'GDRIVE_FOLDER_ALL',
  phases: 'GDRIVE_FOLDER_PHASES',
  training: 'GDRIVE_FOLDER_TRAINING',
  logistics: 'GDRIVE_FOLDER_LOGISTICS',
  janUpyogi: 'GDRIVE_FOLDER_JAN_UPYOGI',
  officers: 'GDRIVE_FOLDER_OFFICERS',
  moments: 'GDRIVE_FOLDER_MOMENTS',
};

const DEFAULT_ROOT_FOLDER = '1bx1qzooXEidGxCSTRT50IOgmKgloWfig';

function extractFolderId(input) {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim();
  const match = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (match) return match[1];
  const idMatch = trimmed.match(/^[a-zA-Z0-9_-]{10,80}$/);
  return idMatch ? trimmed : '';
}

function cleanTitle(filename = '') {
  return filename
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferTypeFromName(name = '', mimeType = '') {
  if (mimeType && mimeType.startsWith('video/')) return 'video';
  if (mimeType && mimeType.startsWith('image/')) return 'image';
  if (/\.(mp4|mov|m4v|webm|avi|mkv|3gp)$/i.test(name)) return 'video';
  if (/\.(pptx?|pdf|docx?)$/i.test(name)) return 'document';
  return 'image';
}

function normalizeDriveFile(file, inferredCategory = 'moments') {
  const type = inferTypeFromName(file.name, file.mimeType);
  const id = file.id;

  return {
    id,
    name: file.name,
    title: cleanTitle(file.name),
    description: file.description || '',
    mimeType: file.mimeType || (type === 'video' ? 'video/mp4' : type === 'document' ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' : 'image/jpeg'),
    type,
    category: inferredCategory,
    createdTime: file.createdTime || null,
    sizeBytes: file.size ? Number(file.size) : null,
    width: file.imageMediaMetadata?.width || file.videoMediaMetadata?.width || null,
    height: file.imageMediaMetadata?.height || file.videoMediaMetadata?.height || null,
    durationMillis: file.videoMediaMetadata?.durationMillis
      ? Number(file.videoMediaMetadata.durationMillis)
      : null,
    thumbUrl: `https://drive.google.com/thumbnail?id=${id}&sz=w800`,
    imageUrl: type === 'image'
      ? `https://lh3.googleusercontent.com/d/${id}=w1600`
      : `https://drive.google.com/thumbnail?id=${id}&sz=w1600`,
    fallbackImageUrl: `https://drive.google.com/thumbnail?id=${id}&sz=w1600`,
    videoEmbedUrl: `https://drive.google.com/file/d/${id}/preview`,
    driveViewUrl: file.webViewLink || `https://drive.google.com/file/d/${id}/view`,
  };
}

function inferCategoryFromFolderName(name = '', fallback = 'moments') {
  const lower = name.toLowerCase();
  if (lower.includes('train') || lower.includes('prashikshan') || lower.includes('workshop') || lower.includes('batch') || lower.includes('day-')) return 'training';
  if (lower.includes('kit') || lower.includes('logistic') || lower.includes('distribut') || lower.includes('lena')) return 'logistics';
  if (lower.includes('jan') || lower.includes('upyogi') || lower.includes('welfare') || lower.includes('work') || lower.includes('karya')) return 'janUpyogi';
  if (lower.includes('officer') || lower.includes('dm') || lower.includes('adhikari') || lower.includes('team')) return 'officers';
  if (lower.includes('phase') || lower.includes('charan') || lower.includes('survey') || lower.includes('field')) return 'phases';
  return fallback;
}

async function listFolderFilesViaApi(folderId, apiKey) {
  const q = `'${folderId}' in parents and trashed = false and (mimeType contains 'image/' or mimeType contains 'video/' or mimeType contains 'presentation' or mimeType = 'application/pdf' or mimeType = 'application/vnd.google-apps.folder')`;
  const fields = 'nextPageToken,files(id,name,mimeType,description,createdTime,size,webViewLink,imageMediaMetadata(width,height),videoMediaMetadata(width,height,durationMillis))';

  const allFiles = [];
  let pageToken = '';

  do {
    const params = new URLSearchParams({
      q,
      fields,
      orderBy: 'createdTime desc',
      pageSize: '100',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      key: apiKey,
    });
    if (pageToken) params.set('pageToken', pageToken);

    const resp = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`);
    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`Google Drive API error (${resp.status}): ${errBody}`);
    }
    const data = await resp.json();
    if (Array.isArray(data.files)) {
      allFiles.push(...data.files);
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken && allFiles.length < 300);

  return allFiles;
}

async function listPublicFolderNoKey(folderId, category = 'moments', recursive = true) {
  const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
  const resp = await fetch(url, {
    redirect: 'manual',
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });

  if (resp.status === 401 || resp.status === 403 || (resp.status >= 300 && resp.status < 400)) {
    return {
      accessible: false,
      reason: 'Google Drive folder is currently restricted/private. Set General Access to "Anyone with the link → Viewer".',
      items: [],
      folders: [],
    };
  }

  if (!resp.ok) {
    throw new Error(`Drive public listing failed (${resp.status})`);
  }

  const html = await resp.text();
  const entryRegex = /<div class="flip-entry" id="entry-([a-zA-Z0-9_-]+)"[\s\S]*?<a href="https:\/\/drive\.google\.com\/(drive\/folders|file\/d)\/[^"]*"[\s\S]*?<div class="flip-entry-title">([^<]+)<\/div>/g;

  const folders = [];
  const items = [];
  let match;
  while ((match = entryRegex.exec(html)) !== null) {
    const [, id, kind, rawTitle] = match;
    const title = rawTitle.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
    if (kind === 'drive/folders') {
      folders.push({ id, name: title, category: inferCategoryFromFolderName(title, category) });
    } else {
      items.push(normalizeDriveFile({ id, name: title }, category === 'all' ? 'moments' : category));
    }
  }

  if (recursive && folders.length > 0) {
    const nested = await Promise.all(
      folders.slice(0, 16).map(async (sf) => {
        try {
          const sub = await listPublicFolderNoKey(sf.id, sf.category, true);
          return sub.items.map((it) => ({ ...it, folderName: sf.name }));
        } catch {
          return [];
        }
      })
    );
    items.push(...nested.flat());
  }

  return { accessible: true, items, folders };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const apiKey = process.env.GOOGLE_DRIVE_API_KEY;
  const category = typeof req.query?.category === 'string' ? req.query.category : 'all';
  const rawFolder = typeof req.query?.folderId === 'string' ? req.query.folderId : '';
  const envKey = CATEGORY_ENV_MAP[category] || 'GDRIVE_FOLDER_ALL';
  const folderId =
    extractFolderId(rawFolder) ||
    extractFolderId(process.env[envKey] || process.env.GDRIVE_FOLDER_ALL || DEFAULT_ROOT_FOLDER);
  const recursive = req.query?.recursive !== 'false';

  if (!folderId) {
    return res.status(200).json({
      configured: false,
      message: 'No Google Drive folderId provided or configured.',
      items: [],
      folders: [],
    });
  }

  try {
    if (apiKey) {
      const rootItems = await listFolderFilesViaApi(folderId, apiKey);
      const subfolders = rootItems.filter((f) => f.mimeType === 'application/vnd.google-apps.folder');
      const directMedia = rootItems
        .filter((f) => f.mimeType !== 'application/vnd.google-apps.folder')
        .map((f) => normalizeDriveFile(f, category === 'all' ? 'moments' : category));

      let nestedMedia = [];
      if (recursive && subfolders.length > 0) {
        const subResults = await Promise.all(
          subfolders.slice(0, 12).map(async (sf) => {
            const sfFiles = await listFolderFilesViaApi(sf.id, apiKey);
            const subCat = inferCategoryFromFolderName(sf.name, category === 'all' ? 'moments' : category);
            return sfFiles
              .filter((f) => f.mimeType !== 'application/vnd.google-apps.folder')
              .map((f) => ({
                ...normalizeDriveFile(f, subCat),
                folderName: sf.name,
              }));
          })
        );
        nestedMedia = subResults.flat();
      }

      const items = [...directMedia, ...nestedMedia];
      return res.status(200).json({
        configured: true,
        mode: 'api-v3',
        folderId,
        count: items.length,
        folders: subfolders.map((sf) => ({
          id: sf.id,
          name: sf.name,
          category: inferCategoryFromFolderName(sf.name),
        })),
        items,
      });
    }

    // Zero-key public folder fallback
    const pub = await listPublicFolderNoKey(folderId, category, recursive);
    if (!pub.accessible) {
      return res.status(200).json({
        configured: false,
        folderId,
        message: pub.reason,
        items: [],
        folders: [],
      });
    }

    return res.status(200).json({
      configured: true,
      mode: 'public-folder',
      folderId,
      count: pub.items.length,
      folders: pub.folders,
      items: pub.items,
    });
  } catch (err) {
    return res.status(502).json({
      configured: true,
      error: err.message || 'Failed to fetch from Google Drive',
      items: [],
    });
  }
}
