function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function getUpdatedText(entry) {
  const raw = (entry.updated || entry.update || entry.updated_at || entry.date || '').trim();
  return raw ? `更新 ${escapeHtml(raw)}` : '';
}

function setNavLink(el, targetEntry) {
  if (!el) return;
  const titleSpan = el.querySelector('.nav-title');
  if (!targetEntry) {
    el.classList.add('disabled');
    el.setAttribute('href', 'javascript:void(0)');
    if (titleSpan) titleSpan.textContent = '没有更多了';
    return;
  }
  el.classList.remove('disabled');
  el.setAttribute('href', `detail.html?id=${encodeURIComponent(targetEntry.id)}`);
  if (titleSpan) titleSpan.textContent = (targetEntry.title || '').slice(0, 30);
}

function renderDetail(entry) {
  const container = document.getElementById('detailContent');
  const titleEl = document.getElementById('pageTitle');

  titleEl.textContent = entry.title || '无标题';
  document.title = (entry.title || '详情') + ' · 娱乐圈吃🍉🍉';

  const updatedText = getUpdatedText(entry);
  const updatedHtml = updatedText ? `<span>·</span><span>${updatedText}</span>` : '';
  const categoryHtml = entry.category ? `<span>·</span><span>${escapeHtml(entry.category)}</span>` : '';

  container.innerHTML = `
    <div class="detail-meta">
      <span>${escapeHtml(entry.person || '')}</span>
      ${categoryHtml}
      ${updatedHtml}
    </div>
    <div class="detail-summary">${escapeHtml(entry.summary || '')}</div>
    <div class="detail-content">${escapeHtml(entry.content || '').replace(/\n/g, '<br>')}</div>
    <div class="detail-tags">
      ${(entry.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
    </div>
  `;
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
  return records.slice(1).map(r => {
    if (r.length < headers.length) return null;
    const obj = {};
    headers.forEach((h, idx) => obj[h] = (r[idx] || '').trim());
    obj.sources = obj.sources ? obj.sources.split('|').map(s => s.trim()).filter(Boolean) : [];
    obj.tags = obj.tags ? obj.tags.split('|').map(s => s.trim()).filter(Boolean) : [];
    return obj;
  }).filter(Boolean);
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

  // 优先从缓存读取，秒开
  try {
    const cache = JSON.parse(localStorage.getItem('ylq_detail_cache') || '{}');
    if (cache[id]) {
      renderDetail(cache[id]);
      return; // 有缓存直接返回，不再等待网络
    }
  } catch (e) {}

  // 缓存没有才去请求
  titleEl.textContent = '加载中...';
  container.innerHTML = '<div class="no-results">正在加载...</div>';

  try {
    const res = await fetch('data.csv');
    const text = await res.text();
    const entries = parseCSV(text);
    const entry = entries.find(e => String(e.id) === String(id));

    if (!entry) {
      container.innerHTML = '<div class="no-results">未找到该条目</div>';
      titleEl.textContent = '未找到';
      return;
    }

    // 顺便把这条写入缓存
    try {
      const cache = JSON.parse(localStorage.getItem('ylq_detail_cache') || '{}');
      cache[String(entry.id)] = entry;
      localStorage.setItem('ylq_detail_cache', JSON.stringify(cache));
    } catch (e) {}

    renderDetail(entry);
  } catch (e) {
    container.innerHTML = '<div class="no-results">加载失败，请检查网络</div>';
  }
}

loadDetail();