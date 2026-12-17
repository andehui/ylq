let allEntries = [];
let filteredEntries = [];
let currentPage = 1;
const PAGE_SIZE = 20;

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
    obj.sources = obj.sources ? obj.sources.split('|').map(s => s.trim()).filter(Boolean) : [];
    obj.tags = obj.tags ? obj.tags.split('|').map(s => s.trim()).filter(Boolean) : [];
    result.push(obj);
  }
  return result;
}

function getUpdatedText(entry) {
  const rawUpdated = (
    entry.updated ||
    entry.update ||
    entry.updated_at ||
    entry.date ||
    ''
  ).trim();
  return rawUpdated ? `更新 ${escapeHtml(rawUpdated)}` : '';
}

async function loadData() {
  try {
    const res = await fetch('data.csv');
    const text = await res.text();
    allEntries = parseCSV(text);
    filteredEntries = [...allEntries];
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
    return `
      <article class="entry" data-id="${escapeHtml(entry.id)}">
        <div class="entry-header">
          <h2 class="entry-title">
            <a href="${detailUrl}">${escapeHtml(entry.title)}</a>
          </h2>
        </div>
        <div class="meta">
          <span>${escapeHtml(entry.person)}</span>
          ${entry.date ? `<span>·</span><span>${escapeHtml(entry.date)}</span>` : ''}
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
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function filterEntries() {
  const query = document.getElementById('searchInput').value.toLowerCase().trim();
  const category = document.getElementById('categoryFilter').value;

  filteredEntries = allEntries.filter(entry => {
    const matchesQuery = !query ||
      (entry.title || '').toLowerCase().includes(query) ||
      (entry.person || '').toLowerCase().includes(query) ||
      (entry.summary || '').toLowerCase().includes(query) ||
      (entry.content || '').toLowerCase().includes(query) ||
      (entry.tags || []).some(t => t.toLowerCase().includes(query));

    const matchesCategory = !category || entry.category === category;

    return matchesQuery && matchesCategory;
  });

  filteredEntries.sort((a, b) => new Date(b.date) - new Date(a.date));
  currentPage = 1;
  const url = new URL(window.location);
  url.searchParams.delete('page');
  window.history.replaceState({}, '', url);
  renderCurrentPage();
}

document.getElementById('searchInput').addEventListener('input', filterEntries);
document.getElementById('categoryFilter').addEventListener('change', filterEntries);

loadData();
