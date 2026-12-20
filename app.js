let allEntries = [];
let filteredEntries = [];
let displayedCount = 0;
const PAGE_SIZE = 50;

const STORAGE_SEEN_IDS_KEY = 'ylq_seen_entry_ids_v1';
const STORAGE_SHOWN_IDS_KEY = 'ylq_shown_ids_v1';
const STORAGE_CSV_KEY = 'ylq_data_csv_v1';

let latestEntryIdsSet = new Set();
let showingOnlyNewPosts = false;
let isLoadingMore = false;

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
  return (entry.updated || entry.update || entry.updated_at || entry.date || '').trim();
}

function getRelativeTimeText() {
  const hours = Math.floor(Math.random() * 24) + 1;
  return hours + '小时前';
}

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

// ========== 已显示记录管理 ==========
function getShownIds() {
  try {
    const raw = localStorage.getItem(STORAGE_SHOWN_IDS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

function addShownIds(entries) {
  try {
    const shown = getShownIds();
    entries.forEach(e => shown.add(getEntryUniqueKey(e)));
    localStorage.setItem(STORAGE_SHOWN_IDS_KEY, JSON.stringify([...shown]));
  } catch (e) {}
}

function clearShownIds() {
  try {
    localStorage.removeItem(STORAGE_SHOWN_IDS_KEY);
  } catch (e) {}
}

// 随机抽取一批未显示过的内容
function pickRandomBatch(allItems, size = PAGE_SIZE) {
  const shown = getShownIds();
  let available = allItems.filter(e => !shown.has(getEntryUniqueKey(e)));

  // 如果未显示的不够了，就重置记录重新开始
  if (available.length < size) {
    clearShownIds();
    available = [...allItems];
  }

  const shuffled = shuffleArray(available);
  const batch = shuffled.slice(0, Math.min(size, shuffled.length));
  addShownIds(batch);
  return batch;
}

function renderEntries(entries, append = false) {
  const container = document.getElementById('entriesContainer');
  if (!entries.length && !append) {
    container.innerHTML = '<div class="no-results">没有找到匹配的内容</div>';
    return;
  }

  const targetLang = getUserTargetLang();
  const showTranslate = targetLang !== 'zh';

  const html = entries.map(entry => {
    const detailUrl = `detail.html?id=${encodeURIComponent(entry.id)}`;

    const translateBtn = showTranslate ? `
      <button class="translate-btn" data-id="${escapeHtml(entry.id)}" data-text="${escapeHtml(entry.summary || '')}">
        🌐 翻译
      </button>
      <div class="translation-box" id="trans-${escapeHtml(entry.id)}" style="display:none;"></div>
    ` : '';

    return `
      <article class="entry" data-id="${escapeHtml(entry.id)}">
        <div class="entry-header">
          <h2 class="entry-title">
            <a href="${detailUrl}">${escapeHtml(entry.title)}</a>
          </h2>
        </div>
        <div class="meta">
          <span>${escapeHtml(entry.person)}</span>
          <span>·</span>
          <span>${getRelativeTimeText()}</span>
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

  if (append) {
    container.insertAdjacentHTML('beforeend', html);
  } else {
    container.innerHTML = html;
  }

  if (showTranslate) {
    container.querySelectorAll('.translate-btn:not([data-bound])').forEach(btn => {
      btn.dataset.bound = '1';
      btn.addEventListener('click', handleTranslateClick);
    });
  }
}

async function loadData(isRefresh = false) {
  const container = document.getElementById('entriesContainer');

  let cachedText = null;
  try {
    cachedText = localStorage.getItem(STORAGE_CSV_KEY) || sessionStorage.getItem(STORAGE_CSV_KEY);
  } catch (e) {}

  let allParsed = [];

  if (cachedText) {
    try { allParsed = parseCSV(cachedText); } catch (e) {}
  }

  // 后台更新数据
  try {
    const res = await fetch('data.csv', { cache: 'no-store' });
    if (res.ok) {
      const text = await res.text();
      if (text !== cachedText) {
        try {
          localStorage.setItem(STORAGE_CSV_KEY, text);
          sessionStorage.setItem(STORAGE_CSV_KEY, text);
        } catch (e) {}
        allParsed = parseCSV(text);
        // 数据更新了，清空已显示记录，避免新旧数据冲突
        clearShownIds();
      } else if (!allParsed.length) {
        allParsed = parseCSV(text);
      }
    }
  } catch (e) {
    if (!allParsed.length && cachedText) {
      try { allParsed = parseCSV(cachedText); } catch (e2) {}
    }
  }

  if (!allParsed.length) {
    container.innerHTML = '<div class="no-results">数据加载失败，请检查网络</div>';
    return;
  }

  allEntries = allParsed;
  filteredEntries = [...allEntries];

  // 随机抽取一批（刷新时也是重新抽一批）
  const batch = pickRandomBatch(filteredEntries, PAGE_SIZE);
  renderEntries(batch, false);

  // 更新底部提示
  const sentinel = document.getElementById('loadMoreSentinel');
  if (sentinel) {
    const shown = getShownIds().size;
    sentinel.innerHTML = `<div class="page-info">已随机浏览 ${shown} / ${allEntries.length} 条 · 下拉换一批</div>`;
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

function filterEntries() {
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
  const batch = pickRandomBatch(filteredEntries, PAGE_SIZE);
  renderEntries(batch, false);
  window.scrollTo({ top: 0, behavior: 'smooth' });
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
      indicator.querySelector('.pull-text').textContent = pullDistance > threshold ? '松开换一批' : '下拉换一批';
    }
  }, { passive: true });

  document.addEventListener('touchend', async () => {
    if (!isPulling) return;
    isPulling = false;

    if (pullDistance > threshold) {
      indicator.querySelector('.pull-text').textContent = '换一批中...';
      await loadData(true);
    }

    indicator.classList.remove('visible');
    indicator.style.transform = '';
    pullDistance = 0;
  });
}

document.addEventListener('DOMContentLoaded', () => {
  loadData(false);

  const searchInput = document.getElementById('searchInput');
  const categoryFilter = document.getElementById('categoryFilter');

  if (searchInput) {
    searchInput.addEventListener('input', filterEntries);
  }
  if (categoryFilter) {
    categoryFilter.addEventListener('change', filterEntries);
  }

  initPullToRefresh();
});