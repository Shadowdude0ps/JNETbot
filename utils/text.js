const cut = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
// Neutralise Discord markdown (incl. masked links) in text we did not write ourselves (Roblox bios, group names...)
const esc = s => String(s ?? '').replace(/([\\`*_~|>\[\]()])/g, '\\$1');
module.exports = { cut, esc };
