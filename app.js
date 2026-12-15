let allEntries = [];

function parseCSV(text) {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map(h => h.trim());
  const result = [];

  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const row = parseCSVLine(lines[i]);
    if (row.length < headers.length) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx] || '';
    });
    obj.sources = obj.sources ? obj.sources.split('|').map(s => s.trim()).filter(Boolean) : [];
    obj.tags = obj.tags ? obj.tags.split('|').map(s => s.trim()).filter(Boolean) : [];
    result.push(obj);
  }
  return result;
}

function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += c;
    }
  }
  result.push(current);
  return result;
}

async function loadData() {
  try {
    const res = await fetch('data.csv');
    const text = await res.text();
    allEntries = parseCSV(text);
    renderEntries(allEntries);
  } catch (e) {
    document.getElementById('entriesContainer').innerHTML =
      '<div class="no-results">数据加载失败，请检查 data.csv 文件</div>';
  }
}

function renderEntries(entries) {
  const container = document.getElementById('entriesContainer');
  if (!entries.length) {
    container.innerHTML = '<div class="no-results">没有找到匹配的内容</div>';
    return;
  }

  container.innerHTML = entries.map(entry => {
    const detailUrl = `detail.html?id=${encodeURIComponent(entry.id)}`;
    return `
      <article class="entry" data-id="${entry.id}">
        <div class="entry-header">
          <h2 class="entry-title">
            <a href="${detailUrl}">${escapeHtml(entry.title)}</a>
          </h2>
        </div>
        <div class="meta">
          <span>${escapeHtml(entry.person)}</span>
          <span>·</span>
          <span>${entry.date}</span>
          <span>·</span>
          <span>更新 ${entry.updated}</span>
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

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function filterEntries() {
  const query = document.getElementById('searchInput').value.toLowerCase().trim();
  const category = document.getElementById('categoryFilter').value;

  const filtered = allEntries.filter(entry => {
    const matchesQuery = !query ||
      (entry.title || '').toLowerCase().includes(query) ||
      (entry.person || '').toLowerCase().includes(query) ||
      (entry.summary || '').toLowerCase().includes(query) ||
      (entry.content || '').toLowerCase().includes(query) ||
      (entry.tags || []).some(t => t.toLowerCase().includes(query));

    const matchesCategory = !category || entry.category === category;

    return matchesQuery && matchesCategory;
  });

  filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
  renderEntries(filtered);
}

document.getElementById('searchInput').addEventListener('input', filterEntries);
document.getElementById('categoryFilter').addEventListener('change', filterEntries);

loadData();