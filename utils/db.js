/**
 * Persistence layer.
 *  - MONGODB_URI set: data lives in MongoDB (survives host restarts).
 *  - Otherwise: JSON files in /data (or DATA_DIR). Writes are atomic (temp file + rename).
 * Everything is cached in memory, so reads are synchronous.
 * Mutate the value from get(), then call save(key) (now) or saveSoon(key) (debounced, for busy stores).
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const cache = {};
const writeChains = {};
const timers = {};
let collection = null;
let client = null;

const clone = v => JSON.parse(JSON.stringify(v));

function loadFile(file) {
  const full = path.join(DATA_DIR, file);
  try { return JSON.parse(fs.readFileSync(full, 'utf8')); }
  catch (err) {
    const bad = `${full}.corrupt-${Date.now()}`;
    try { fs.renameSync(full, bad); } catch { /* ignore */ }
    console.error(`❌ ${file} is unreadable (${err.message}). Moved to ${path.basename(bad)}; that store starts empty.`);
    return undefined;
  }
}

async function init() {
  if (process.env.MONGODB_URI) {
    const { MongoClient } = require('mongodb');
    client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    collection = client.db(require('../config').database.mongoDb).collection('store');
    const docs = await collection.find({}).toArray();
    for (const d of docs) cache[d._id] = d.value;
    console.log(`✅ MongoDB connected (${docs.length} stored key(s)).`);
  } else {
    console.warn('⚠️  MONGODB_URI not set: using local JSON files. Data will NOT survive a host restart that wipes the disk.');
    fs.mkdirSync(DATA_DIR, { recursive: true });
    for (const f of fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json'))) {
      const v = loadFile(f);
      if (v !== undefined) cache[f.replace(/\.json$/, '')] = v;
    }
  }
}

function get(key, def) {
  if (cache[key] === undefined) cache[key] = clone(def);
  return cache[key];
}

function save(key) {
  if (timers[key]) { clearTimeout(timers[key]); delete timers[key]; }
  const prev = writeChains[key] ?? Promise.resolve();
  writeChains[key] = prev.then(async () => {
    try {
      const value = cache[key];
      if (collection) {
        await collection.replaceOne({ _id: key }, { _id: key, value }, { upsert: true });
      } else {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        const file = path.join(DATA_DIR, `${key}.json`);
        const tmp = `${file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
        fs.renameSync(tmp, file);
      }
    } catch (err) {
      console.error(`❌ Failed to save "${key}":`, err.message);
    }
  });
  return writeChains[key];
}

/** Debounced save for stores that change constantly (presence, checked, links...). */
function saveSoon(key, ms = 5000) {
  if (timers[key]) return;
  timers[key] = setTimeout(() => { delete timers[key]; save(key); }, ms);
}

/** Write everything pending. Call on shutdown. */
async function flush() {
  for (const key of Object.keys(timers)) save(key);
  await Promise.all(Object.values(writeChains));
}

async function close() { await flush(); if (client) await client.close().catch(() => {}); }

module.exports = { init, get, save, saveSoon, flush, close };
