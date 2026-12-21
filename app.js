let allEntries = [];
let filteredEntries = [];
const PAGE_SIZE = 50;

const STORAGE_SHOWN_IDS_KEY = 'ylq_shown_ids_v1';
const STORAGE_CSV_KEY = 'ylq_data_csv_v1';
const STORAGE_DETAIL_CACHE = 'ylq_detail_cache';
const STORAGE_LAST_BATCH = 'ylq_last_batch_v1';
const STORAGE_READ_IDS = 'ylq_read_ids_v1';
const STORAGE_PULL_HINT_SEEN = 'ylq_pull_hint_seen_v1';
const STORAGE_LAST_UPDATE = 'ylq_last_update_v1';

const translationCache = new Map();

function getUserTargetLang() {
  const lang = (navigator.language || navigator.userLanguage || 'en').toLowerCase();
  if (lang.startsWith('zh')) return 'zh';
  if (lang.startsWith('ja')) return 'ja';
  if (lang.startsWith('ko')) return 'ko';
  return 'en';
}

async function translateText(text, targetLang = 'en') {
  if (!text || text.trim().length === 0) return '';
  const cacheKey = `${targetLang}::${text.slice(0, 300)}`;
  if (translationCache.has(cacheKey)) return translationCache.get(cacheKey);
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url);
    const data = await res.json();
    if (Array.isArray(data) && Array.isArray(data[0])) {
      const translated = data[0].map(item => item[0]).join('');
      if (translated) { translationCache.set(cacheKey, translated); return translated; }
    }
  } catch (e) {}
  try {
    const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 500))}&langpair=zh-CN|${targetLang}`;
    const mmRes = await fetch(mmUrl);
    const mmData = await mmRes.json();
    if (mmData?.responseData?.translatedText) {
      const result = mmData.responseData.translatedText;
      translationCache.set(cacheKey, result);
      return result;
    }
  } catch (e) {}
  return null;
}

function parseCSV(text) {
  const cleanText = text.replace(/^\uFEFF/, '');
  const records = [];
  let row = [], current = '', inQuotes = false;
  for (let i = 0; i < cleanText.length; i++) {
    const c = cleanText[i];
    if (c === '"') {
      if (inQuotes && cleanText[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (c === ',' && !inQuotes) {
      row.push(current); current = '';
    } else if ((c === '\n' || c === '\r') && !inQuotes) {
      if (c === '\r' && cleanText[i + 1] === '\n') i++;
      row.push(current);
      if (row.some(cell => cell.trim() !== '')) records.push(row);
      row = []; current = '';
    } else current += c;
  }
  if (current || row.length) { row.push(current); if (row.some(c => c.trim())) records.push(row); }
  if (records.length < 2) return [];
  const headers = records[0].map(h => h.trim());
  const result = [];
  for (let i = 1; i < records.length; i++) {
    const r = records[i];
    if (r.length < headers.length) continue;
    const obj = {};
    headers.forEach((h, idx) => obj[h] = (r[idx] || '').trim());
    obj._rowIndex = i;
    obj.sources = obj.sources ? obj.sources.split('|').map(s => s.trim()).filter(Boolean) : [];
    obj.tags = obj.tags ? obj.tags.split('|').map(s => s.trim()).filter(Boolean) : [];
    result.push(obj);
  }
  return result;
}

function getRawDateValue(entry) {
  return (entry.updated || entry.update || entry.updated_at || entry.date || '').trim();
}
function getRelativeTimeText() { return (Math.floor(Math.random() * 24) + 1) + '小时前'; }
function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
function getEntryUniqueKey(entry) {
  const idPart = String(entry.id || '').trim();
  const datePart = getRawDateValue(entry);
  return idPart ? `${idPart}__${datePart}` : `row_${entry._rowIndex}__${datePart}`;
}

function getShownIds() {
  try { return new Set(JSON.parse(localStorage.getItem(STORAGE_SHOWN_IDS_KEY) || '[]')); }
  catch (e) { return new Set(); }
}
function addShownIds(entries) {
  try {
    const shown = getShownIds();
    entries.forEach(e => shown.add(getEntryUniqueKey(e)));
    localStorage.setItem(STORAGE_SHOWN_IDS_KEY, JSON.stringify([...shown]));
  } catch (e) {}
}
function clearShownIds() { try { localStorage.removeItem(STORAGE_SHOWN_IDS_KEY); } catch (e) {} }

function getReadIds() {
  try { return new Set(JSON.parse(localStorage.getItem(STORAGE_READ_IDS) || '[]')); }
  catch (e) { return new Set(); }
}
function markAsRead(id) {
  try {
    const reads = getReadIds();
    reads.add(String(id));
    localStorage.setItem(STORAGE_READ_IDS, JSON.stringify([...reads]));
  } catch (e) {}
}

function saveLastBatch(entries) {
  try {
    const ids = entries.map(e => String(e.id));
    localStorage.setItem(STORAGE_LAST_BATCH, JSON.stringify(ids));
  } catch (e) {}
}
function getLastBatch(allItems) {
  try {
    const ids = JSON.parse(localStorage.getItem(STORAGE_LAST_BATCH) || '[]');
    if (!ids.length) return null;
    const map = new Map(allItems.map(e => [String(e.id), e]));
    const batch = ids.map(id => map.get(id)).filter(Boolean);
    return batch.length >= 10 ? batch : null;
  } catch (e) { return null; }
}

function pickRandomBatch(allItems, size = PAGE_SIZE) {
  const shown = getShownIds();
  let available = allItems.filter(e => !shown.has(getEntryUniqueKey(e)));
  if (available.length < size) { clearShownIds(); available = [...allItems]; }
  const batch = shuffleArray(available).slice(0, Math.min(size, available.length));
  addShownIds(batch);
  return batch;
}

function prefetchDetails(entries) {
  try {
    const cache = JSON.parse(localStorage.getItem(STORAGE_DETAIL_CACHE) || '{}');
    entries.forEach(entry => {
      cache[String(entry.id)] = {
        id: entry.id, title: entry.title, person: entry.person,
        category: entry.category, date: entry.date, summary: entry.summary,
        content: entry.content, tags: entry.tags, sources: entry.sources,
        updated: entry.updated || entry.date
      };
    });
    const keys = Object.keys(cache);
    if (keys.length > 400) keys.slice(0, keys.length - 400).forEach(k => delete cache[k]);
    localStorage.setItem(STORAGE_DETAIL_CACHE, JSON.stringify(cache));
  } catch (e) {}
}

function hasSeenPullHint() {
  try { return localStorage.getItem(STORAGE_PULL_HINT_SEEN) === '1'; }
  catch (e) { return false; }
}
function markPullHintSeen() {
  try { localStorage.setItem(STORAGE_PULL_HINT_SEEN, '1'); } catch (e) {}
}

function isBackForwardNavigation() {
  try {
    const nav = performance.getEntriesByType('navigation')[0];
    return nav && nav.type === 'back_forward';
  } catch (e) {
    return false;
  }
}

function highlightText(text, query) {
  if (!query || !text) return escapeHtml(text);
  const escaped = escapeHtml(text);
  const regex = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return escaped.replace(regex, '<mark style="background:#ffeb3b;color:#000;padding:0 2px;border-radius:2px;">$1</mark>');
}

function renderEntries(entries, isSearch = false, query = '') {
  const container = document.getElementById('entriesContainer');
  if (!entries.length) {
    container.innerHTML = `
      <div class="no-results" style="text-align:center; padding:3rem 1rem; color:#888;">
        <div style="font-size:2.5rem; margin-bottom:0.5rem;">🍉</div>
        <div>暂无内容</div>
        <div style="font-size:0.85rem; margin-top:0.3rem;">下拉或点击右上角西瓜换一批</div>
      </div>`;
    return;
  }
  const readIds = getReadIds();
  const targetLang = getUserTargetLang();
  const showTranslate = targetLang !== 'zh';

  let html = '';
  entries.forEach((entry, index) => {
    const detailUrl = `detail.html?id=${encodeURIComponent(entry.id)}`;
    const isRead = readIds.has(String(entry.id));
    const translateBtn = showTranslate ? `
      <button class="translate-btn" data-id="${escapeHtml(entry.id)}" data-text="${escapeHtml(entry.summary || '')}">🌐 翻译</button>
      <div class="translation-box" id="trans-${escapeHtml(entry.id)}" style="display:none;"></div>
    ` : '';

    const titleHtml = isSearch ? highlightText(entry.title, query) : escapeHtml(entry.title);
    const summaryHtml = isSearch ? highlightText(entry.summary, query) : escapeHtml(entry.summary);
    const shortSummary = (entry.summary || '').slice(0, 40) + ((entry.summary || '').length > 40 ? '...' : '');

    html += `
      <article class="entry ${isRead ? 'entry-read' : ''}" data-id="${escapeHtml(entry.id)}">
        <div class="entry-header">
          <h2 class="entry-title"><a href="${detailUrl}" data-id="${escapeHtml(entry.id)}">${titleHtml}</a></h2>
          ${isRead ? '<span style="float:right; font-size:0.7rem; color:#888; margin-left:8px;">已看</span>' : ''}
        </div>
        <div class="meta">
          <span>${escapeHtml(entry.person)}</span><span>·</span><span>${getRelativeTimeText()}</span>
        </div>
        <div class="summary">
          <a href="${detailUrl}" class="summary-link" data-id="${escapeHtml(entry.id)}">${isSearch ? summaryHtml : escapeHtml(shortSummary)} <span class="read-more-tip">[查看详情 →]</span></a>
        </div>
        ${translateBtn}
        <div class="meta">${(entry.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>
      </article>
    `;

    if (index === 14 && !isSearch) {
      html += `
        <div class="ad-slot" style="margin:1.5rem 0;min-height:90px;background:var(--card);border-radius:12px;display:flex;align-items:center;justify-content:center;color:#666;font-size:0.85rem;">
          广告
        </div>
      `;
    }
  });

  container.innerHTML = html;

  container.querySelectorAll('a[data-id]').forEach(a => {
    a.addEventListener('click', () => markAsRead(a.dataset.id));
  });

  if (showTranslate) {
    container.querySelectorAll('.translate-btn:not([data-bound])').forEach(btn => {
      btn.dataset.bound = '1';
      btn.addEventListener('click', handleTranslateClick);
    });
  }
}

function showUpdateToast(msg = '已更新') {
  const toast = document.getElementById('updateToast');
  if (!toast) return;
  toast.textContent = msg;
  toast.style.display = 'block';
  toast.style.opacity = '1';
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.style.display = 'none', 200);
  }, 1200);
  try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) {}
}

async function loadData(forceNew = false) {
  const container = document.getElementById('entriesContainer');
  let cachedText = null;
  try { cachedText = localStorage.getItem(STORAGE_CSV_KEY); } catch (e) {}

  let allParsed = [];
  if (cachedText) {
    try { allParsed = parseCSV(cachedText); } catch (e) {}
  }

  if (allParsed.length) {
    allEntries = allParsed;
    filteredEntries = [...allEntries];

    let batch = null;
    if (!forceNew && isBackForwardNavigation()) {
      batch = getLastBatch(allEntries);
    }
    if (!batch) {
      batch = pickRandomBatch(allEntries, PAGE_SIZE);
    }
    saveLastBatch(batch);
    renderEntries(batch);

    const doPrefetch = () => prefetchDetails(batch);
    if (window.requestIdleCallback) requestIdleCallback(doPrefetch);
    else setTimeout(doPrefetch, 200);

    const sentinel = document.getElementById('loadMoreSentinel');
    if (sentinel) sentinel.innerHTML = `<div class="page-info">已浏览 ${getShownIds().size} / ${allEntries.length} 条</div>`;

    if (forceNew) {
      showUpdateToast('换一批中...');
      try {
        const res = await fetch('data.csv', { cache: 'no-store' });
        if (res.ok) {
          const text = await res.text();
          try { localStorage.setItem(STORAGE_CSV_KEY, text); } catch (e) {}
          try { localStorage.setItem(STORAGE_LAST_UPDATE, Date.now().toString()); } catch (e) {}
          allParsed = parseCSV(text);
          allEntries = allParsed;
          filteredEntries = [...allEntries];
          clearShownIds();
          const newBatch = pickRandomBatch(allEntries, PAGE_SIZE);
          saveLastBatch(newBatch);
          renderEntries(newBatch);
          if (sentinel) sentinel.innerHTML = `<div class="page-info">已浏览 ${getShownIds().size} / ${allEntries.length} 条</div>`;
          showUpdateToast('已更新');
        }
      } catch (e) {
        showUpdateToast('更新失败');
      }
    }
    return;
  }

  try {
    const res = await fetch('data.csv', { cache: 'no-store' });
    if (res.ok) {
      const text = await res.text();
      try { localStorage.setItem(STORAGE_CSV_KEY, text); } catch (e) {}
      try { localStorage.setItem(STORAGE_LAST_UPDATE, Date.now().toString()); } catch (e) {}
      allParsed = parseCSV(text);
    }
  } catch (e) {}

  if (!allParsed.length) {
    container.innerHTML = `
      <div class="no-results" style="text-align:center; padding:3rem 1rem; color:#888;">
        <div style="font-size:2.5rem; margin-bottom:0.5rem;">🍉</div>
        <div>数据加载失败</div>
        <div style="font-size:0.85rem; margin-top:0.3rem;">请检查网络后下拉重试</div>
      </div>`;
    return;
  }

  allEntries = allParsed;
  filteredEntries = [...allEntries];

  const batch = pickRandomBatch(allEntries, PAGE_SIZE);
  saveLastBatch(batch);
  renderEntries(batch);

  const doPrefetch = () => prefetchDetails(batch);
  if (window.requestIdleCallback) requestIdleCallback(doPrefetch);
  else setTimeout(doPrefetch, 200);

  const sentinel = document.getElementById('loadMoreSentinel');
  if (sentinel) sentinel.innerHTML = `<div class="page-info">已浏览 ${getShownIds().size} / ${allEntries.length} 条</div>`;
}

async function handleTranslateClick(e) {
  const btn = e.currentTarget;
  const id = btn.dataset.id;
  const text = btn.dataset.text;
  const box = document.getElementById(`trans-${id}`);
  if (!box || !text) return;
  if (box.dataset.translated === '1') {
    box.style.display = box.style.display === 'none' ? 'block' : 'none';
    btn.textContent = box.style.display === 'none' ? '🌐 翻译' : '🌐 收起翻译';
    return;
  }
  btn.classList.add('loading');
  btn.textContent = '翻译中...';
  const translated = await translateText(text, getUserTargetLang());
  btn.classList.remove('loading');
  if (translated) {
    box.innerHTML = `<div class="trans-label"><span>Translated</span><span class="show-original" data-id="${id}">显示原文</span></div><div>${escapeHtml(translated)}</div>`;
    box.style.display = 'block';
    box.dataset.translated = '1';
    btn.textContent = '🌐 收起翻译';
    box.querySelector('.show-original')?.addEventListener('click', () => {
      box.style.display = 'none';
      btn.textContent = '🌐 翻译';
    });
  } else {
    btn.textContent = '翻译失败';
    setTimeout(() => btn.textContent = '🌐 翻译', 2000);
  }
}

function filterEntries() {
  const query = document.getElementById('searchInput').value.toLowerCase().trim();
  if (!query) {
    const batch = pickRandomBatch(allEntries, PAGE_SIZE);
    saveLastBatch(batch);
    renderEntries(batch);
    return;
  }
  const matched = allEntries.filter(entry => {
    return (entry.title || '').toLowerCase().includes(query) ||
      (entry.person || '').toLowerCase().includes(query) ||
      (entry.summary || '').toLowerCase().includes(query) ||
      (entry.content || '').toLowerCase().includes(query) ||
      (entry.tags || []).some(t => t.toLowerCase().includes(query));
  });
  renderEntries(matched, true, query);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showFloatingHint() {
  if (hasSeenPullHint()) return;
  if (document.getElementById('floatingPullHint')) return;

  const hint = document.createElement('div');
  hint.id = 'floatingPullHint';
  hint.innerHTML = '↓ 下拉可换一批新瓜';
  hint.style.cssText = `
    position: fixed;
    top: 80px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(255, 60, 60, 0.95);
    color: #fff;
    padding: 10px 22px;
    border-radius: 24px;
    font-size: 14px;
    font-weight: 600;
    z-index: 9999;
    box-shadow: 0 4px 16px rgba(0,0,0,0.35);
    animation: floatHint 0.35s ease-out;
    pointer-events: none;
  `;
  document.body.appendChild(hint);

  if (!document.getElementById('floatHintStyle')) {
    const style = document.createElement('style');
    style.id = 'floatHintStyle';
    style.textContent = `
      @keyframes floatHint {
        from { opacity: 0; transform: translateX(-50%) translateY(-8px); }
        to { opacity: 1; transform: translateX(-50%) translateY(0); }
      }
    `;
    document.head.appendChild(style);
  }
}

function hideFloatingHint() {
  const hint = document.getElementById('floatingPullHint');
  if (hint) {
    hint.style.transition = 'opacity 0.18s';
    hint.style.opacity = '0';
    setTimeout(() => hint.remove(), 180);
  }
  markPullHintSeen();
}

function initPullToRefresh() {
  let startY = 0, isPulling = false, pullDistance = 0;
  let hintShown = false;
  let hasTriggered = false;
  const threshold = 90;

  let pullIndicator = document.getElementById('pullFeedback');
  if (!pullIndicator) {
    pullIndicator = document.createElement('div');
    pullIndicator.id = 'pullFeedback';
    pullIndicator.innerHTML = '<div class="pull-circle"></div>';
    pullIndicator.style.cssText = `
      position: fixed;
      top: 0;
      left: 50%;
      transform: translateX(-50%);
      z-index: 9998;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.15s;
    `;
    const circle = pullIndicator.querySelector('.pull-circle');
    circle.style.cssText = `
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: rgba(255,255,255,0.15);
      border: 2px solid rgba(255,255,255,0.4);
      display: flex;
      align-items: center;
      justify-content: center;
      margin-top: 12px;
      transition: transform 0.1s ease-out, border-color 0.1s;
    `;
    circle.innerHTML = '<span style="font-size:18px;color:#fff;">↓</span>';
    document.body.appendChild(pullIndicator);
  }

  window.addEventListener('scroll', () => {
    if (hintShown || hasSeenPullHint()) return;
    if (window.scrollY > 500) {
      showFloatingHint();
      hintShown = true;
    }
  }, { passive: true });

  document.addEventListener('touchstart', (e) => {
    if (window.scrollY <= 15) {
      startY = e.touches[0].clientY;
      isPulling = true;
      hasTriggered = false;
    } else {
      isPulling = false;
    }
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!isPulling) return;
    pullDistance = Math.max(0, e.touches[0].clientY - startY);
    if (pullDistance > 10) {
      pullIndicator.style.opacity = '1';
      const progress = Math.min(pullDistance / threshold, 1);
      const circle = pullIndicator.querySelector('.pull-circle');
      circle.style.transform = `scale(${0.7 + progress * 0.4}) rotate(${progress * 180}deg)`;
      circle.style.borderColor = progress >= 1 ? 'rgba(255,80,80,0.9)' : 'rgba(255,255,255,0.5)';
      if (pullDistance > 30) hideFloatingHint();
    }
  }, { passive: true });

  document.addEventListener('touchend', async () => {
    if (!isPulling) return;
    isPulling = false;
    const circle = pullIndicator.querySelector('.pull-circle');
    if (pullDistance > threshold && !hasTriggered) {
      hasTriggered = true;
      hideFloatingHint();
      circle.style.transform = 'scale(1.15)';
      circle.style.borderColor = 'rgba(255,80,80,1)';
      setTimeout(() => {
        pullIndicator.style.opacity = '0';
        circle.style.transform = 'scale(0.7) rotate(0deg)';
      }, 120);
      await loadData(true);
    } else {
      pullIndicator.style.opacity = '0';
      circle.style.transform = 'scale(0.7) rotate(0deg)';
    }
    pullDistance = 0;
  });
}

document.addEventListener('DOMContentLoaded', () => {
  loadData(false);
  document.getElementById('searchInput')?.addEventListener('input', filterEntries);
  document.getElementById('refreshBtn')?.addEventListener('click', () => loadData(true));
  initPullToRefresh();
});