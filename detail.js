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
    if (!r[0] || !r[0].trim()) continue;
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

function renderPrevNextNav(entries, currentId) {
  const prevBtn = document.getElementById('prevPost');
  const nextBtn = document.getElementById('nextPost');
  if (!prevBtn || !nextBtn || !Array.isArray(entries)) return;

  const currentIndex = entries.findIndex(e => String(e.id) === String(currentId));
  if (currentIndex === -1) return;

  const prevEntry = currentIndex > 0 ? entries[currentIndex - 1] : null;
  const nextEntry = currentIndex < entries.length - 1 ? entries[currentIndex + 1] : null;

  const prevTitleEl = prevBtn.querySelector('.nav-title');
  const nextTitleEl = nextBtn.querySelector('.nav-title');

  if (prevEntry) {
    prevBtn.href = `detail.html?id=${encodeURIComponent(prevEntry.id)}`;
    prevTitleEl.textContent = prevEntry.title || '查看上一条';
    prevBtn.classList.remove('disabled');
  } else {
    prevBtn.href = 'javascript:void(0)';
    prevTitleEl.textContent = '已经是第一条了';
    prevBtn.classList.add('disabled');
  }

  if (nextEntry) {
    nextBtn.href = `detail.html?id=${encodeURIComponent(nextEntry.id)}`;
    nextTitleEl.textContent = nextEntry.title || '查看下一条';
    nextBtn.classList.remove('disabled');
  } else {
    nextBtn.href = 'javascript:void(0)';
    nextTitleEl.textContent = '已经是最后一条了';
    nextBtn.classList.add('disabled');
  }
}

async function loadDetail() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  const container = document.getElementById('detailContent');
  const titleEl = document.getElementById('pageTitle');

  if (!id) {
    container.innerHTML = '<div class="no-results">未指定内容 ID</div>';
    return;
  }

  try {
    const res = await fetch('data.csv');
    const text = await res.text();
    const entries = parseCSV(text);
    const currentIndex = entries.findIndex(e => String(e.id) === String(id));
    const entry = currentIndex !== -1 ? entries[currentIndex] : null;

    if (!entry) {
      container.innerHTML = '<div class="no-results">未找到该条目</div>';
      titleEl.textContent = '未找到';
      return;
    }

    titleEl.textContent = entry.title;
    document.title = entry.title + ' · 娱乐圈吃🍉🍉';

    container.innerHTML = `
      <div class="meta">
        <span>${escapeHtml(entry.person)}</span>
        <span>·</span>
        <span>${escapeHtml(entry.date)}</span>
        ${entry.updated ? `<span>·</span><span>更新 ${escapeHtml(entry.updated)}</span>` : ''}
        <span>·</span>
        <span>${escapeHtml(entry.category)}</span>
      </div>
      <div class="summary">${escapeHtml(entry.summary)}</div>
      <div class="content">${escapeHtml(entry.content)}</div>
      <div class="meta" style="margin-top:1.5rem;">
        ${(entry.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
      </div>
      <div class="sources">
        <strong>来源：</strong>${(entry.sources || []).map(s => escapeHtml(s)).join(' · ')}
      </div>
    `;

    renderPrevNextNav(entries, id);
  } catch (e) {
    container.innerHTML = '<div class="no-results">数据加载失败</div>';
  }
}

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

loadDetail();
