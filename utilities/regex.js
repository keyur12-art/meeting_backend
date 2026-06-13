function escapeRegex(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function safeSearchRegex(str, flags = 'i') {
  return new RegExp(escapeRegex(String(str || '')), flags);
}

module.exports = { escapeRegex, safeSearchRegex };
