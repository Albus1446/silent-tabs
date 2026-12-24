function normalize(value) {
  return String(value ?? '').normalize('NFKD').toLowerCase()
    .replace(/\p{M}+/gu, '').replace(/[\p{P}\s]+/gu, ' ').trim();
}

function isShelfKey(event, mac) {
  return !event.isComposing && !event.altKey && !event.shiftKey
    && (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)
    && (event.code === 'KeyT' || event.key?.toLowerCase() === 't');
}

// Preserve left-to-right tab order. Prefer the last other tab only when unfiltered.
function filterTabs(tabs, query) {
  const words = normalize(query).split(/ +/).filter(Boolean);
  return words.length ? tabs.filter(tab => words.every(word => tab.search.includes(word))) : tabs;
}
function initialIndex(tabs, query) {
  if (!tabs.length) return -1;
  if (normalize(query)) return 0;
  let best = -1;
  tabs.forEach((tab, index) => {
    if (!tab.current && tab.used > 0 && (best < 0 || tab.used > tabs[best].used)) best = index;
  });
  if (best !== -1) return best;
  const current = tabs.findIndex(tab => tab.current);
  return current > 0 ? current - 1 : tabs.length > 1 ? 1 : 0;
}
function stepIndex(index, count, columns, key) {
  if (!count) return -1;
  if (count <= columns) columns = 1;
  switch (key) {
    case 'ArrowLeft': return (index - 1 + count) % count;
    case 'ArrowRight': return (index + 1) % count;
    case 'ArrowDown':
      if (index + columns < count) return index + columns;
      if (Math.floor(index / columns) < Math.floor((count - 1) / columns)) return count - 1;
      return index % columns;
    case 'ArrowUp':
      if (index >= columns) return index - columns;
      return index + Math.floor((count - 1 - index) / columns) * columns;
    default: return index;
  }
}
if (typeof module !== 'undefined') module.exports = {
  normalize, isShelfKey, filterTabs, initialIndex, stepIndex
};
