import { TRANSLATIONS } from './i18n.js';
import {
  buildDriveUrls,
  createCinematicPlaceholder,
  extractDriveFileId,
  extractDriveFolderId,
  fetchDriveFolderMedia,
  resolveManifestMedia,
} from './drive-service.js';

const STORAGE_KEY = 'census_2027_madhubani_overrides_v1';

const state = {
  lang: 'en',
  data: null,
  isFlatRoot: false,
  activePhaseId: 'phase-2',
  activeCurriculumDay: 'Day 1',
  activeFilter: 'all',
  driveLiveItems: [],
  driveConnected: false,
  lightboxItems: [],
  lightboxIndex: 0,
};

function resolveAssetPath(path = '') {
  if (!path || typeof path !== 'string') return '';
  if (state.isFlatRoot && path.startsWith('assets/')) {
    return path.slice('assets/'.length);
  }
  return path;
}

async function fetchManifestData() {
  try {
    const resp = await fetch('data/census-data.json', { cache: 'no-store' });
    if (resp.ok) {
      state.isFlatRoot = false;
      return await resp.json();
    }
  } catch {
    // fallback to flat root
  }
  const flatResp = await fetch('census-data.json', { cache: 'no-store' });
  state.isFlatRoot = true;
  return await flatResp.json();
}

function t(key) {
  return TRANSLATIONS[state.lang]?.[key] || TRANSLATIONS.en[key] || key;
}

function escapeHtml(str = '') {
  return String(str).replace(/[<>&"']/g, (c) => (
    { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function pick(enVal, hiVal) {
  return state.lang === 'hi' ? (hiVal || enVal || '') : (enVal || hiVal || '');
}

function loadOverrides() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveOverrides() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
  } catch {
    // ignore storage quota errors
  }
}

function applyI18nStatic() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });
  document.querySelectorAll('.lang-pill').forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.lang === state.lang);
  });
}

function getAllGalleryMedia() {
  const manifestMoments = (state.data.cinematicMoments || []).map((m) => resolveManifestMedia(m));
  const phaseMedia = (state.data.phases || []).flatMap((p) =>
    (p.driveMedia || []).map((m) => resolveManifestMedia(m, p.id === 'phase-2' ? 'training' : p.id === 'phase-3' ? 'logistics' : 'phases'))
  );
  const workMedia = (state.data.janUpyogiWorks || []).flatMap((w) =>
    (w.driveMedia || []).map((m) => resolveManifestMedia(m, 'janUpyogi'))
  );
  const deckMedia = (state.data.trainingCurriculum || []).flatMap((dayGroup) =>
    (dayGroup.decks || []).map((d) =>
      resolveManifestMedia({
        ...d,
        type: 'document',
        category: 'training',
        date: dayGroup.day,
        captionEn: pick(dayGroup.titleEn, dayGroup.titleHi),
        captionHi: dayGroup.titleHi,
      }, 'training')
    )
  );

  // Merge live Drive API items, prioritizing real Drive-connected items
  const liveNormalized = state.driveLiveItems.map((item) => ({
    id: item.id,
    driveFileId: item.id,
    isDriveConnected: true,
    type: item.type,
    category: item.category || 'moments',
    titleEn: item.title || item.name,
    titleHi: item.title || item.name,
    captionEn: item.description || (item.folderName ? `Google Drive • ${item.folderName}` : 'Streamed directly from Google Drive'),
    captionHi: item.description || (item.folderName ? `गूगल ड्राइव • ${item.folderName}` : 'गूगल ड्राइव से सीधे स्ट्रीम किया गया'),
    date: item.createdTime ? new Date(item.createdTime).toLocaleDateString() : 'Drive Media',
    thumbUrl: item.thumbUrl,
    imageUrl: item.imageUrl,
    fallbackImageUrl: item.fallbackImageUrl,
    videoEmbedUrl: item.videoEmbedUrl,
    driveViewUrl: item.driveViewUrl,
  }));

  const combined = [...phaseMedia, ...workMedia, ...manifestMoments, ...deckMedia, ...liveNormalized];
  const seen = new Set();
  return combined.filter((item) => {
    const dedupeKey = item.driveFileId || item.id;
    if (seen.has(dedupeKey)) return false;
    seen.add(dedupeKey);
    return true;
  });
}

function renderDriveStatus() {
  const dot = document.getElementById('driveStatusDot');
  const badge = document.getElementById('driveStatusBadge');
  const hasAnyConnected = state.driveConnected || getAllGalleryMedia().some((m) => m.isDriveConnected);
  dot.classList.toggle('connected', hasAnyConnected);
  badge.classList.toggle('live', hasAnyConnected);
  badge.textContent = hasAnyConnected ? t('driveStatusConnected') : t('driveStatusManifest');
}

function renderHero() {
  const preview = document.getElementById('heroCinemaPreview');
  const titleEl = document.getElementById('heroReelTitle');
  const heroVideoId = extractDriveFileId(state.data.meta?.heroVideoDriveUrl || '');
  const heroPosterId = extractDriveFileId(state.data.meta?.heroPosterDriveUrl || '');

  const firstVideo = getAllGalleryMedia().find((m) => m.type === 'video' && m.isDriveConnected);
  const targetVideoId = heroVideoId || firstVideo?.driveFileId || '';

  const posterSrc = heroPosterId
    ? buildDriveUrls(heroPosterId, 'video').imageUrl
    : createCinematicPlaceholder({
        title: pick('Census 2027 • Madhubani', 'जनगणना 2027 • मधुबनी'),
        subtitle: pick('Training, Logistics & District Welfare Documentary', 'प्रशिक्षण, सामग्री वितरण एवं जन-उपयोगी कार्य वृत्तचित्र'),
        tag: targetVideoId ? 'Google Drive HD Video' : 'Attach Drive Video Reel',
        type: 'video',
      });

  titleEl.textContent = pick(
    'Nagar Nigam Madhubani • Operations & Field Reel',
    'नगर निगम मधुबनी • जनगणना यात्रा एवं क्षेत्र रील'
  );

  preview.innerHTML = `
    <img src="${posterSrc}" alt="Census 2027 Madhubani Reel Poster" loading="eager" />
    <div class="cinema-play-overlay">
      <div class="play-ring" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
      </div>
    </div>
  `;

  const openHeroAction = () => {
    if (targetVideoId) {
      const urls = buildDriveUrls(targetVideoId, 'video');
      openMediaModal([
        {
          id: targetVideoId,
          driveFileId: targetVideoId,
          isDriveConnected: true,
          type: 'video',
          category: 'phases',
          titleEn: 'Census 2027 — Nagar Nigam Madhubani Official Film',
          titleHi: 'जनगणना 2027 — नगर निगम मधुबनी आधिकारिक वृत्तचित्र',
          captionEn: 'Streamed directly from Google Drive.',
          captionHi: 'सीधे गूगल ड्राइव से प्रसारित।',
          ...urls,
        },
      ], 0);
    } else {
      const galleryVideos = getAllGalleryMedia().filter((m) => m.type === 'video');
      if (galleryVideos.length) {
        openMediaModal(galleryVideos, 0);
      } else {
        openDriveStudio('officers');
      }
    }
  };

  preview.onclick = openHeroAction;
  document.getElementById('watchHeroReelBtn').onclick = openHeroAction;

  // Stats
  const statsBar = document.getElementById('statsBar');
  statsBar.innerHTML = (state.data.stats || [])
    .map((s) => `
      <div class="stat-card">
        <span class="stat-value">${escapeHtml(s.value)}</span>
        <span class="stat-label">${escapeHtml(pick(s.labelEn, s.labelHi))}</span>
      </div>
    `)
    .join('');
}

function getPhaseMediaItems(phase) {
  const manual = (phase.driveMedia || []).map((m) => resolveManifestMedia(m, 'phases'));
  const catMap = {
    'phase-1': 'phases',
    'phase-2': 'training',
  };
  const liveCat = catMap[phase.id] || 'phases';
  const liveMatches = getAllGalleryMedia()
    .filter((m) => m.isDriveConnected && m.category === liveCat)
    .slice(0, 4);

  const combined = [...manual, ...liveMatches];
  if (combined.length > 0) return combined.slice(0, 4);

  // Clean placeholder slots showing where this phase's Google Drive media appears
  return [
    resolveManifestMedia({
      id: `${phase.id}-slot-1`,
      type: 'image',
      titleEn: `${phase.number}: ${phase.titleEn}`,
      titleHi: `${phase.number}: ${phase.titleHi}`,
      date: pick(phase.dateEn, phase.dateHi),
    }, liveCat),
    resolveManifestMedia({
      id: `${phase.id}-slot-2`,
      type: 'video',
      titleEn: `${phase.number} Field Clip`,
      titleHi: `${phase.number} वीडियो झलक`,
      date: pick('Drive Video Slot', 'ड्राइव वीडियो स्लॉट'),
    }, liveCat),
  ];
}

function renderPhases() {
  const phases = state.data.phases || [];
  if (!phases.some((p) => p.id === state.activePhaseId) && phases[0]) {
    state.activePhaseId = phases[0].id;
  }

  const rail = document.getElementById('phaseSelectorRail');
  rail.innerHTML = phases
    .map((p) => {
      const isActive = p.id === state.activePhaseId;
      return `
        <button class="phase-tab ${isActive ? 'active' : ''}" data-phase-id="${escapeHtml(p.id)}" type="button">
          <div class="phase-tab-num">
            <span>PHASE ${escapeHtml(p.number)}</span>
            <span class="phase-status-pill ${escapeHtml(p.status)}">${escapeHtml(p.status)}</span>
          </div>
          <div class="phase-tab-title">${escapeHtml(pick(p.titleEn, p.titleHi))}</div>
          <div class="phase-tab-date">${escapeHtml(pick(p.dateEn, p.dateHi))}</div>
        </button>
      `;
    })
    .join('');

  rail.querySelectorAll('.phase-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activePhaseId = btn.dataset.phaseId;
      renderPhases();
    });
  });

  const active = phases.find((p) => p.id === state.activePhaseId) || phases[0];
  if (!active) return;

  const highlights = pick(active.highlightsEn, active.highlightsHi) || [];
  const mediaItems = getPhaseMediaItems(active);

  const stage = document.getElementById('phaseStage');
  stage.innerHTML = `
    <div>
      <span class="phase-stage-date">${escapeHtml(pick(active.dateEn, active.dateHi))}</span>
      <h3 class="phase-stage-title">${escapeHtml(pick(active.titleEn, active.titleHi))}</h3>
      <p style="color:#334155; margin:0;">${escapeHtml(pick(active.summaryEn, active.summaryHi))}</p>
      <ul class="phase-highlights">
        ${highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}
      </ul>
    </div>
    <div class="phase-media-grid">
      ${mediaItems
        .map((m, idx) => `
          <div class="media-thumb-card" data-phase-media-idx="${idx}">
            <img src="${m.thumbUrl}" alt="${escapeHtml(pick(m.titleEn, m.titleHi))}" loading="lazy" onerror="this.src='${m.fallbackImageUrl || m.thumbUrl}'" />
            <div class="thumb-overlay">
              <span>${m.type === 'video' ? '▶ ' : ''}${escapeHtml(pick(m.titleEn, m.titleHi))}</span>
            </div>
          </div>
        `)
        .join('')}
    </div>
  `;

  stage.querySelectorAll('.media-thumb-card').forEach((card) => {
    card.addEventListener('click', () => {
      const idx = Number(card.dataset.phaseMediaIdx || 0);
      openMediaModal(mediaItems, idx);
    });
  });
}

function renderJanUpyogi() {
  const works = state.data.janUpyogiWorks || [];
  const liveWelfare = getAllGalleryMedia().filter((m) => m.isDriveConnected && m.category === 'janUpyogi');
  const grid = document.getElementById('welfareGrid');

  grid.innerHTML = works
    .map((w, index) => {
      const attached = (w.driveMedia && w.driveMedia[0])
        ? resolveManifestMedia(w.driveMedia[0], 'janUpyogi')
        : (liveWelfare[index] || resolveManifestMedia({
            id: w.id,
            type: 'image',
            titleEn: w.titleEn,
            titleHi: w.titleHi,
            captionEn: w.descriptionEn,
            captionHi: w.descriptionHi,
            date: pick(w.statusEn, w.statusHi),
          }, 'janUpyogi'));

      return `
        <article class="welfare-card">
          <div class="welfare-media" data-work-idx="${index}">
            <img src="${attached.thumbUrl}" alt="${escapeHtml(pick(w.titleEn, w.titleHi))}" loading="lazy" />
            <span class="welfare-impact-pill">${escapeHtml(w.impactMetric)}</span>
          </div>
          <div class="welfare-body">
            <span class="welfare-cat">${escapeHtml(pick(w.categoryEn, w.categoryHi))}</span>
            <h3>${escapeHtml(pick(w.titleEn, w.titleHi))}</h3>
            <p>${escapeHtml(pick(w.descriptionEn, w.descriptionHi))}</p>
            <div class="welfare-footer">
              <span>● ${escapeHtml(pick(w.statusEn, w.statusHi))}</span>
              <button class="btn-secondary-glass btn-sm" style="color:#0f172a;border-color:rgba(15,23,42,0.18)" data-work-open="${index}" type="button">
                ${escapeHtml(attached.type === 'video' ? t('watchVideoBtn') : t('viewPhotoBtn'))}
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-work-idx], [data-work-open]').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.workIdx ?? el.dataset.workOpen ?? 0);
      const w = works[idx];
      const item = (w.driveMedia && w.driveMedia[0])
        ? resolveManifestMedia(w.driveMedia[0], 'janUpyogi')
        : (liveWelfare[idx] || resolveManifestMedia({
            id: w.id,
            type: 'image',
            titleEn: w.titleEn,
            titleHi: w.titleHi,
            captionEn: w.descriptionEn,
            captionHi: w.descriptionHi,
          }, 'janUpyogi'));
      openMediaModal([item], 0);
    });
  });
}

function getOfficerPortraitUrl(officer) {
  const fileId = extractDriveFileId(officer.photoDriveUrl || '');
  if (fileId) return buildDriveUrls(fileId).imageUrl;
  if (officer.photoUrl) return resolveAssetPath(officer.photoUrl);
  return createCinematicPlaceholder({
    title: pick(officer.nameEn, officer.nameHi),
    subtitle: pick(officer.roleEn, officer.roleHi),
    tag: officer.tier === 'apex' ? 'Apex Command' : 'Census Leadership',
    type: 'image',
  });
}

function renderOfficers() {
  const officers = state.data.officers || [];
  const apex = officers.filter((o) => o.tier === 'apex');
  const team = officers.filter((o) => o.tier !== 'apex');

  const apexGrid = document.getElementById('officersApexGrid');
  apexGrid.innerHTML = apex
    .map((o) => {
      const resp = pick(o.responsibilitiesEn, o.responsibilitiesHi) || [];
      return `
        <article class="officer-apex-card">
          <div class="officer-portrait">
            <img src="${getOfficerPortraitUrl(o)}" alt="${escapeHtml(pick(o.nameEn, o.nameHi))}" loading="lazy" />
          </div>
          <div class="officer-info">
            <span class="officer-role">${escapeHtml(pick(o.roleEn, o.roleHi))}</span>
            <h3>${escapeHtml(pick(o.nameEn, o.nameHi))}</h3>
            <div class="officer-dept">${escapeHtml(pick(o.departmentEn, o.departmentHi))}</div>
            <blockquote class="officer-quote">“${escapeHtml(pick(o.quoteEn, o.quoteHi))}”</blockquote>
            <ul class="officer-resp">
              ${resp.map((r) => `<li>• ${escapeHtml(r)}</li>`).join('')}
            </ul>
            <button class="btn-secondary-glass btn-sm" data-officer-id="${escapeHtml(o.id)}" type="button">
              ${escapeHtml(t('viewMomentsBtn'))}
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  const teamGrid = document.getElementById('officersTeamGrid');
  teamGrid.innerHTML = team
    .map((o) => `
      <article class="officer-team-card">
        <div class="officer-portrait">
          <img src="${getOfficerPortraitUrl(o)}" alt="${escapeHtml(pick(o.nameEn, o.nameHi))}" loading="lazy" />
        </div>
        <div>
          <span class="officer-role">${escapeHtml(pick(o.roleEn, o.roleHi))}</span>
          <h4>${escapeHtml(pick(o.nameEn, o.nameHi))}</h4>
          <div class="officer-dept" style="margin-bottom:8px">${escapeHtml(pick(o.departmentEn, o.departmentHi))}</div>
          <p style="font-size:0.82rem;color:#cbd5e1;margin:0 0 12px;">“${escapeHtml(pick(o.quoteEn, o.quoteHi))}”</p>
          <button class="btn-secondary-glass btn-sm" data-officer-id="${escapeHtml(o.id)}" type="button">
            ${escapeHtml(t('viewMomentsBtn'))}
          </button>
        </div>
      </article>
    `)
    .join('');

  document.querySelectorAll('[data-officer-id]').forEach((btn) => {
    btn.addEventListener('click', () => openOfficerModal(btn.dataset.officerId));
  });
}

function renderGallery() {
  const all = getAllGalleryMedia();
  const filtered = all.filter((item) => {
    if (state.activeFilter === 'all') return true;
    if (state.activeFilter === 'video') return item.type === 'video';
    if (state.activeFilter === 'document') return item.type === 'document';
    return item.category === state.activeFilter;
  });

  document.getElementById('galleryCounter').textContent = `${filtered.length} ${state.lang === 'hi' ? 'मीडिया आइटम' : 'Media Items'}`;

  const grid = document.getElementById('galleryGrid');
  grid.innerHTML = filtered
    .map((item, idx) => `
      <article class="gallery-card" data-gallery-idx="${idx}">
        <div class="gallery-thumb">
          <img src="${item.thumbUrl}" alt="${escapeHtml(pick(item.titleEn, item.titleHi))}" loading="lazy" onerror="this.src='${item.fallbackImageUrl || item.thumbUrl}'" />
          <span class="media-type-badge">${item.type === 'video' ? '▶ VIDEO' : item.type === 'document' ? '📊 PPTX' : 'HD PHOTO'}</span>
          ${item.type === 'video' ? '<div class="video-center-play"><span>▶</span></div>' : ''}
        </div>
        <div class="gallery-card-body">
          <h4>${escapeHtml(pick(item.titleEn, item.titleHi))}</h4>
          <p>${escapeHtml(pick(item.captionEn, item.captionHi) || item.date)}</p>
        </div>
      </article>
    `)
    .join('');

  grid.querySelectorAll('.gallery-card').forEach((card) => {
    card.addEventListener('click', () => {
      openMediaModal(filtered, Number(card.dataset.galleryIdx || 0));
    });
  });
}

function openMediaModal(items, index = 0) {
  if (!items || !items.length) return;
  state.lightboxItems = items;
  state.lightboxIndex = Math.max(0, Math.min(index, items.length - 1));
  renderMediaModalContent();
  document.getElementById('mediaModal').hidden = false;
}

function renderMediaModalContent() {
  const item = state.lightboxItems[state.lightboxIndex];
  if (!item) return;

  const stage = document.getElementById('mediaModalStage');
  if ((item.type === 'video' || item.type === 'document') && item.videoEmbedUrl) {
    stage.innerHTML = `<iframe src="${item.videoEmbedUrl}" allow="autoplay; fullscreen" allowfullscreen title="${escapeHtml(pick(item.titleEn, item.titleHi))}"></iframe>`;
  } else if (item.type === 'video') {
    stage.innerHTML = `
      <div style="text-align:center;padding:32px;max-width:520px;">
        <img src="${item.imageUrl}" alt="" style="max-height:260px;border-radius:12px;margin-bottom:14px;" />
        <p style="color:#cbd5e1;font-size:0.9rem;">Paste a Google Drive video share link inside <strong>Google Drive Sync</strong> to stream this video right here.</p>
      </div>
    `;
  } else {
    stage.innerHTML = `<img src="${item.imageUrl}" alt="${escapeHtml(pick(item.titleEn, item.titleHi))}" onerror="this.src='${item.fallbackImageUrl || item.thumbUrl}'" />`;
  }

  document.getElementById('mediaModalBadge').textContent = `${item.type.toUpperCase()} • ${item.category || 'Census 2027'}`;
  document.getElementById('mediaModalTitle').textContent = pick(item.titleEn, item.titleHi);
  document.getElementById('mediaModalCaption').textContent = pick(item.captionEn, item.captionHi) || item.date || '';

  const driveLink = document.getElementById('mediaModalDriveLink');
  if (item.driveViewUrl) {
    driveLink.href = item.driveViewUrl;
    driveLink.style.display = 'inline-flex';
  } else {
    driveLink.style.display = 'none';
  }
}

function openOfficerModal(officerId) {
  const officer = (state.data.officers || []).find((o) => o.id === officerId);
  if (!officer) return;

  const officerMoments = (officer.momentsDriveUrls || []).map((u, idx) =>
    resolveManifestMedia(
      typeof u === 'string'
        ? { id: `off-${officer.id}-${idx}`, driveUrl: u, titleEn: `${officer.nameEn} • Moment ${idx + 1}`, titleHi: `${officer.nameHi} • झलक ${idx + 1}` }
        : u,
      'officers'
    )
  );
  const liveOfficerMedia = getAllGalleryMedia().filter((m) => m.isDriveConnected && m.category === 'officers');
  const moments = officerMoments.length ? officerMoments : liveOfficerMedia;

  const resp = pick(officer.responsibilitiesEn, officer.responsibilitiesHi) || [];
  const body = document.getElementById('officerModalBody');
  body.innerHTML = `
    <div style="display:grid;grid-template-columns:180px 1fr;gap:22px;align-items:start;">
      <div class="officer-portrait">
        <img src="${getOfficerPortraitUrl(officer)}" alt="${escapeHtml(pick(officer.nameEn, officer.nameHi))}" />
      </div>
      <div>
        <span class="officer-role">${escapeHtml(pick(officer.roleEn, officer.roleHi))}</span>
        <h3 id="officerModalName" style="margin:6px 0 4px;font-family:'Cinzel','Noto Sans Devanagari',serif;">${escapeHtml(pick(officer.nameEn, officer.nameHi))}</h3>
        <div class="officer-dept">${escapeHtml(pick(officer.departmentEn, officer.departmentHi))}</div>
        <blockquote class="officer-quote">“${escapeHtml(pick(officer.quoteEn, officer.quoteHi))}”</blockquote>
        <ul class="officer-resp">
          ${resp.map((r) => `<li>• ${escapeHtml(r)}</li>`).join('')}
        </ul>
      </div>
    </div>
    <hr style="border:0;border-top:1px solid rgba(255,255,255,0.12);margin:20px 0;" />
    <h4 style="margin:0 0 12px;color:#fcd34d;">${state.lang === 'hi' ? 'फील्ड निरीक्षण एवं विशेष पल' : 'Field Inspections & Moments'}</h4>
    ${
      moments.length
        ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px;">
            ${moments
              .map(
                (m, i) => `
                  <div class="media-thumb-card" data-off-moment="${i}">
                    <img src="${m.thumbUrl}" alt="${escapeHtml(pick(m.titleEn, m.titleHi))}" />
                    <div class="thumb-overlay"><span>${m.type === 'video' ? '▶ ' : ''}${escapeHtml(pick(m.titleEn, m.titleHi))}</span></div>
                  </div>
                `
              )
              .join('')}
          </div>`
        : `<p style="color:#94a3b8;font-size:0.88rem;margin:0;">No Google Drive inspection photos/videos attached to this officer yet. Use <strong>Google Drive Sync → Edit Officers & Hero</strong> to attach Drive moments.</p>`
    }
  `;

  body.querySelectorAll('[data-off-moment]').forEach((card) => {
    card.addEventListener('click', () => {
      document.getElementById('officerModal').hidden = true;
      openMediaModal(moments, Number(card.dataset.offMoment || 0));
    });
  });

  document.getElementById('officerModal').hidden = false;
}

function openDriveStudio(defaultTab = 'folder') {
  const modal = document.getElementById('driveStudioModal');
  modal.hidden = false;
  switchStudioTab(defaultTab);
  populateOfficerEditor();
}

function switchStudioTab(tabName) {
  document.querySelectorAll('.studio-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.tab === tabName);
  });
  const map = {
    folder: 'studioPaneFolder',
    links: 'studioPaneLinks',
    officers: 'studioPaneOfficers',
  };
  Object.entries(map).forEach(([k, id]) => {
    document.getElementById(id).classList.toggle('active', k === tabName);
  });
}

function populateOfficerEditor() {
  const sel = document.getElementById('editOfficerSelect');
  const officers = state.data.officers || [];
  sel.innerHTML = officers
    .map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.nameEn)} (${escapeHtml(o.roleEn)})</option>`)
    .join('');

  document.getElementById('heroVideoUrlInput').value = state.data.meta?.heroVideoDriveUrl || '';
  const syncFields = () => {
    const o = officers.find((item) => item.id === sel.value);
    if (!o) return;
    document.getElementById('editOfficerNameEn').value = o.nameEn || '';
    document.getElementById('editOfficerNameHi').value = o.nameHi || '';
    document.getElementById('editOfficerPhotoUrl').value = o.photoDriveUrl || '';
    document.getElementById('editOfficerMomentUrl').value = '';
  };
  sel.onchange = syncFields;
  syncFields();
}

async function syncFromDriveApi(folderId = '', category = 'all') {
  const res = await fetchDriveFolderMedia({ folderId, category, recursive: true });
  if (res.configured && Array.isArray(res.items) && res.items.length > 0) {
    state.driveLiveItems = res.items;
    state.driveConnected = true;
  }
  return res;
}

function renderTrainingCurriculum() {
  const box = document.getElementById('trainingCurriculumBox');
  const curriculum = state.data.trainingCurriculum || [];
  if (!box || !curriculum.length) return;

  if (!curriculum.some((d) => d.day === state.activeCurriculumDay)) {
    state.activeCurriculumDay = curriculum[0].day;
  }
  const activeDayObj = curriculum.find((d) => d.day === state.activeCurriculumDay) || curriculum[0];
  const decks = (activeDayObj.decks || []).map((d) =>
    resolveManifestMedia({ ...d, type: 'document', category: 'training', date: activeDayObj.day }, 'training')
  );

  box.innerHTML = `
    <div class="curriculum-header">
      <div>
        <span class="eyebrow eyebrow-gold" style="margin-bottom:4px;">${state.lang === 'hi' ? 'प्रशिक्षण सामग्री संग्रह (चरण-II)' : 'Official Training Materials (Phase-II)'}</span>
        <h3 style="margin:0;font-family:'Cinzel','Noto Sans Devanagari',serif;font-size:1.25rem;">
          ${escapeHtml(pick(activeDayObj.titleEn, activeDayObj.titleHi))}
        </h3>
      </div>
      <div class="curriculum-days">
        ${curriculum
          .map(
            (d) => `<button type="button" class="day-pill ${d.day === state.activeCurriculumDay ? 'active' : ''}" data-day="${escapeHtml(d.day)}">${escapeHtml(d.day)} (${d.decks.length})</button>`
          )
          .join('')}
      </div>
    </div>
    <div class="curriculum-grid">
      ${decks
        .map(
          (dk, i) => `
          <div class="deck-card" data-deck-idx="${i}">
            <img src="${dk.thumbUrl}" alt="${escapeHtml(pick(dk.titleEn, dk.titleHi))}" loading="lazy" />
            <div>
              <div class="deck-card-title">${escapeHtml(pick(dk.titleEn, dk.titleHi))}</div>
              <span class="deck-card-tag">PPTX • ${state.lang === 'hi' ? 'स्लाइड देखें' : 'Preview Slides'}</span>
            </div>
          </div>
        `
        )
        .join('')}
    </div>
  `;

  box.querySelectorAll('.day-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeCurriculumDay = btn.dataset.day;
      renderTrainingCurriculum();
    });
  });

  box.querySelectorAll('.deck-card').forEach((card) => {
    card.addEventListener('click', () => {
      openMediaModal(decks, Number(card.dataset.deckIdx || 0));
    });
  });
}

function renderPortals() {
  const grid = document.getElementById('portalsGrid');
  const portals = state.data.officialPortals || [];
  if (!grid || !portals.length) return;

  grid.innerHTML = portals
    .map((p) => `
      <article class="portal-card">
        <span class="portal-badge">${escapeHtml(pick(p.badgeEn, p.badgeHi))}</span>
        <h3>${escapeHtml(pick(p.titleEn, p.titleHi))}</h3>
        <p>${escapeHtml(pick(p.descriptionEn, p.descriptionHi))}</p>
        <div class="portal-url-row">
          <code>${escapeHtml(p.url)}</code>
          <a class="btn-primary-gold btn-sm" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(pick(p.ctaEn, p.ctaHi))} &rarr;
          </a>
        </div>
      </article>
    `)
    .join('');
}

function rerenderAll() {
  applyI18nStatic();
  renderDriveStatus();
  renderHero();
  renderPhases();
  renderTrainingCurriculum();
  renderJanUpyogi();
  renderOfficers();
  renderGallery();
  renderPortals();
}

function bindEvents() {
  document.getElementById('langToggle').addEventListener('click', () => {
    state.lang = state.lang === 'en' ? 'hi' : 'en';
    rerenderAll();
  });

  document.getElementById('galleryFilters').addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-chip');
    if (!btn) return;
    state.activeFilter = btn.dataset.filter;
    document.querySelectorAll('.filter-chip').forEach((c) => c.classList.toggle('active', c === btn));
    renderGallery();
  });

  // Modals close
  document.getElementById('closeMediaModal').addEventListener('click', () => {
    document.getElementById('mediaModalStage').innerHTML = '';
    document.getElementById('mediaModal').hidden = true;
  });
  document.getElementById('closeOfficerModal').addEventListener('click', () => {
    document.getElementById('officerModal').hidden = true;
  });
  document.getElementById('closeDriveStudio').addEventListener('click', () => {
    document.getElementById('driveStudioModal').hidden = true;
  });

  document.getElementById('prevMediaBtn').addEventListener('click', () => {
    state.lightboxIndex = (state.lightboxIndex - 1 + state.lightboxItems.length) % state.lightboxItems.length;
    renderMediaModalContent();
  });
  document.getElementById('nextMediaBtn').addEventListener('click', () => {
    state.lightboxIndex = (state.lightboxIndex + 1) % state.lightboxItems.length;
    renderMediaModalContent();
  });

  document.addEventListener('keydown', (e) => {
    const mediaOpen = !document.getElementById('mediaModal').hidden;
    if (e.key === 'Escape') {
      document.getElementById('mediaModalStage').innerHTML = '';
      document.getElementById('mediaModal').hidden = true;
      document.getElementById('officerModal').hidden = true;
      document.getElementById('driveStudioModal').hidden = true;
    } else if (mediaOpen && e.key === 'ArrowLeft') {
      document.getElementById('prevMediaBtn').click();
    } else if (mediaOpen && e.key === 'ArrowRight') {
      document.getElementById('nextMediaBtn').click();
    }
  });

  // Studio triggers
  document.getElementById('openDriveStudioBtn').addEventListener('click', () => openDriveStudio('folder'));
  document.getElementById('footerDriveBtn').addEventListener('click', () => openDriveStudio('folder'));

  document.querySelectorAll('.studio-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchStudioTab(tab.dataset.tab));
  });

  // Studio Tab 1: Folder Sync
  document.getElementById('syncDriveFolderBtn').addEventListener('click', async () => {
    const folderInput = document.getElementById('driveFolderInput').value.trim();
    const category = document.getElementById('driveFolderCategory').value;
    const feedback = document.getElementById('driveFolderFeedback');
    const folderId = extractDriveFolderId(folderInput);
    if (!folderId) {
      feedback.textContent = 'Please paste a valid Google Drive folder URL or Folder ID.';
      return;
    }
    feedback.textContent = 'Fetching media metadata from Google Drive...';
    state.data.meta.driveFolders.root = folderId;
    saveOverrides();
    const res = await syncFromDriveApi(folderId, category);
    if (res.configured && res.items.length) {
      feedback.textContent = `Success! Loaded ${res.items.length} photos/videos directly from Google Drive.`;
      rerenderAll();
    } else if (res.error) {
      feedback.textContent = `Drive API returned an error: ${res.error}`;
    } else {
      feedback.textContent = res.message || 'Ensure the Google Drive folder is set to "Anyone with the link -> Viewer", or use Tab 2 to add direct share links.';
    }
  });

  // Studio Tab 2: Add Direct Share Link
  document.getElementById('addDirectLinkBtn').addEventListener('click', () => {
    const url = document.getElementById('linkDriveUrl').value.trim();
    const fileId = extractDriveFileId(url);
    if (!fileId) {
      alert('Please enter a valid Google Drive photo or video share link.');
      return;
    }
    const type = document.getElementById('linkMediaType').value;
    const target = document.getElementById('linkTargetSection').value;
    const title = document.getElementById('linkTitle').value.trim() || 'Census 2027 Madhubani Media';
    const caption = document.getElementById('linkCaption').value.trim();

    const entry = {
      id: `drive-${fileId}`,
      driveUrl: url,
      type,
      titleEn: title,
      titleHi: title,
      captionEn: caption,
      captionHi: caption,
      date: 'Google Drive',
    };

    if (target.startsWith('phase:')) {
      const phaseId = target.split(':')[1];
      const phase = state.data.phases.find((p) => p.id === phaseId);
      if (phase) {
        phase.driveMedia = [entry, ...(phase.driveMedia || [])];
      }
    } else {
      entry.category = target.split(':')[1] || 'moments';
      state.data.cinematicMoments = [entry, ...(state.data.cinematicMoments || [])];
    }

    saveOverrides();
    rerenderAll();
    document.getElementById('linkDriveUrl').value = '';
    document.getElementById('linkTitle').value = '';
    document.getElementById('linkCaption').value = '';
    alert('Google Drive media item added! Click "Download census-data.json" when ready to save permanently.');
  });

  // Studio Tab 3: Officer & Hero Update
  document.getElementById('saveOfficerUpdateBtn').addEventListener('click', () => {
    const heroUrl = document.getElementById('heroVideoUrlInput').value.trim();
    state.data.meta.heroVideoDriveUrl = heroUrl;

    const oid = document.getElementById('editOfficerSelect').value;
    const officer = state.data.officers.find((o) => o.id === oid);
    if (officer) {
      officer.nameEn = document.getElementById('editOfficerNameEn').value.trim() || officer.nameEn;
      officer.nameHi = document.getElementById('editOfficerNameHi').value.trim() || officer.nameHi;
      officer.photoDriveUrl = document.getElementById('editOfficerPhotoUrl').value.trim();
      const momentUrl = document.getElementById('editOfficerMomentUrl').value.trim();
      if (extractDriveFileId(momentUrl)) {
        officer.momentsDriveUrls = [momentUrl, ...(officer.momentsDriveUrls || [])];
      }
    }
    saveOverrides();
    rerenderAll();
    alert('Officer & Hero details updated!');
  });

  // Export JSON & Reset
  document.getElementById('exportConfigBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'census-data.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById('resetLocalDataBtn').addEventListener('click', async () => {
    localStorage.removeItem(STORAGE_KEY);
    state.data = await fetchManifestData();
    rerenderAll();
    populateOfficerEditor();
  });
}

async function init() {
  const baseData = await fetchManifestData();
  const overrides = loadOverrides();
  state.data = overrides || baseData;

  bindEvents();
  rerenderAll();

  // Attempt automatic Google Drive sync for all configured folders
  const folderCfg = state.data.meta?.driveFolders || {};
  const folderTargets = [
    { id: folderCfg.root || '', cat: 'all' },
    { id: folderCfg.secondary || '', cat: 'all' },
    { id: folderCfg.phases || '', cat: 'phases' },
    { id: folderCfg.training || '', cat: 'training' },
    { id: folderCfg.logistics || '', cat: 'logistics' },
    { id: folderCfg.janUpyogi || '', cat: 'janUpyogi' },
    { id: folderCfg.officers || '', cat: 'officers' },
    { id: folderCfg.photos || '', cat: 'officers' },
    { id: folderCfg.moments || '', cat: 'moments' },
  ].filter((f) => Boolean(f.id));

  if (folderTargets.length === 0) {
    const res = await syncFromDriveApi('', 'all');
    if (res.configured && res.items.length > 0) rerenderAll();
    return;
  }

  const results = await Promise.all(
    folderTargets.map((f) => fetchDriveFolderMedia({ folderId: f.id, category: f.cat, recursive: true }))
  );
  const mergedItems = results.flatMap((r) => (r.configured && Array.isArray(r.items) ? r.items : []));
  if (mergedItems.length > 0) {
    state.driveLiveItems = mergedItems;
    state.driveConnected = true;
    rerenderAll();
  }
}

init();
