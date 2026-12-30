// Vercel serverless function: monthly HICP index for Poland (Eurostat, 2015=100).
// GET /api/cpi?since=2025-01  ->  { src, m: { "2025-01": 123.4, ... } }
module.exports = async (req, res) => {
  const since = String(req.query.since || '2024-01').replace(/[^0-9-]/g, '');
  try {
    const url = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_midx'
      + `?format=JSON&lang=EN&geo=PL&coicop=CP00&unit=I15&sinceTimePeriod=${since}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const idx = j.dimension.time.category.index;
    const pos = Array.isArray(idx) ? idx.reduce((o, l, i) => { o[l] = i; return o; }, {}) : idx;
    const m = {};
    Object.keys(pos).forEach((lab) => {
      const v = j.value[pos[lab]];
      if (v != null) m[lab.replace('M', '-').slice(0, 7)] = v;
    });
    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
    res.status(200).json({ src: 'Eurostat HICP (Polska)', m });
  } catch (e) {
    res.status(200).json({ err: String(e.message || e) });
  }
};
