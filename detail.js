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

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPrevNext(entries, currentIndex) {
  const navEl = document.getElementById('prevNextNav');
  if (!navEl || !Array.isArray(entries) || currentIndex < 0) return;

  const prevEntry = currentIndex > 0 ? entries[currentIndex - 1] : null;
  const nextEntry = currentIndex < entries.length - 1 ? entries[currentIndex + 1] : null;

  const prevHtml = prevEntry
    ? `<a class="prev-next-card prev" href="detail.html?id=${encodeURIComponent(prevEntry.id)}">
         <span class="prev-next-label">← 上一条</span>
         <span class="prev-next-title">${escapeHtml(prevEntry.title)}</span>
       </a>`
    : `<div class="prev-next-card prev disabled">
         <span class="prev-next-label">← 上一条</span>
         <span class="prev-next-empty">没有更多了</span>
       </div>`;

  const nextHtml = nextEntry
    ? `<a class="prev-next-card next" href="detail.html?id=${encodeURIComponent(nextEntry.id)}">
         <span class="prev-next-label">下一条 →</span>
         <span class="prev-next-title">${escapeHtml(nextEntry.title)}</span>
       </a>`
    : `<div class="prev-next-card next disabled">
         <span class="prev-next-label">下一条 →</span>
         <span class="prev-next-empty">没有更多了</span>
       </div>`;

  navEl.innerHTML = `${prevHtml}${nextHtml}`;
}

async function loadDetail() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  const container = document.getElementById('detailContent');
  const titleEl = document.getElementById('pageTitle');
  const navEl = document.getElementById('prevNextNav');

  if (!container) return;

  if (!id) {
    container.innerHTML = '<div class="detail-empty">未指定内容 ID</div>';
    if (navEl) navEl.innerHTML = '';
    return;
  }

  try {
    const res = await fetch('data.csv', { cache: 'no-store' });
    if (!res.ok) throw new Error('Network response was not ok');
    const text = await res.text();
    const entries = parseCSV(text);
    const currentIndex = entries.findIndex(e => String(e.id) === String(id));
    const entry = currentIndex !== -1 ? entries[currentIndex] : null;

    if (!entry) {
      container.innerHTML = '<div class="detail-empty">未找到该条目</div>';
      if (titleEl) titleEl.textContent = '未找到';
      if (navEl) navEl.innerHTML = '';
      return;
    }

    if (titleEl) titleEl.textContent = entry.title || '';
    document.title = `${entry.title || '详情'} · 娱乐圈吃🍉🍉`;

    const metaParts = [entry.person, entry.date, entry.category]
      .filter(Boolean)
      .map(item => escapeHtml(item))
      .join(' · ');

    const tagsHtml = Array.isArray(entry.tags) && entry.tags.length
      ? `<div class="detail-tags">${entry.tags.map(t => `<span class="detail-tag">${escapeHtml(t)}</span>`).join('')}</div>`
      : '';

    const sourcesHtml = Array.isArray(entry.sources) && entry.sources.length
      ? `<div class="detail-sources">来源：${entry.sources.map(s => escapeHtml(s)).join(' · ')}</div>`
      : '';

    container.innerHTML = `
      ${metaParts ? `<div class="detail-meta">${metaParts}</div>` : ''}
      ${entry.summary ? `<div class="detail-summary">${escapeHtml(entry.summary)}</div>` : ''}
      ${entry.content ? `<div class="detail-body">${escapeHtml(entry.content).replace(/\n/g, '<br>')}</div>` : ''}
      ${tagsHtml}
      ${sourcesHtml}
    `;

    renderPrevNext(entries, currentIndex);
  } catch (e) {
    container.innerHTML = '<div class="detail-error">数据加载失败</div>';
    if (navEl) navEl.innerHTML = '';
  }
}

loadDetail();
