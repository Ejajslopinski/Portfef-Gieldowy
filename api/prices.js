// Vercel serverless function: daily closing prices.
// Yahoo Finance is the main source; Stooq (needs STOOQ_APIKEY) is the fallback,
// and the preferred source for the WIG20 index.
// GET /api/prices?symbols=SNT.WA,NVDA,^GSPC&from=2025-08-01
const KEY = process.env.STOOQ_APIKEY || '';
const PREFER_STOOQ = new Set(['WIG20.WA']);
const MIN_POINTS = 20;

// Yahoo symbol -> Stooq symbol (Stooq uses e.g. snt for GPW, nvda.us, sap.de)
function toStooq(y) {
  if (y === '^GSPC') return { s: '^spx', cur: 'USD' };
  let m = y.match(/^([A-Z]{3})PLN=X$/);
  if (m) return { s: m[1].toLowerCase() + 'pln', cur: 'PLN' };
  if (y.startsWith('^')) return null;
  m = y.match(/^(.+)\.([A-Z]+)$/);
  if (!m) return { s: y.toLowerCase() + '.us', cur: 'USD' };
  const map = { WA: ['', 'PLN'], DE: ['.de', 'EUR'], L: ['.uk', 'GBp'] };
  const e = map[m[2]];
  return e ? { s: m[1].toLowerCase() + e[0], cur: e[1] } : null;
}

async function yahoo(s, from) {
  const to = Math.floor(Date.now() / 1000) + 86400;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?period1=${from}&period2=${to}&interval=1d`;
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error('Yahoo HTTP ' + r.status);
  const x = (await r.json()).chart.result[0];
  const cl = x.indicators.quote[0].close, d = [], c = [];
  const ts = x.timestamp || [];
  const reg = x.meta && x.meta.currentTradingPeriod && x.meta.currentTradingPeriod.regular;
  const now = Date.now() / 1000;
  const live = reg && now >= reg.start && now < reg.end;
  ts.forEach((t, i) => {
    if (live && i === ts.length - 1 && t >= reg.start) return; // skip the unfinished session
    if (cl[i] != null && cl[i] > 0) { d.push(new Date(t * 1000).toISOString().slice(0, 10)); c.push(cl[i]); }
  });
  return { cur: x.meta.currency, d, c, src: 'yahoo' };
}

async function stooq(s, fromStr) {
  const t = toStooq(s);
  if (!t || !KEY) return null;
  const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(t.s)}&i=d&d1=${fromStr.replace(/-/g, '')}&apikey=${encodeURIComponent(KEY)}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const lines = (await r.text()).trim().split('\n');
  if (!/^date,/i.test(lines[0])) throw new Error('Stooq: ' + lines[0].slice(0, 60));
  const d = [], c = [];
  lines.slice(1).forEach((ln) => {
    const p = ln.split(','), v = parseFloat(p[4]);
    if (p[0] && v > 0) { d.push(p[0]); c.push(v); }
  });
  return { cur: t.cur, d, c, src: 'stooq' };
}

module.exports = async (req, res) => {
  const syms = String(req.query.symbols || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 40);
  const fromStr = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : '2024-10-01';
  const from = Math.floor(new Date(fromStr + 'T00:00:00Z').getTime() / 1000);
  const out = {};
  await Promise.all(syms.map(async (s) => {
    const order = PREFER_STOOQ.has(s) ? [stooq, yahoo] : [yahoo, stooq];
    const errs = [];
    for (const src of order) {
      try {
        const got = await src(s, src === yahoo ? from : fromStr);
        if (got && got.d.length >= MIN_POINTS) { out[s] = got; return; }
      } catch (e) { errs.push(String(e.message || e)); }
    }
    out[s] = { err: errs.join(' | ') || 'no data' };
  }));
  res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600');
  res.status(200).json(out);
};
