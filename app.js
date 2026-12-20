async function loadData() {
  const container = document.getElementById('entriesContainer');

  // 1. 优先用缓存，立即显示
  let cachedText = null;
  try {
    cachedText = localStorage.getItem(STORAGE_CSV_KEY) || sessionStorage.getItem(STORAGE_CSV_KEY);
  } catch (e) {}

  if (cachedText) {
    try {
      const parsed = parseCSV(cachedText);
      allEntries = shuffleArray(parsed);
      filteredEntries = [...allEntries];
      detectAndRenderNewPostsBanner();
      renderInitialBatch();
    } catch (e) {
      console.warn('缓存解析失败', e);
    }
  }

  // 2. 后台静默刷新最新数据
  try {
    const res = await fetch('data.csv', { cache: 'no-store' });
    if (!res.ok) throw new Error('fetch failed');
    const text = await res.text();

    // 只有数据真正变化了才更新页面
    if (text !== cachedText) {
      try {
        localStorage.setItem(STORAGE_CSV_KEY, text);
        sessionStorage.setItem(STORAGE_CSV_KEY, text);
      } catch (e) {}

      const parsed = parseCSV(text);
      allEntries = shuffleArray(parsed);
      filteredEntries = [...allEntries];
      detectAndRenderNewPostsBanner();
      renderInitialBatch();
    }
  } catch (e) {
    // 如果没有缓存且刷新失败，才提示错误
    if (!cachedText) {
      container.innerHTML = '<div class="no-results">数据加载失败，请检查网络</div>';
    }
  }
}