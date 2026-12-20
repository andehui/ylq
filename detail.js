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

  // 优先用缓存
  let cachedText = null;
  try {
    cachedText = localStorage.getItem('ylq_data_csv_v1') || sessionStorage.getItem('ylq_data_csv_v1');
  } catch (e) {}

  let entries = [];
  if (cachedText) {
    try {
      entries = parseCSV(cachedText);
    } catch (e) {}
  }

  // 如果缓存里已经有这条内容，先渲染出来
  let rendered = false;
  if (entries.length) {
    const currentIndex = entries.findIndex(e => String(e.id) === String(id));
    if (currentIndex !== -1) {
      renderDetailContent(entries, currentIndex, id, container, titleEl, prevEl, nextEl);
      rendered = true;
    }
  }

  // 后台再拉最新数据
  try {
    const res = await fetch('data.csv');
    const text = await res.text();
    try {
      localStorage.setItem('ylq_data_csv_v1', text);
      sessionStorage.setItem('ylq_data_csv_v1', text);
    } catch (e) {}

    const freshEntries = parseCSV(text);
    const currentIndex = freshEntries.findIndex(e => String(e.id) === String(id));

    if (currentIndex === -1) {
      if (!rendered) {
        container.innerHTML = '<div class="no-results">未找到该条目</div>';
        titleEl.textContent = '未找到';
      }
      return;
    }

    // 如果之前没渲染过，或者数据有更新，再渲染一次
    if (!rendered || text !== cachedText) {
      renderDetailContent(freshEntries, currentIndex, id, container, titleEl, prevEl, nextEl);
    }
  } catch (e) {
    if (!rendered) {
      container.innerHTML = '<div class="no-results">加载失败，请检查网络</div>';
    }
  }
}

// 把原来渲染详情的逻辑抽成一个函数（方便缓存和刷新复用）
function renderDetailContent(entries, currentIndex, id, container, titleEl, prevEl, nextEl) {
  const entry = entries[currentIndex];
  const prevEntry = currentIndex > 0 ? entries[currentIndex - 1] : null;
  const nextEntry = currentIndex < entries.length - 1 ? entries[currentIndex + 1] : null;

  setNavLink(prevEl, prevEntry, '上一条内容');
  setNavLink(nextEl, nextEntry, '下一条内容');

  titleEl.textContent = entry.title || '无标题';
  document.title = (entry.title || '详情') + ' · 娱乐圈吃🍉🍉';

  // ===== 下面是你原来的渲染 HTML 代码，直接复制过来即可 =====
  const updatedText = getUpdatedText(entry);
  const updatedHtml = updatedText ? `<span>·</span><span>${updatedText}</span>` : '';
  const categoryHtml = entry.category ? `<span>·</span><span>${escapeHtml(entry.category)}</span>` : '';

  const targetLang = getUserTargetLang();
  const showTranslate = targetLang !== 'zh';
  const fullText = ((entry.summary || '') + '\n\n' + (entry.content || '')).trim();

  // 这里继续写你原来 detail.js 里生成内容 HTML 的那段代码
  // （从 container.innerHTML = ... 开始的部分）
}