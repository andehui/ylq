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

function setNavLink(el, targetEntry, fallbackLabel) {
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
  if (titleSpan) {
    titleSpan.textContent = targetEntry.title || fallbackLabel;
  }
}

// ========== 翻译相关 ==========
const detailTranslationCache = new Map();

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
  if (detailTranslationCache.has(cacheKey)) {
    return detailTranslationCache.get(cacheKey);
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
      detailTranslationCache.set(cacheKey, translated);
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
      detailTranslationCache.set(cacheKey, result);
      return result;
    }
  } catch (e) {}

  return null;
}

async function loadDetail() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  const container = document.getElementById('detailContent');
  const titleEl = document.getElementById('pageTitle');
  const prevEl = document.getElementById('prevPost');
  const nextEl = document.getElementById('nextPost');

  setNavLink(prevEl, null);
  setNavLink(nextEl, null);

  if (!id) {
    container.innerHTML = '<div class="no-results">未指定内容 ID</div>';
    return;
  }

  try {
    const res = await fetch('data.csv');
    const text = await res.text();
    const entries = parseCSV(text);
    const currentIndex = entries.findIndex(e => String(e.id) === String(id));

    if (currentIndex === -1) {
      container.innerHTML = '<div class="no-results">未找到该条目</div>';
      titleEl.textContent = '未找到';
      return;
    }

    const entry = entries[currentIndex];
    const prevEntry = currentIndex > 0 ? entries[currentIndex - 1] : null;
    const nextEntry = currentIndex < entries.length - 1 ? entries[currentIndex + 1] : null;

    setNavLink(prevEl, prevEntry, '上一条内容');
    setNavLink(nextEl, nextEntry, '下一条内容');

    titleEl.textContent = entry.title || '无标题';
    document.title = (entry.title || '详情') + ' · 娱乐圈吃🍉🍉';

    const updatedText = getUpdatedText(entry);
    const updatedHtml = updatedText ? `<span>·</span><span>${updatedText}</span>` : '';
    const categoryHtml = entry.category ? `<span>·</span><span>${escapeHtml(entry.category)}</span>` : '';

    const targetLang = getUserTargetLang();
    const showTranslate = targetLang !== 'zh';
    const fullText = ((entry.summary || '') + '\n\n' + (entry.content || '')).trim();

    container.innerHTML = `
      <div class="meta">
        <span>${escapeHtml(entry.person || '未知人物')}</span>
        ${updatedHtml}
        ${categoryHtml}
      </div>
      <div class="summary">${escapeHtml(entry.summary)}</div>
      <div class="content">${escapeHtml(entry.content)}</div>
      ${showTranslate ? `
        <button class="translate-btn" id="detailTranslateBtn" data-text="${escapeHtml(fullText)}">
          🌐 翻译整篇
        </button>
        <div class="translation-box" id="detailTranslation" style="display:none;"></div>
      ` : ''}
      <div class="meta" style="margin-top:1.5rem;">
        ${(entry.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
      </div>
      <div class="sources">
        <strong>来源：</strong>${(entry.sources || []).map(s => escapeHtml(s)).join(' · ')}
      </div>
    `;

    if (showTranslate) {
      const btn = document.getElementById('detailTranslateBtn');
      btn?.addEventListener('click', async function() {
        const box = document.getElementById('detailTranslation');
        const text = this.dataset.text;
        if (!text || !box) return;

        if (box.dataset.translated === '1') {
          box.style.display = box.style.display === 'none' ? 'block' : 'none';
          this.textContent = box.style.display === 'none' ? '🌐 翻译整篇' : '🌐 收起翻译';
          return;
        }

        this.classList.add('loading');
        this.textContent = '翻译中...';

        const translated = await translateText(text, targetLang);

        this.classList.remove('loading');

        if (translated) {
          box.innerHTML = `
            <div class="trans-label">
              <span>Translated from Chinese</span>
              <span class="show-original" id="detailShowOriginal">显示原文</span>
            </div>
            <div style="white-space: pre-wrap;">${escapeHtml(translated)}</div>
          `;
          box.style.display = 'block';
          box.dataset.translated = '1';
          this.textContent = '🌐 收起翻译';

          document.getElementById('detailShowOriginal')?.addEventListener('click', () => {
            box.style.display = 'none';
            this.textContent = '🌐 翻译整篇';
          });
        } else {
          this.textContent = '翻译失败，请重试';
          setTimeout(() => { this.textContent = '🌐 翻译整篇'; }, 2000);
        }
      });
    }
  } catch (e) {
    container.innerHTML = '<div class="no-results">数据加载失败</div>';
  }
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

loadDetail();