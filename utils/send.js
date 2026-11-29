const { WebhookClient } = require('discord.js');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const clients = new Map();
const queues = new Map();
const MAX_QUEUE = 1000; // embeds waiting per webhook; beyond that new ones are dropped (and counted)
const FLUSH_MS = 1200;

const hookFor = url => {
  let hook = clients.get(url);
  if (!hook) { hook = new WebhookClient({ url }); clients.set(url, hook); }
  return hook;
};

/**
 * Embed-only sends are batched (up to 10 embeds / ~5.5k characters per message) so a busy server can't
 * build an endless backlog against Discord's webhook rate limit. Sends with `content` (role pings) go out immediately.
 */
async function sendWebhook(url, { embeds = [], content, allowedMentions } = {}) {
  if (content) return hookFor(url).send({ username: 'BackgroundBot', embeds, content, allowedMentions });
  let q = queues.get(url);
  if (!q) { q = { items: [], timer: null, flushing: false, dropped: 0 }; queues.set(url, q); }
  if (q.items.length >= MAX_QUEUE) { q.dropped += embeds.length; return; }
  q.items.push(...embeds);
  if (!q.timer && !q.flushing) q.timer = setTimeout(() => flush(url), FLUSH_MS);
}

async function flush(url) {
  const q = queues.get(url);
  if (!q || q.flushing) return;
  if (q.timer) { clearTimeout(q.timer); q.timer = null; }
  q.flushing = true;
  try {
    let hook;
    try { hook = hookFor(url); }
    catch (err) { console.error(`❌ Invalid webhook URL, dropping ${q.items.length} queued log(s): ${err.message}`); q.items.length = 0; return; }
    while (q.items.length) {
      const batch = []; let size = 0;
      while (q.items.length && batch.length < 10) {
        const len = q.items[0].length ?? 0;
        if (batch.length && size + len > 5500) break;
        size += len; batch.push(q.items.shift());
      }
      try { await hook.send({ username: 'BackgroundBot', embeds: batch, allowedMentions: { parse: [] } }); }
      catch (err) { console.error('❌ webhook send:', err.message); }
      if (q.items.length) await sleep(500);
    }
    if (q.dropped) {
      const n = q.dropped; q.dropped = 0;
      await hook.send({ username: 'BackgroundBot', content: `⚠️ ${n} log entr${n === 1 ? 'y was' : 'ies were'} dropped (too many at once).`, allowedMentions: { parse: [] } }).catch(() => {});
    }
  } finally { q.flushing = false; }
}

const flushAll = () => Promise.all([...queues.keys()].map(flush));

module.exports = { sendWebhook, flushAll };
