// ========== 优化版 app.js（已修复搜索） ==========
// 1. 使用 JSON 批次 + IndexedDB 缓存
// 2. 完整搜索功能（支持 ?q= 参数 + 搜索框）
// 3. 注册 Service Worker

const PAGE_SIZE = 50;
const BATCH_COUNT = 30;   // batch_00 ~ batch_26

const DB_NAME = 'ylq_db';
const DB_VERSION = 1;
const STORE_DETAIL = 'details';
const STORE_BATCHES = 'batches';

let allEntries = [];          // 当前展示的数据
let allDataCache = null;     // 全部数据缓存（搜索用）
let currentQuery = '';
let dbPromise = null;

// ========== IndexedDB ==========
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_DETAIL)) {
        db.createObjectStore(STORE_DETAIL, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BATCHES)) {
        db.createObjectStore(STORE_BATCHES);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbGetDetail(id) {
  const db = await openDB();
  return new Promise(resolve => {
    const tx = db.transaction(STORE_DETAIL, 'readonly');
    const req = tx.objectStore(STORE_DETAIL).get(String(id));
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  });
}

async function idbPutDetails(entries) {
  if (!entries || !entries.length) return;
  const db = await openDB();
  return new Promise(resolve => {
    const tx = db.transaction(STORE_DETAIL, 'readwrite');
    const store = tx.objectStore(STORE_DETAIL);
    entries.forEach(e => {
      if (e && e.id) store.put({ ...e, id: String(e.id) });
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function idbGetBatch(index) {
  const db = await openDB();
  return new Promise(resolve => {
    const tx = db.transaction(STORE_BATCHES, 'readonly');
    const req = tx.objectStore(STORE_BATCHES).get(index);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  });
}

async function idbPutBatch(index, data) {
  const db = await openDB();
  return new Promise(resolve => {
    const tx = db.transaction(STORE_BATCHES, 'readwrite');
    tx.objectStore(STORE_BATCHES).put(data, index);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

// ========== 工具函数 ==========
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getUserTargetLang() {
  const lang = (navigator.language || 'en').toLowerCase();
  if (lang.startsWith('zh')) return 'zh';
  if (lang.startsWith('ja')) return 'ja';
  if (lang.startsWith('ko')) return 'ko';
  return 'en';
}

const translationCache = new Map();
async function translateText(text, targetLang = 'en') {
  if (!text) return '';
  const key = `${targetLang}::${text.slice(0, 300)}`;
  if (translationCache.has(key)) return translationCache.get(key);
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url);
    const data = await res.json();
    if (data?.[0]) {
      const t = data[0].map(i => i[0]).join('');
      if (t) {
        translationCache.set(key, t);
        return t;
      }
    }
  } catch {}
  return null;
}

function getShownBatches() {
  try {
    return new Set(JSON.parse(localStorage.getItem('ylq_shown_batches') || '[]'));
  } catch {
    return new Set();
  }
}
function saveShownBatches(set) {
  try {
    localStorage.setItem('ylq_shown_batches', JSON.stringify([...set]));
  } catch {}
}

function pickRandomBatchIndex() {
  const shown = getShownBatches();
  let available = [];
  for (let i = 0; i < BATCH_COUNT; i++) if (!shown.has(i)) available.push(i);
  if (!available.length) {
    shown.clear();
    available = Array.from({ length: BATCH_COUNT }, (_, i) => i);
  }
  const idx = available[Math.floor(Math.random() * available.length)];
  shown.add(idx);
  saveShownBatches(shown);
  return idx;
}

async function fetchBatch(index) {
  const cached = await idbGetBatch(index);
  if (cached) return cached;

  const url = `data/batch_${String(index).padStart(2, '0')}.json`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('fetch failed');
  const data = await res.json();
  await idbPutBatch(index, data);
  return data;
}

// ========== 搜索相关 ==========
async function loadAllData() {
  if (allDataCache) return allDataCache;

  const container = document.getElementById('entriesContainer');
  if (container) {
    container.innerHTML = `<div class="no-results" style="text-align:center;padding:2rem;color:#888;">
      <div style="font-size:1.5rem;">🔍</div><div>正在加载全部数据用于搜索...</div></div>`;
  }

  const promises = [];
  for (let i = 0; i < BATCH_COUNT; i++) {
    promises.push(fetchBatch(i).catch(() => []));
  }
  const batches = await Promise.all(promises);
  allDataCache = batches.flat().filter(Boolean);
  await idbPutDetails(allDataCache);
  return allDataCache;
}

function matchEntry(entry, q) {
  if (!q) return true;
  const lower = q.toLowerCase();
  const fields = [
    entry.person || '',
    entry.title || '',
    entry.summary || '',
    (entry.tags || []).join(' ')
  ].join(' ').toLowerCase();
  return fields.includes(lower);
}

async function doSearch(query) {
  currentQuery = (query || '').trim();
  const input = document.getElementById('searchInput');
  if (input && input.value !== currentQuery) input.value = currentQuery;

  // 更新 URL（不刷新页面）
  const url = new URL(window.location);
  if (currentQuery) {
    url.searchParams.set('q', currentQuery);
  } else {
    url.searchParams.delete('q');
  }
  history.replaceState(null, '', url);

  if (!currentQuery) {
    // 清空搜索 → 回到随机批次
    allDataCache = null; // 可选：保留缓存
    await loadData();
    return;
  }

  try {
    const all = await loadAllData();
    const results = all.filter(e => matchEntry(e, currentQuery));
    allEntries = results;
    renderEntries(results, true, currentQuery);

    const sentinel = document.getElementById('loadMoreSentinel');
    if (sentinel) {
      sentinel.innerHTML = results.length
        ? `<div class="page-info">找到 ${results.length} 条关于「${escapeHtml(currentQuery)}」的结果</div>`
        : `<div class="page-info">没有找到「${escapeHtml(currentQuery)}」相关内容</div>`;
    }
  } catch (e) {
    console.error(e);
    const container = document.getElementById('entriesContainer');
    if (container) {
      container.innerHTML = `<div class="no-results" style="text-align:center;padding:3rem 1rem;color:#888;">
        <div style="font-size:2.5rem;">🍉</div><div>搜索失败，请稍后重试</div></div>`;
    }
  }
}

// ========== 渲染 ==========
function renderEntries(entries, isSearch = false, query = '') {
  const container = document.getElementById('entriesContainer');
  if (!container) return;

  if (!entries || !entries.length) {
    container.innerHTML = `<div class="no-results" style="text-align:center;padding:3rem 1rem;color:#888;">
      <div style="font-size:2.5rem;">🍉</div>
      <div>${isSearch ? '没有找到相关内容' : '暂无数据'}</div>
    </div>`;
    return;
  }

  container.innerHTML = entries.map(entry => {
    const detailUrl = `detail.html?id=${encodeURIComponent(entry.id)}`;
    const hoursAgo = Math.floor(Math.random() * 20) + 1;
    return `
      <article class="entry" data-id="${escapeHtml(entry.id)}">
        <div class="entry-meta">
          <span class="person">${escapeHtml(entry.person || '')}</span>
          <span class="date">${hoursAgo}小时前</span>
        </div>
        <div class="summary" style="font-size:15.5px; line-height:1.55; margin: 6px 0 10px;">
          <a href="${detailUrl}" style="color:inherit; text-decoration:none;">
            ${escapeHtml(entry.summary || '')}
          </a>
        </div>
        <div class="tags">
          ${(entry.tags || []).slice(0, 4).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
        </div>
        <button class="translate-btn" data-text="${escapeHtml(entry.summary || '')}">🌐 翻译</button>
        <div class="translation-box" style="display:none;"></div>
      </article>
    `;
  }).join('');

  container.querySelectorAll('.translate-btn').forEach(btn => {
    btn.addEventListener('click', handleTranslateClick);
  });
}

async function handleTranslateClick(e) {
  const btn = e.currentTarget;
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
    box.innerHTML = `<div>${escapeHtml(translated)}</div>`;
    box.style.display = 'block';
    box.dataset.translated = '1';
    btn.textContent = '🌐 收起翻译';
  } else {
    btn.textContent = '翻译失败';
    setTimeout(() => (btn.textContent = '🌐 翻译'), 2000);
  }
}

function prefetchNextBatches() {
  const doPrefetch = async () => {
    try {
      for (let i = 0; i < 2; i++) {
        const idx = Math.floor(Math.random() * BATCH_COUNT);
        const data = await fetchBatch(idx);
        await idbPutDetails(data);
      }
    } catch {}
  };
  if (window.requestIdleCallback) requestIdleCallback(doPrefetch, { timeout: 2000 });
  else setTimeout(doPrefetch, 600);
}

async function loadData(forceNew = false) {
  const container = document.getElementById('entriesContainer');
  const sentinel = document.getElementById('loadMoreSentinel');
  if (forceNew) showUpdateToast('换一批中...');

  // 如果当前有搜索词，优先走搜索
  if (currentQuery) {
    await doSearch(currentQuery);
    return;
  }

  try {
    const idx = pickRandomBatchIndex();
    const batch = await fetchBatch(idx);
    if (!batch || !batch.length) throw new Error('empty');

    allEntries = batch;
    await idbPutDetails(batch);
    renderEntries(batch);

    if (sentinel) sentinel.innerHTML = `<div class="page-info">已加载批次 ${idx + 1}/${BATCH_COUNT}</div>`;
    prefetchNextBatches();
    if (forceNew) showUpdateToast('已更新');
  } catch (e) {
    console.error(e);
    if (container) {
      container.innerHTML = `<div class="no-results" style="text-align:center;padding:3rem 1rem;color:#888;">
        <div style="font-size:2.5rem;">🍉</div><div>数据加载失败</div></div>`;
    }
    if (forceNew) showUpdateToast('更新失败');
  }
}

function showUpdateToast(msg) {
  const toast = document.getElementById('updateToast');
  if (!toast) return;
  toast.textContent = msg;
  toast.style.display = 'block';
  setTimeout(() => (toast.style.display = 'none'), 1500);
}

// ========== Service Worker ==========
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// ========== 初始化 ==========
document.addEventListener('DOMContentLoaded', () => {
  // 1. 读取 URL 参数
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q') || '';
  currentQuery = q.trim();

  const searchInput = document.getElementById('searchInput');
  if (searchInput) {
    searchInput.value = currentQuery;

    // 回车搜索
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        doSearch(searchInput.value);
      }
    });

    // 输入防抖搜索（可选，想更实时就打开）
    let debounceTimer;
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        // 只有清空时才自动触发，避免输入过程中频繁加载
        if (!searchInput.value.trim()) {
          doSearch('');
        }
      }, 400);
    });
  }

  // 2. 初始加载
  if (currentQuery) {
    doSearch(currentQuery);
  } else {
    loadData();
  }

  // 3. 刷新按钮
  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      if (currentQuery) {
        // 搜索模式下刷新 = 重新搜索
        doSearch(currentQuery);
      } else {
        loadData(true);
      }
    });
  }

  // 4. 下拉刷新
  let startY = 0;
  document.addEventListener('touchstart', e => {
    startY = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener('touchend', e => {
    if (e.changedTouches[0].clientY - startY > 80 && window.scrollY < 10) {
      if (currentQuery) doSearch(currentQuery);
      else loadData(true);
    }
  }, { passive: true });
});

function updateStickyRails() {
  document.querySelectorAll('.left-rail, .right-rail').forEach(rail => {
    const h = rail.offsetHeight;
    rail.style.top = h > window.innerHeight ? `${window.innerHeight - h}px` : '0px';
  });
}
updateStickyRails();
window.addEventListener('resize', updateStickyRails);
window.addEventListener('load', updateStickyRails);
