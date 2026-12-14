// Relais eToro pour l'appli Patrimoine (Cloudflare Worker).
// Les clés eToro restent ici, en secrets Cloudflare : elles ne sont jamais envoyées au téléphone.
// Secrets à créer dans Cloudflare : ETORO_API_KEY, ETORO_USER_KEY, APP_TOKEN (code de ton choix, à recopier dans l'appli).
const API = "https://public-api.etoro.com";
const ORIGINS = ["https://ratur972.github.io"];

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
      "Access-Control-Allow-Headers": "Authorization",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Vary": "Origin",
    };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

    if (!env.APP_TOKEN || (req.headers.get("Authorization") || "").trim() !== "Bearer " + String(env.APP_TOKEN).trim()) return json({ error: "code incorrect" }, 401);
    if (!env.ETORO_API_KEY || !env.ETORO_USER_KEY) return json({ error: "clés eToro manquantes dans Cloudflare" }, 500);

    const get = async (path) => {
      const r = await fetch(API + path, { headers: { "x-api-key": env.ETORO_API_KEY, "x-user-key": env.ETORO_USER_KEY, "x-request-id": crypto.randomUUID() } });
      if (!r.ok) throw new Error("eToro " + r.status + " sur " + path.split("?")[0]);
      return r.json();
    };

    try {
      const cp = (await get("/api/v1/trading/info/real/pnl")).clientPortfolio || {};
      const id = (p) => p.instrumentID ?? p.instrumentId;
      const mid = (p) => p.mirrorID ?? p.mirrorId;
      const pnlOf = (p) => (p.unrealizedPnL && typeof p.unrealizedPnL === "object" ? p.unrealizedPnL.pnL : p.pnL ?? p.unrealizedPnL) || 0;
      const sign = (p) => (p.isBuy === false ? -1 : 1);

      const mirrors = cp.mirrors || [];
      const direct = cp.positions || [];
      const all = [...direct.map((p) => ({ p, src: "Direct" })), ...mirrors.flatMap((m) => (m.positions || []).map((p) => ({ p, src: "Copie " + (m.parentUsername || mid(m)) })))];

      // Noms et tickers des instruments
      const ids = [...new Set(all.map((x) => id(x.p)))];
      const names = {};
      for (let i = 0; i < ids.length; i += 100) {
        const d = await get("/api/v1/market-data/instruments?instrumentIds=" + ids.slice(i, i + 100).join(","));
        for (const it of d.instrumentDisplayDatas || []) names[it.instrumentID] = { sym: it.symbolFull, name: it.instrumentDisplayName };
      }

      // Agrégation par instrument
      const hold = {};
      for (const { p, src } of all) {
        const n = names[id(p)] || { sym: String(id(p)), name: String(id(p)) };
        const h = (hold[n.sym] ||= { sym: n.sym, name: n.name, units: 0, inv: 0, pnl: 0, src: [] });
        h.units += (p.units || 0) * sign(p);
        h.inv += p.amount || 0;
        h.pnl += pnlOf(p);
        if (!h.src.includes(src)) h.src.push(src);
      }

      const traders = mirrors.map((m) => {
        const ps = m.positions || [];
        const inv = ps.reduce((a, p) => a + (p.amount || 0), 0);
        const open = ps.reduce((a, p) => a + pnlOf(p), 0);
        return {
          mirrorId: mid(m), username: m.parentUsername,
          invested: (m.initialInvestment || 0) + (m.depositSummary || 0) - (m.withdrawalSummary || 0),
          value: (m.availableAmount || 0) + inv + open, openPnl: open,
          closedPnl: m.closedPositionsNetProfit || 0, availableCash: m.availableAmount || 0,
        };
      });

      const credit = cp.credit || 0;
      const directInv = direct.reduce((a, p) => a + (p.amount || 0), 0);
      const directVal = directInv + direct.reduce((a, p) => a + pnlOf(p), 0);
      const unrealized = all.reduce((a, x) => a + pnlOf(x.p), 0);
      const totalValue = credit + directVal + traders.reduce((a, t) => a + t.value, 0);

      // Taux EUR/USD (instrument 1 chez eToro)
      let fx = null;
      try { const r = await get("/api/v2/market-data/rates?instrumentIds=1"); const q = (r.results || [])[0]; if (q && q.bid && q.ask) fx = (q.bid + q.ask) / 2; } catch (e) {}

      return json({ asOf: new Date().toISOString(), fx, totals: { totalValue, balance: credit, unrealizedPnl: unrealized }, traders, directInv, hold: Object.values(hold) });
    } catch (e) {
      return json({ error: String(e.message || e) }, 502);
    }
  },
};
