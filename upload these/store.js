/* Data store.
   With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, data lives in Upstash Redis (free plan) and is kept for good.
   Without them, data stays in memory and a JSON file (fine for testing; on Render's free plan it resets on restart).
   Everything is saved under the "sl:" prefix, so it can share a database with your other apps. */
'use strict';
const fs = require('fs');
const path = require('path');

function memoryStore(file) {
  let data = { kv: {}, z: {}, exp: {} };
  if (file) { try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* new file */ } }
  data.kv = data.kv || {}; data.z = data.z || {}; data.exp = data.exp || {};
  let timer = null;
  const save = () => {
    if (!file) return;
    if (!timer) timer = setTimeout(() => {
      timer = null;
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(data)); fs.renameSync(file + '.tmp', file); }
      catch (e) { console.warn('[store] could not save:', e.message); }
    }, 500);
  };
  const live = (k) => { if (data.exp[k] && data.exp[k] < Date.now()) { delete data.kv[k]; delete data.exp[k]; } return data.kv[k]; };
  const copy = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  const zs = (k) => (data.z[k] = data.z[k] || {});
  const sorted = (k) => Object.entries(data.z[k] || {}).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return {
    kind: 'memory',
    async get(k) { return copy(live(k)); },
    async set(k, v, ttlSec) { data.kv[k] = copy(v); if (ttlSec) data.exp[k] = Date.now() + ttlSec * 1000; else delete data.exp[k]; save(); },
    async del(k) { delete data.kv[k]; delete data.exp[k]; save(); },
    async add(k, v, ttlSec) { if (live(k) !== undefined) return false; await this.set(k, v, ttlSec); return true; },
    async incr(k, by = 1) { const n = (Number(live(k)) || 0) + by; data.kv[k] = n; save(); return n; },
    async keys(start) { return Object.keys(data.kv).filter((k) => k.startsWith(start) && live(k) !== undefined); },
    async getMany(ks) { return ks.map((k) => copy(live(k))); },
    async zadd(k, score, member) { zs(k)[member] = Number(score); save(); },
    async zincr(k, by, member) { const z = zs(k); z[member] = (z[member] || 0) + Number(by); save(); return z[member]; },
    async zscore(k, member) { const z = data.z[k]; return z && z[member] !== undefined ? z[member] : null; },
    async zrank(k, member) { const i = sorted(k).findIndex(([m]) => m === member); return i < 0 ? null : i; }, // 0 = first place
    async zcard(k) { return Object.keys(data.z[k] || {}).length; },
    async zrange(k, start, stop) { return sorted(k).slice(start, stop + 1).map(([m, s]) => [m, s]); }, // highest first
    async zrem(k, member) { if (data.z[k]) delete data.z[k][member]; save(); },
    async expire(k, sec) { if (data.kv[k] !== undefined) data.exp[k] = Date.now() + sec * 1000; },
    flush() { if (timer) { clearTimeout(timer); timer = null; } if (file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); } }
  };
}

function upstashStore(url, token, prefix) {
  url = url.replace(/\/+$/, '');
  const cmd = async (arr) => {
    const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(arr) });
    if (!r.ok) throw new Error('upstash ' + r.status);
    return (await r.json()).result;
  };
  const P = (k) => prefix + k;
  return {
    kind: 'upstash',
    async get(k) { const v = await cmd(['GET', P(k)]); return v == null ? null : JSON.parse(v); },
    async set(k, v, ttlSec) { await cmd(ttlSec ? ['SET', P(k), JSON.stringify(v), 'EX', String(ttlSec)] : ['SET', P(k), JSON.stringify(v)]); },
    async del(k) { await cmd(['DEL', P(k)]); },
    async add(k, v, ttlSec) { return (await cmd(ttlSec ? ['SET', P(k), JSON.stringify(v), 'NX', 'EX', String(ttlSec)] : ['SET', P(k), JSON.stringify(v), 'NX'])) === 'OK'; },
    async incr(k, by = 1) { return Number(await cmd(['INCRBY', P(k), String(by)])); },
    async keys(start) {
      const out = new Set(); let cursor = '0', rounds = 0;
      do { const r = await cmd(['SCAN', cursor, 'MATCH', P(start) + '*', 'COUNT', '1000']); cursor = String(r[0]); for (const k of r[1]) out.add(k.slice(prefix.length)); }
      while (cursor !== '0' && ++rounds < 500);
      return [...out];
    },
    async getMany(ks) {
      const out = [];
      for (let i = 0; i < ks.length; i += 100) {
        const r = await cmd(['MGET'].concat(ks.slice(i, i + 100).map(P)));
        for (const v of r) out.push(v == null ? null : JSON.parse(v));
      }
      return out;
    },
    async zadd(k, score, member) { await cmd(['ZADD', P(k), String(score), member]); },
    async zincr(k, by, member) { return Number(await cmd(['ZINCRBY', P(k), String(by), member])); },
    async zscore(k, member) { const v = await cmd(['ZSCORE', P(k), member]); return v == null ? null : Number(v); },
    async zrank(k, member) { const v = await cmd(['ZREVRANK', P(k), member]); return v == null ? null : Number(v); },
    async zcard(k) { return Number(await cmd(['ZCARD', P(k)])); },
    async zrange(k, start, stop) {
      const r = await cmd(['ZRANGE', P(k), String(start), String(stop), 'REV', 'WITHSCORES']);
      const out = []; for (let i = 0; i < r.length; i += 2) out.push([r[i], Number(r[i + 1])]); return out;
    },
    async zrem(k, member) { await cmd(['ZREM', P(k), member]); },
    async expire(k, sec) { await cmd(['EXPIRE', P(k), String(sec)]); },
    flush() {}
  };
}

function makeStore(env) {
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) return upstashStore(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN, 'sl:');
  return memoryStore(env.DATA_FILE === 'none' ? null : (env.DATA_FILE || path.join(__dirname, 'data', 'store.json')));
}
module.exports = { makeStore, memoryStore };
