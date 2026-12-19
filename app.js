let allEntries = [];
let filteredEntries = [];
let currentPage = 1;
const PAGE_SIZE = 20;

const STORAGE_SEEN_IDS_KEY = 'ylq_seen_entry_ids_v1';
const STORAGE_LAST_TOP_SIGNATURE_KEY = 'ylq_last_top_signature_v1';

let latestEntryIdsSet = new Set();
let showingOnlyNewPosts = false;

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
    obj._rowIndex = i; // 记录 CSV 原始行号，用于同日或无日期时让后新增的数据排在更前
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
  // 兼容 YYYY-MM-DD、YYYY/MM/DD 或带时间的格式
  const normalized = raw.replace(/\//g, '-');
  const ts = Date.parse(normalized);
  return Number.isNaN(ts) ? null : ts;
}

/**
 * Fisher-Yates 洗牌算法，每次调用都会产生新的随机顺序
 */
function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * 将最新新增或最新更新的帖子排在最顶端（已不再用于主列表排序，保留备用）
 */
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
    // 同一天或都没有有效日期时，CSV 靠后新增的行（_rowIndex 更大）视为更新，排在更前面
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

  // 首次访问时先记录当前基线，避免第一次进站全部显示为“新”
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
    const parsed = parseCSV(text);
    // 每次刷新都随机打乱顺序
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

  container.innerHTML = entries.map(entry => {
    const detailUrl = `detail.html?id=${encodeURIComponent(entry.id)}`;
    const updatedText = getUpdatedText(entry);
    const isFresh = latestEntryIdsSet.has(getEntryUniqueKey(entry));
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
        <div class="meta">
          ${(entry.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
        </div>
      </article>
    `;
  }).join('');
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
      (p === currentPage - 3 && p > 1) ||
      (p === currentPage + 3 && p < totalPages)
    ) {
      buttonsHtml += `<span class="page-ellipsis">...</span>`;
    }
  }

  buttonsHtml += `<button class="page-btn" ${currentPage === totalPages ? 'disabled' : ''} data-page="${currentPage + 1}">下一页</button>`;

  paginationEl.innerHTML = `
    <div class="pagination-controls">${buttonsHtml}</div>
    <div class="page-info">第 ${currentPage} / ${totalPages} 页 · 每页 ${PAGE_SIZE} 条 · 共 ${filteredEntries.length} 条</div>
  `;

  paginationEl.querySelectorAll('.page-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const targetPage = parseInt(btn.getAttribute('data-page'), 10);
      if (!isNaN(targetPage) && targetPage !== currentPage) {
        currentPage = targetPage;
        const url = new URL(window.location);
        url.searchParams.set('page', currentPage);
        window.history.replaceState({}, '', url);
        renderCurrentPage();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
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

  // 保持当前已打乱的顺序（不再按时间重新排序）
  filteredEntries = matched;
  currentPage = 1;
  const url = new URL(window.location);
  url.searchParams.delete('page');
  window.history.replaceState({}, '', url);
  renderCurrentPage();
}

const newPostsBannerEl = document.getElementById('newPostsBanner');
if (newPostsBannerEl) {
  newPostsBannerEl.addEventListener('click', handleNewPostsBannerClick);
  newPostsBannerEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleNewPostsBannerClick();
    }
  });
}

document.getElementById('searchInput').addEventListener('input', filterEntries);
document.getElementById('categoryFilter').addEventListener('change', filterEntries);

loadData();
