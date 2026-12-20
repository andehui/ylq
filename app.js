let allEntries = [];
let filteredEntries = [];
let currentPage = 1;
const PAGE_SIZE = 20;

const STORAGE_SEEN_IDS_KEY = 'ylq_seen_entry_ids_v1';
const STORAGE_LAST_TOP_SIGNATURE_KEY = 'ylq_last_top_signature_v1';
const STORAGE_CSV_KEY = 'ylq_data_csv_v1';

let latestEntryIdsSet = new Set();
let showingOnlyNewPosts = false;

// ========== 翻译相关 ==========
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
  if (translationCache.has(cacheKey)) {
    return translationCache.get(cacheKey);
  }

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url);
    const data = await res.json();

    let translated = '';
    if (Array.isArray(data) && Array.isArray(data[0])) {
      translated = data[0].map(item => item[0]).join('');
    }

    if (translated) {
      translationCache.set(cacheKey, translated);
      return translated;
    }
  } catch (e) {
    console.warn('Google translate failed:', e);
  }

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
  let row = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const c = cleanText[i];
    if (c === '"') {
      if (inQuotes && cleanText[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      row.push(current);
      current = '';
    } else if ((c === '\n' || c === '\r') && !inQuotes) {
      if (c === '\r' && cleanText[i + 1] === '\n') i++;
      row.push(current);
      if (row.some(cell => cell.trim() !== '')) {
        records.push(row);
      }
      row = [];
      current = '';
    } else {
      current += c;
    }
  }
  if (current !== '' || row.length > 0) {
    row.push(current);
    if (row.some(cell => cell.trim() !== '')) {
      records.push(row);
    }
  }

  if (records.length < 2) return [];
  const headers = records[0].map(h => h.trim());
  const result = [];

  for (let i = 1; i < records.length; i++) {
    const r = records[i];
    if (r.length < headers.length) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = (r[idx] || '').trim();
    });
    obj._rowIndex = i;
    obj.sources = obj.sources ? obj.sources.split('|').map(s => s.trim()).filter(Boolean) : [];
    obj.tags = obj.tags ? obj.tags.split('|').map(s => s.trim()).filter(Boolean) : [];
    result.push(obj);
  }
  return result;
}

function getRawDateValue(entry) {
  return (
    entry.updated ||
    entry.update ||
    entry.updated_at ||
    entry.date ||
    ''
  ).trim();
}

function getUpdatedText(entry) {
  const rawUpdated = getRawDateValue(entry);
  return rawUpdated ? `更新 ${escapeHtml(rawUpdated)}` : '';
}

function parseEntryTimestamp(entry) {
  const raw = getRawDateValue(entry);
  if (!raw) return null;
  const normalized = raw.replace(/\//g, '-');
  const ts = Date.parse(normalized);
  return Number.isNaN(ts) ? null : ts;
}

function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sortEntriesNewestFirst(entries) {
  return [...entries].sort((a, b) => {
    const tsA = parseEntryTimestamp(a);
    const tsB = parseEntryTimestamp(b);

    if (tsA !== null && tsB !== null && tsA !== tsB) {
      return tsB - tsA;
    }
    if (tsA !== null && tsB === null) {
      return -1;
    }
    if (tsA === null && tsB !== null) {
      return 1;
    }
    return (b._rowIndex || 0) - (a._rowIndex || 0);
  });
}

function getEntryUniqueKey(entry) {
  const idPart = String(entry.id || '').trim();
  const datePart = getRawDateValue(entry);
  return idPart ? `${idPart}__${datePart}` : `row_${entry._rowIndex}__${datePart}`;
}

function getSeenKeys() {
  try {
    const raw = localStorage.getItem(STORAGE_SEEN_IDS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

function saveSeenKeys(entries) {
  try {
    const keys = entries.map(getEntryUniqueKey);
    localStorage.setItem(STORAGE_SEEN_IDS_KEY, JSON.stringify(keys));
    if (entries.length > 0) {
      localStorage.setItem(STORAGE_LAST_TOP_SIGNATURE_KEY, getEntryUniqueKey(entries[0]));
    }
  } catch (e) {}
}

function detectAndRenderNewPostsBanner() {
  const banner = document.getElementById('newPostsBanner');
  if (!banner) return;

  if (!allEntries.length) {
    banner.style.display = 'none';
    return;
  }

  const seenKeys = getSeenKeys();

  if (seenKeys.size === 0) {
    saveSeenKeys(allEntries);
    banner.style.display = 'none';
    return;
  }

  const newItems = allEntries.filter(entry => !seenKeys.has(getEntryUniqueKey(entry)));
  latestEntryIdsSet = new Set(newItems.map(item => getEntryUniqueKey(item)));

  if (showingOnlyNewPosts) {
    renderNewPostsBannerState(newItems.length, true);
    return;
  }

  if (newItems.length > 0) {
    renderNewPostsBannerState(newItems.length, false);
  } else {
    banner.style.display = 'none';
  }
}

function renderNewPostsBannerState(count, isFilteredToNew) {
  const banner = document.getElementById('newPostsBanner');
  if (!banner) return;

  banner.style.display = 'flex';
  if (isFilteredToNew) {
    banner.classList.add('active-filter');
    banner.innerHTML = `
      <span class="new-posts-text">正在查看最新更新的帖子 · 点击返回全部时间线</span>
      <span class="new-posts-action">显示全部</span>
    `;
  } else {
    banner.classList.remove('active-filter');
    banner.innerHTML = `
      <span class="new-posts-dot"></span>
      <span class="new-posts-text">有 <strong>${count}</strong> 条最新帖子已更新</span>
      <span class="new-posts-action">显示更多新帖子</span>
    `;
  }
}

function handleNewPostsBannerClick() {
  const seenKeys = getSeenKeys();
  const newItems = allEntries.filter(entry => !seenKeys.has(getEntryUniqueKey(entry)));

  if (!showingOnlyNewPosts) {
    showingOnlyNewPosts = true;
    document.getElementById('searchInput').value = '';
    document.getElementById('categoryFilter').value = '';

    filteredEntries = newItems.length > 0 ? [...newItems] : [...allEntries];
    currentPage = 1;
    saveSeenKeys(allEntries);
    renderNewPostsBannerState(newItems.length, true);
    renderCurrentPage();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else {
    showingOnlyNewPosts = false;
    latestEntryIdsSet.clear();
    filteredEntries = [...allEntries];
    currentPage = 1;
    bannerHideOrReset();
    renderCurrentPage();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function bannerHideOrReset() {
  const banner = document.getElementById('newPostsBanner');
  if (banner) {
    banner.classList.remove('active-filter');
    banner.style.display = 'none';
  }
}

async function loadData() {
  try {
    const res = await fetch('data.csv', { cache: 'no-store' });
    const text = await res.text();
    
    try {
      sessionStorage.setItem(STORAGE_CSV_KEY, text);
    } catch (e) {}

    const parsed = parseCSV(text);
    allEntries = shuffleArray(parsed);
    filteredEntries = [...allEntries];

    detectAndRenderNewPostsBanner();

    const params = new URLSearchParams(window.location.search);
    const pageParam = parseInt(params.get('page'), 10);
    currentPage = (!isNaN(pageParam) && pageParam > 0) ? pageParam : 1;
    renderCurrentPage();
  } catch (e) {
    document.getElementById('entriesContainer').innerHTML =
      '<div class="no-results">数据加载失败，请检查 data.csv 文件</div>';
  }
}

function renderCurrentPage() {
  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;
  if (currentPage < 1) currentPage = 1;

  const startIdx = (currentPage - 1) * PAGE_SIZE;
  const pageItems = filteredEntries.slice(startIdx, startIdx + PAGE_SIZE);

  renderEntries(pageItems);
  renderPagination(totalPages);
}

function renderEntries(entries) {
  const container = document.getElementById('entriesContainer');
  if (!entries.length) {
    container.innerHTML = '<div class="no-results">没有找到匹配的内容</div>';
    return;
  }

  const targetLang = getUserTargetLang();
  const showTranslate = targetLang !== 'zh';

  container.innerHTML = entries.map(entry => {
    const detailUrl = `detail.html?id=${encodeURIComponent(entry.id)}`;
    const updatedText = getUpdatedText(entry);
    const isFresh = latestEntryIdsSet.has(getEntryUniqueKey(entry));

    const translateBtn = showTranslate ? `
      <button class="translate-btn" data-id="${escapeHtml(entry.id)}" data-text="${escapeHtml(entry.summary || '')}">
        🌐 翻译
      </button>
      <div class="translation-box" id="trans-${escapeHtml(entry.id)}" style="display:none;"></div>
    ` : '';

    return `
      <article class="entry ${isFresh ? 'entry-new' : ''}" data-id="${escapeHtml(entry.id)}">
        <div class="entry-header">
          <h2 class="entry-title">
            ${isFresh ? '<span class="new-badge">最新</span>' : ''}
            <a href="${detailUrl}">${escapeHtml(entry.title)}</a>
          </h2>
        </div>
        <div class="meta">
          <span>${escapeHtml(entry.person)}</span>
          ${updatedText ? `<span>·</span><span>${updatedText}</span>` : ''}
        </div>
        <div class="summary">
          <a href="${detailUrl}" class="summary-link">
            ${escapeHtml(entry.summary)} <span class="read-more-tip">[查看详情 →]</span>
          </a>
        </div>
        ${translateBtn}
        <div class="meta">
          ${(entry.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
        </div>
      </article>
    `;
  }).join('');

  if (showTranslate) {
    container.querySelectorAll('.translate-btn').forEach(btn => {
      btn.addEventListener('click', handleTranslateClick);
    });
  }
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

  const targetLang = getUserTargetLang();
  const translated = await translateText(text, targetLang);

  btn.classList.remove('loading');

  if (translated) {
    box.innerHTML = `
      <div class="trans-label">
        <span>Translated from Chinese</span>
        <span class="show-original" data-id="${id}">显示原文</span>
      </div>
      <div>${escapeHtml(translated)}</div>
    `;
    box.style.display = 'block';
    box.dataset.translated = '1';
    btn.textContent = '🌐 收起翻译';

    box.querySelector('.show-original')?.addEventListener('click', () => {
      box.style.display = 'none';
      btn.textContent = '🌐 翻译';
    });
  } else {
    btn.textContent = '翻译失败，请重试';
    setTimeout(() => { btn.textContent = '🌐 翻译'; }, 2000);
  }
}

function renderPagination(totalPages) {
  const paginationEl = document.getElementById('paginationContainer');
  if (!filteredEntries.length || totalPages <= 1) {
    paginationEl.innerHTML = filteredEntries.length
      ? `<div class="page-info">共 ${filteredEntries.length} 条记录</div>`
      : '';
    return;
  }

  let buttonsHtml = '';

  buttonsHtml += `<button class="page-btn" ${currentPage === 1 ? 'disabled' : ''} data-page="${currentPage - 1}">上一页</button>`;

  for (let p = 1; p <= totalPages; p++) {
    if (
      p === 1 ||
      p === totalPages ||
      (p >= currentPage - 2 && p <= currentPage + 2)
    ) {
      buttonsHtml += `<button class="page-btn ${p === currentPage ? 'active' : ''}" data-page="${p}">${p}</button>`;
    } else if (
      (p === currentPage - 3 && currentPage > 4) ||
      (p === currentPage + 3 && currentPage < totalPages - 3)
    ) {
      buttonsHtml += `<span class="page-ellipsis">...</span>`;
    }
  }

  buttonsHtml += `<button class="page-btn" ${currentPage === totalPages ? 'disabled' : ''} data-page="${currentPage + 1}">下一页</button>`;

  paginationEl.innerHTML = `
    <div class="page-info">第 ${currentPage} / ${totalPages} 页 · 共 ${filteredEntries.length} 条</div>
    <div class="page-buttons">${buttonsHtml}</div>
  `;

  paginationEl.querySelectorAll('.page-btn[data-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      const page = parseInt(btn.dataset.page, 10);
      if (page && page !== currentPage) {
        currentPage = page;
        const url = new URL(window.location);
        if (page > 1) {
          url.searchParams.set('page', page);
        } else {
          url.searchParams.delete('page');
        }
        window.history.pushState({}, '', url);
        renderCurrentPage();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });
}

function filterEntries() {
  showingOnlyNewPosts = false;
  const query = document.getElementById('searchInput').value.toLowerCase().trim();
  const category = document.getElementById('categoryFilter').value;

  const matched = allEntries.filter(entry => {
    const matchesQuery = !query ||
      (entry.title || '').toLowerCase().includes(query) ||
      (entry.person || '').toLowerCase().includes(query) ||
      (entry.summary || '').toLowerCase().includes(query) ||
      (entry.content || '').toLowerCase().includes(query) ||
      (entry.tags || []).some(t => t.toLowerCase().includes(query));

    const matchesCategory = !category || entry.category === category;

    return matchesQuery && matchesCategory;
  });

  filteredEntries = matched;
  currentPage = 1;
  const url = new URL(window.location);
  url.searchParams.delete('page');
  window.history.replaceState({}, '', url);
  renderCurrentPage();
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initPullToRefresh() {
  const indicator = document.getElementById('pullRefreshIndicator');
  if (!indicator) return;

  let startY = 0;
  let isPulling = false;
  let pullDistance = 0;
  const threshold = 80;

  document.addEventListener('touchstart', (e) => {
    if (window.scrollY <= 5) {
      startY = e.touches[0].clientY;
      isPulling = true;
    } else {
      isPulling = false;
    }
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!isPulling) return;
    const currentY = e.touches[0].clientY;
    pullDistance = Math.max(0, currentY - startY);

    if (pullDistance > 0) {
      indicator.classList.add('visible');
      indicator.style.transform = `translateY(${Math.min(pullDistance * 0.4, 60)}px)`;
      indicator.querySelector('.pull-text').textContent = pullDistance > threshold ? '松开刷新' : '下拉刷新';
    }
  }, { passive: true });

  document.addEventListener('touchend', async () => {
    if (!isPulling) return;
    isPulling = false;

    if (pullDistance > threshold) {
      indicator.querySelector('.pull-text').textContent = '刷新中...';
      await loadData();
    }

    indicator.classList.remove('visible');
    indicator.style.transform = '';
    pullDistance = 0;
  });
}

document.addEventListener('DOMContentLoaded', () => {
  loadData();

  const searchInput = document.getElementById('searchInput');
  const categoryFilter = document.getElementById('categoryFilter');
  const newPostsBanner = document.getElementById('newPostsBanner');

  if (searchInput) {
    searchInput.addEventListener('input', filterEntries);
  }
  if (categoryFilter) {
    categoryFilter.addEventListener('change', filterEntries);
  }
  if (newPostsBanner) {
    newPostsBanner.addEventListener('click', handleNewPostsBannerClick);
  }

  initPullToRefresh();
});