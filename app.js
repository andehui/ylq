let allEntries = [];

async function loadData() {
  try {
    const res = await fetch('data.json');
    const data = await res.json();
    allEntries = data.entries || [];
    renderEntries(allEntries);
  } catch (e) {
    document.getElementById('entriesContainer').innerHTML =
      '<div class="no-results">数据加载失败，请检查 data.json 文件</div>';
  }
}

function renderEntries(entries) {
  const container = document.getElementById('entriesContainer');
  if (!entries.length) {
    container.innerHTML = '<div class="no-results">没有找到匹配的内容</div>';
    return;
  }

  container.innerHTML = entries.map(entry => `
    <article class="entry" data-id="${entry.id}">
      <div class="entry-header">
        <h2 class="entry-title">${escapeHtml(entry.title)}</h2>
      </div>
      <div class="meta">
        <span>${escapeHtml(entry.person)}</span>
        <span>·</span>
        <span>${entry.date}</span>
        <span>·</span>
        <span>更新 ${entry.updated}</span>
      </div>
      <div class="summary">${escapeHtml(entry.summary)}</div>
      <div class="content">${escapeHtml(entry.content)}</div>
      <div class="meta">
        ${(entry.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
      </div>
      <div class="sources">
        <strong>来源：</strong>${(entry.sources || []).map(s => escapeHtml(s)).join(' · ')}
      </div>
    </article>
  `).join('');
}

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
}

function filterEntries() {
  const query = document.getElementById('searchInput').value.toLowerCase().trim();
  const category = document.getElementById('categoryFilter').value;

  const filtered = allEntries.filter(entry => {
    const matchesQuery = !query ||
      entry.title.toLowerCase().includes(query) ||
      entry.person.toLowerCase().includes(query) ||
      entry.summary.toLowerCase().includes(query) ||
      entry.content.toLowerCase().includes(query) ||
      (entry.tags || []).some(t => t.toLowerCase().includes(query));

    const matchesCategory = !category || entry.category === category;

    return matchesQuery && matchesCategory;
  });

  // 按日期倒序
  filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
  renderEntries(filtered);
}

document.getElementById('searchInput').addEventListener('input', filterEntries);
document.getElementById('categoryFilter').addEventListener('change', filterEntries);

loadData();