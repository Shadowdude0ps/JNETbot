// Pulls a Roblox username (and ID, if present) out of a server nickname.
// Handles "Name", "Name | 12345", "[Rank] Name", "Display (@Name)".
// confidence 'high' = unambiguous (an @name, a | id, or the nickname IS one username). 'low' = we had to guess
// (e.g. "John Smith"). Automatic checks only act on 'high'; /nick-check may use 'low'.
const VALID = /^(?!_)(?!.*__)[A-Za-z0-9_]{3,20}(?<!_)$/;

function parse(nick) {
  if (!nick) return null;
  const idMatch = nick.match(/\|\s*(\d{5,})\s*$/);
  const id = idMatch?.[1] ?? null;
  const at = nick.match(/@([A-Za-z0-9_]{3,20})/);
  if (at && VALID.test(at[1])) return { name: at[1], id, confidence: 'high' };

  const cleaned = nick.replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ').split(/[|•·/\\]/)[0].trim();
  const tokens = (cleaned.match(/[A-Za-z0-9_]{3,20}/g) || []).filter(t => VALID.test(t));
  if (!tokens.length) return id ? { name: null, id, confidence: 'high' } : null;
  const single = tokens.length === 1 && cleaned === tokens[0];
  return { name: tokens[0], id, confidence: single || id ? 'high' : 'low' };
}

module.exports = { parse };
