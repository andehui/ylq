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
    } else {
      current += c;
    }
  }
  if (current || row.length) {
    row.push(current);
    if (row.some(cell => cell.trim() !== '')) records.push(row);
  }
  if (records.length < 2) return [];
  const headers = records[0].map(h => h.trim());
  return records.slice(1).map(cols => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = (cols[i] || '').trim(); });
    if (obj.tags) obj.tags = obj.tags.split('|').map(t => t.trim()).filter(Boolean);
    else obj.tags = [];
    if (obj.sources) obj.sources = obj.sources.split('|').map(s => s.trim()).filter(Boolean);
    else obj.sources = [];
    return obj;
  });
}

function getShownIds() {
  try {
    const raw = localStorage.getItem(STORAGE_SHOWN_IDS_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch (e) { return new Set(); }
}

function saveShownIds(set) {
  try { localStorage.setItem(STORAGE_SHOWN_IDS_KEY, JSON.stringify([...set])); } catch (e) {}
}

function clearShownIds() {
  try { localStorage.removeItem(STORAGE_SHOWN_IDS_KEY); } catch (e) {}
}

function getReadIds() {
  try {
    const raw = localStorage.getItem(STORAGE_READ_IDS);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch (e) { return new Set(); }
}

function markAsRead(id) {
  if (!id) return;
  const set = getReadIds();
  set.add(String(id));
  try { localStorage.setItem(STORAGE_READ_IDS, JSON.stringify([...set])); } catch (e) {}
}

function hasSeenPullHint() {
  try { return localStorage.getItem(STORAGE_PULL_HINT_SEEN) === '1'; } catch (e) { return false; }
}

function markPullHintSeen() {
  try { localStorage.setItem(STORAGE_PULL_HINT_SEEN, '1'); } catch (e) {}
}

function isBackForwardNavigation() {
  try {
    const nav = performance.getEntriesByType?.('navigation')?.[0];
    return nav && nav.type === 'back_forward';
  } catch (e) { return false; }
}

function getLastBatch(allEntries) {
  try {
    const raw = localStorage.getItem(STORAGE_LAST_BATCH);
    if (!raw) return null;
    const ids = JSON.parse(raw);
    if (!Array.isArray(ids) || !ids.length) return null;
    const map = new Map(allEntries.map(e => [String(e.id), e]));
    const batch = ids.map(id => map.get(String(id))).filter(Boolean);
    return batch.length ? batch : null;
  } catch (e) { return null; }
}

function saveLastBatch(batch) {
  try {
    const ids = batch.map(e => String(e.id));
    localStorage.setItem(STORAGE_LAST_BATCH, JSON.stringify(ids));
  } catch (e) {}
}

function pickRandomBatch(entries, size) {
  if (!entries.length) return [];
  const shown = getShownIds();
  let available = entries.filter(e => !shown.has(String(e.id)));
  if (available.length < size) {
    clearShownIds();
    available = [...entries];
  }
  const shuffled = [...available].sort(() => Math.random() - 0.5);
  const batch = shuffled.slice(0, size);
  batch.forEach(e => shown.add(String(e.id)));
  saveShownIds(shown);
  return batch;
}

function renderEntries(entries, isSearch = false, query = '') {
  const container = document.getElementById('entriesContainer');
  if (!container) return;
  const readIds = getReadIds();
  container.innerHTML = entries.map(entry => {
    const isRead = readIds.has(String(entry.id));
    const detailUrl = `detail.html?id=${encodeURIComponent(entry.id)}`;
    const titleHtml = isSearch ? highlightText(entry.title, query) : escapeHtml(entry.title);
    const summaryHtml = isSearch ? highlightText(entry.summary, query) : escapeHtml(entry.summary);
    const shortSummary = (entry.summary || '').slice(0, 40) + ((entry.summary || '').length > 40 ? '...' : '');

    // 随机显示 1～20 小时前
    const hoursAgo = Math.floor(Math.random() * 20) + 1;
    const relativeTime = `${hoursAgo}小时前`;

    return `
      <article class="entry ${isRead ? 'read' : ''}" data-id="${escapeHtml(entry.id)}">
        <div class="entry-meta">
          <span class="person">${escapeHtml(entry.person || '')}</span>
          <span class="date">${relativeTime}</span>
        </div>
        <h2 class="entry-title"><a href="${detailUrl}" data-id="${escapeHtml(entry.id)}">${titleHtml}</a></h2>
        <div class="summary">
          <a href="${detailUrl}" class="summary-link" data-id="${escapeHtml(entry.id)}">${isSearch ? summaryHtml : escapeHtml(shortSummary)} <span class="read-more-tip">[查看详情 →]</span></a>
        </div>
        <div class="tags">
          ${(entry.tags || []).slice(0, 4).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
        </div>
        <button class="translate-btn" data-id="${escapeHtml(entry.id)}" data-text="${escapeHtml(entry.summary || '')}">🌐 翻译</button>
        <div class="translation-box" style="display:none;"></div>
      </article>
    `;
  }).join('');

  container.querySelectorAll('a[data-id]').forEach(a => {
    a.addEventListener('click', () => markAsRead(a.dataset.id));
  });
  container.querySelectorAll('.translate-btn').forEach(btn => {
    btn.addEventListener('click', handleTranslateClick);
  });
}

function highlightText(text, query) {
  if (!text || !query) return escapeHtml(text || '');
  const escaped = escapeHtml(text);
  const re = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return escaped.replace(re, '<mark>$1</mark>');
}

async function loadData(forceNew = false) {
  const container = document.getElementById('entriesContainer');
  const sentinel = document.getElementById('loadMoreSentinel');

  if (forceNew) {
    showUpdateToast('换一批中...');
    try {
      const res = await fetch('data.csv', { cache: 'no-store' });
      if (res.ok) {
        const text = await res.text();
        try { localStorage.setItem(STORAGE_CSV_KEY, text); } catch (e) {}
        try { localStorage.setItem(STORAGE_LAST_UPDATE, Date.now().toString()); } catch (e) {}
        const allParsed = parseCSV(text);
        if (allParsed.length) {
          allEntries = allParsed;
          filteredEntries = [...allEntries];
          clearShownIds();
          const newBatch = pickRandomBatch(allEntries, PAGE_SIZE);
          saveLastBatch(newBatch);
          renderEntries(newBatch);
          if (sentinel) sentinel.innerHTML = `<div class="page-info">已浏览 ${getShownIds().size} / ${allEntries.length} 条</div>`;
          const doPrefetch = () => prefetchDetails(newBatch);
          if (window.requestIdleCallback) requestIdleCallback(doPrefetch);
          else setTimeout(doPrefetch, 200);
          showUpdateToast('已更新');
          return;
        }
      }
      showUpdateToast('更新失败');
    } catch (e) {
      showUpdateToast('更新失败');
    }
    return;
  }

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
    if (isBackForwardNavigation()) {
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

    if (sentinel) sentinel.innerHTML = `<div class="page-info">已浏览 ${getShownIds().size} / ${allEntries.length} 条</div>`;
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

  if (sentinel) sentinel.innerHTML = `<div class="page-info">已浏览 ${getShownIds().size} / ${allEntries.length} 条</div>`;
}

async function prefetchDetails(batch) {
}

async function handleTranslateClick(e) {
  const btn = e.currentTarget;
  const id = btn.dataset.id;
  const text = btn.dataset.text || '';
  const box = btn.nextElementSibling;
  if (!box) return;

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
      (entry.tags || []).some(t => t.toLowerCase().includes(query));
  });
  renderEntries(matched, true, query);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showUpdateToast(text) {
  const toast = document.getElementById('updateToast');
  if (!toast) return;
  toast.textContent = text;
  toast.style.display = 'block';
  setTimeout(() => { toast.style.display = 'none'; }, 1500);
}

function isMobile() {
  return window.matchMedia('(max-width: 768px)').matches ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

function showMobileRefreshHint() {
  if (!isMobile()) return;
  if (hasSeenPullHint()) return;

  const btn = document.getElementById('refreshBtn');
  if (!btn) return;

  // 给西瓜按钮加高亮呼吸动画
  btn.classList.add('refresh-hint-pulse');

  // 顶部提示条
  const toast = document.createElement('div');
  toast.className = 'refresh-hint-toast';
  toast.innerHTML = '点右上角 🍉 可换一批新瓜';
  document.body.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add('show'));

  const hide = () => {
    toast.classList.remove('show');
    btn.classList.remove('refresh-hint-pulse');
    setTimeout(() => toast.remove(), 300);
    markPullHintSeen();
  };

  // 点西瓜后立刻消失
  btn.addEventListener('click', hide, { once: true });

  // 3.5 秒后自动消失
  setTimeout(hide, 3500);
}

document.addEventListener('DOMContentLoaded', () => {
  loadData();

  const searchInput = document.getElementById('searchInput');
  if (searchInput) {
    let timer;
    searchInput.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(filterEntries, 300);
    });
  }

  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => loadData(true));
  }

  // 手机端首次提示：点右上角西瓜刷新
  setTimeout(showMobileRefreshHint, 900);
});