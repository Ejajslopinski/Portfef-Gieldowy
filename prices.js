// Vercel serverless function: returns daily closing prices from Yahoo Finance.
// GET /api/prices?symbols=SNT.WA,NVDA,^GSPC&from=2025-08-01
module.exports = async (req, res) => {
  const syms = String(req.query.symbols || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 40);
  const from = Math.floor(new Date((req.query.from || '2024-10-01') + 'T00:00:00Z').getTime() / 1000);
  const to = Math.floor(Date.now() / 1000) + 86400;
  const out = {};
  await Promise.all(syms.map(async (s) => {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?period1=${from}&period2=${to}&interval=1d`;
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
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
      out[s] = { cur: x.meta.currency, d, c };
    } catch (e) { out[s] = { err: String(e.message || e) }; }
  }));
  res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600');
  res.status(200).json(out);
};
