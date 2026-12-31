// ========== 优化版 detail.js（最终版） ==========
// 使用 IndexedDB 优先读取
// 系统默认语言翻译
// 点击翻译会同时翻译「摘要 + 正文」
// 大段落自动加间距（对齐推特正文风格）

const DB_NAME = 'ylq_db';
const DB_VERSION = 1;
const STORE_DETAIL = 'details';
const BATCH_COUNT = 31;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_DETAIL)) {
        db.createObjectStore(STORE_DETAIL, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbGetDetail(id) {
  try {
    const db = await openDB();
    return new Promise(resolve => {
      const tx = db.transaction(STORE_DETAIL, 'readonly');
      const req = tx.objectStore(STORE_DETAIL).get(String(id));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}

async function idbPutDetails(entries) {
  if (!entries?.length) return;
  try {
    const db = await openDB();
    return new Promise(resolve => {
      const tx = db.transaction(STORE_DETAIL, 'readwrite');
      const store = tx.objectStore(STORE_DETAIL);
      entries.forEach(e => { if (e?.id) store.put({ ...e, id: String(e.id) }); });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 把正文按空行拆成段落，大段落之间自动留空（对齐推特） */
function formatContent(text) {
  if (!text) return '';
  return escapeHtml(text)
    .split(/\n\s*\n+/)
    .map(p => {
      const inner = p.replace(/\n/g, '<br>');
      return `<p>${inner}</p>`;
    })
    .join('');
}

function getUpdatedText(entry) {
  const raw = (entry.updated || entry.date || '').trim();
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
  if (titleSpan) titleSpan.textContent = (targetEntry.title || targetEntry.person || '无标题').slice(0, 30);
}

function renderDetail(entry) {
  const container = document.getElementById('detailContent');
  const titleEl = document.getElementById('pageTitle');
  const prevEl = document.getElementById('prevPost');
  const nextEl = document.getElementById('nextPost');

  if (titleEl) { titleEl.textContent = ''; titleEl.style.display = 'none'; }
  document.title = (entry.person || '详情') + ' · 娱乐圈吃瓜';

  const updatedHtml = getUpdatedText(entry) ? `<span>·</span><span>${getUpdatedText(entry)}</span>` : '';
  const categoryHtml = entry.category ? `<span>·</span><span>${escapeHtml(entry.category)}</span>` : '';
  const publishHtml = entry.date ? `<div class="detail-publish">发布时间：${escapeHtml(entry.date)}</div>` : '';

  // 把摘要和正文都放进 data-text，方便一起翻译
  const fullText = (entry.summary || '') + '\n\n' + (entry.content || '');

  container.innerHTML = `
    <div class="detail-meta">
      <span>${escapeHtml(entry.person || '')}</span>
      ${categoryHtml}
      ${updatedHtml}
    </div>
    <div class="detail-summary" id="originalSummary">${escapeHtml(entry.summary || '')}</div>
    
    <button class="translate-btn" data-text="${escapeHtml(fullText)}">🌐 翻译全文</button>
    <div class="translation-box" style="display:none;"></div>
    
    <div class="detail-content" id="originalContent">${formatContent(entry.content || '')}</div>
    
    <div class="detail-tags">
      ${(entry.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
    </div>
    ${publishHtml}
  `;

  const translateBtn = container.querySelector('.translate-btn');
  if (translateBtn) translateBtn.addEventListener('click', handleTranslateClick);

  setNavLink(prevEl, null);
  setNavLink(nextEl, null);
}

const translationCache = new Map();

function getUserTargetLang() {
  const lang = (navigator.language || navigator.userLanguage || 'en').toLowerCase();
  const primary = lang.split('-')[0];
  if (primary === 'zh') return 'zh-CN';
  return primary || 'en';
}

async function translateText(text, targetLang = 'en') {
  if (!text) return '';
  const key = `${targetLang}::${text.slice(0, 400)}`;
  if (translationCache.has(key)) return translationCache.get(key);

  try {
    // 使用更稳定的 client
    const url = `https://translate.googleapis.com/translate_a/single?client=dict-chrome-ex&sl=zh-CN&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
    
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    
    const data = await res.json();
    if (data?.[0]) {
      const t = data[0].map(i => i[0]).join('');
      if (t) {
        translationCache.set(key, t);
        return t;
      }
    }
  } catch (err) {
    console.warn('翻译失败:', err);
  }
  return null;
}

async function handleTranslateClick(e) {
  const btn = e.currentTarget;
  const text = btn.dataset.text || '';
  const box = btn.nextElementSibling;
  if (!box) return;

  // 已经翻译过，就切换显示/隐藏
  if (box.dataset.translated === '1') {
    const isHidden = box.style.display === 'none';
    box.style.display = isHidden ? 'block' : 'none';
    btn.textContent = isHidden ? '🌐 收起翻译' : '🌐 翻译全文';
    return;
  }

  btn.classList.add('loading');
  btn.textContent = '翻译中...';

  const translated = await translateText(text, getUserTargetLang());
  
  btn.classList.remove('loading');

  if (translated) {
    // 把翻译结果按换行拆分，尽量还原摘要和正文
    const parts = translated.split(/\n\n+/);
    let html = '';
    
    if (parts.length >= 2) {
      html += `<div style="margin-bottom:12px; font-weight:500;">${escapeHtml(parts[0])}</div>`;
      html += `<div style="line-height:1.7;">${escapeHtml(parts.slice(1).join('\n\n')).replace(/\n/g, '<br>')}</div>`;
    } else {
      html = `<div style="line-height:1.7;">${escapeHtml(translated).replace(/\n/g, '<br>')}</div>`;
    }

    box.innerHTML = html;
    box.style.display = 'block';
    box.dataset.translated = '1';
    btn.textContent = '🌐 收起翻译';
  } else {
    btn.textContent = '翻译失败';
    setTimeout(() => btn.textContent = '🌐 翻译全文', 2000);
  }
}

async function findEntryInBatches(id) {
  for (let i = 0; i < BATCH_COUNT; i++) {
    try {
      const url = `data/batch_${String(i).padStart(2, '0')}.json`;
      const res = await fetch(url);
      if (!res.ok) continue;
      const entries = await res.json();
      const found = entries.find(e => String(e.id) === String(id));
      if (found) {
        await idbPutDetails(entries);
        return found;
      }
    } catch {}
  }
  return null;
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

  // IndexedDB 优先
  const cached = await idbGetDetail(id);
  if (cached) {
    renderDetail(cached);
    return;
  }

  if (titleEl) titleEl.textContent = '加载中...';
  container.innerHTML = '<div class="no-results">正在加载...</div>';

  try {
    const entry = await findEntryInBatches(id);
    if (!entry) {
      container.innerHTML = '<div class="no-results">未找到该条目</div>';
      return;
    }
    await idbPutDetails([entry]);
    renderDetail(entry);
  } catch (e) {
    container.innerHTML = `<div class="no-results">加载失败<br><small>${escapeHtml(e.message || '')}</small></div>`;
  }
}

loadDetail();

function updateStickyRails() {
  document.querySelectorAll('.left-rail, .right-rail').forEach(rail => {
    const h = rail.offsetHeight;
    rail.style.top = h > window.innerHeight ? `${window.innerHeight - h}px` : '0px';
  });
}
updateStickyRails();
window.addEventListener('resize', updateStickyRails);
window.addEventListener('load', updateStickyRails);