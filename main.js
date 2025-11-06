
/** Arb Streamer Pro v16 — Fast + Cloudflare Proxy (5s, live-only)
 * Layout: Left=Live (>=5%), Right=Close (<5%) + Raw
 */
const CORS_PROXY = "https://arb-proxy.davidladjevic.workers.dev/?url=";
const $ = (sel) => document.querySelector(sel);
const fmtPct = (p) => (p==null ? '—' : (p*100).toFixed(1)+'%');
const nowHHMMSS = () => new Date().toLocaleTimeString();

let loop = null;

async function fetchKalshi() {
  const url = "https://api.elections.kalshi.com/trade-api/v2/markets";
  const r = await fetch(CORS_PROXY + encodeURIComponent(url));
  if (!r.ok) throw new Error("Kalshi HTTP " + r.status);
  const j = await r.json();
  const arr = j.markets || j.data || j;
  return (arr || []).filter(m => {
    const s = String(m.status||"").toLowerCase();
    return s.includes("open"); // live-only
  }).map(m => {
    let yes = (typeof m.yes_bid === "number" ? m.yes_bid :
               (typeof m.last_yes_price==="number" ? m.last_yes_price :
               (typeof m.last_price==="number" ? m.last_price : null)));
    let no  = (typeof m.no_bid  === "number" ? m.no_bid  :
               (yes!=null ? 100-yes : null));
    if (yes!=null && yes>1) yes = yes/100;
    if (no !=null && no >1) no  = no/100;
    return {
      venue: "kalshi",
      id: m.ticker || m.id,
      title: m.title || m.name || m.ticker,
      yes: (typeof yes === "number") ? yes : null,
      no:  (typeof no  === "number") ? no  : null
    };
  });
}

async function fetchPolymarket() {
  const url = "https://gamma-api.polymarket.com/markets?limit=500&active=true";
  const r = await fetch(CORS_PROXY + encodeURIComponent(url));
  if (!r.ok) throw new Error("Polymarket HTTP " + r.status);
  const j = await r.json();
  const arr = j.markets || j.data || j;
  return (arr || []).filter(m => {
    // polymarket sends active=true, but add extra guards
    const s = (m.status || m.state || "active").toString().toLowerCase();
    return !s.includes("closed") && !s.includes("settled") && !s.includes("inactive");
  }).map(m => {
    const yes = (typeof m.bestBid === "number") ? m.bestBid :
                (typeof m.yesBid === "number") ? m.yesBid :
                (typeof m.lastPrice === "number") ? m.lastPrice : null;
    const no  = (typeof m.bestAsk === "number") ? (1 - m.bestAsk) :
                (typeof m.noBid === "number") ? m.noBid :
                (yes!=null ? 1-yes : null);
    return {
      venue: "polymarket",
      id: m.id || m.slug || m.question || "",
      title: m.question || m.title || m.slug || "",
      yes: (typeof yes === "number") ? yes : null,
      no:  (typeof no  === "number") ? no  : null
    };
  });
}

// Helpers
function normTitle(t) {
  return (t||"").toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function sim(a,b){
  const A = new Set(normTitle(a).split(" "));
  const B = new Set(normTitle(b).split(" "));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach(x => { if (B.has(x)) inter++; });
  return (inter / Math.max(A.size, B.size)) * 100;
}

// Edge sets
function splitEdges(kals, polys, minScore, splitBps=500) {
  const live = [];
  const close = [];
  for (const k of kals) {
    let bestLive = null, bestClose = null;
    for (const p of polys) {
      const score = sim(k.title, p.title);
      if (score >= minScore && k.yes!=null && p.yes!=null) {
        const edge = Math.abs(k.yes - p.yes) * 10000; // bps
        const rec = { kalshi: k, poly: p, score, edge: Math.round(edge) };
        if (edge >= splitBps) {
          if (!bestLive || edge > bestLive.edge) bestLive = rec;
        } else {
          if (!bestClose || edge > bestClose.edge) bestClose = rec;
        }
      }
    }
    if (bestLive) live.push(bestLive);
    if (bestClose) close.push(bestClose);
  }
  live.sort((a,b)=>b.edge - a.edge);
  close.sort((a,b)=>b.edge - a.edge);
  return { live: live.slice(0,50), close: close.slice(0,50) };
}

// Renderers
function renderRaw(kals, polys){
  document.getElementById("kalCount").textContent = kals.length;
  document.getElementById("polyCount").textContent = polys.length;
  const rows = [];
  for (const k of kals.slice(0,50)) {
    rows.push(`<tr><td>Kalshi</td><td class="code">${k.id}</td><td>${k.title}</td><td>${fmtPct(k.yes)}</td><td>${fmtPct(k.no)}</td></tr>`);
  }
  for (const p of polys.slice(0,50)) {
    rows.push(`<tr><td>Polymarket</td><td class="code">${p.id}</td><td>${p.title}</td><td>${fmtPct(p.yes)}</td><td>${fmtPct(p.no)}</td></tr>`);
  }
  document.getElementById("rawRows").innerHTML = rows.join("");
}
function renderArb(list, targetId, badgeClass){
  const rows = list.map(e => {
    const time = nowHHMMSS();
    const title = e.kalshi.title.length < e.poly.title.length ? e.poly.title : e.kalshi.title;
    return `<tr>
      <td class="small">${time}</td>
      <td>${title}<div class="small">sim: ${e.score.toFixed(0)} / Kalshi: <span class="code">${e.kalshi.id}</span> / Poly: <span class="code">${e.poly.id}</span></div></td>
      <td>${fmtPct(e.kalshi.yes)}</td>
      <td>${fmtPct(e.poly.yes)}</td>
      <td><span class="badge ${badgeClass}">${e.edge} bps</span></td>
    </tr>`;
  });
  document.getElementById(targetId).innerHTML = rows.join("");
}

// Status helpers
function setStatus(text){ document.getElementById("status").textContent = text; }
function addError(msg){
  const el = document.getElementById("errors");
  const d = document.createElement("div");
  d.innerHTML = `<span class="err">⚠️ ${msg}</span>`;
  el.prepend(d);
}

// Main loop (parallel fetch + 5s refresh)
async function tick(){
  const refreshSec = Math.max(5, Number(document.getElementById("refreshSec").value||5));
  const minScore   = Math.max(50, Math.min(100, Number(document.getElementById("minScore").value||80)));
  const splitBps   = Math.max(0, Number(document.getElementById("edgeBps").value||500));

  setStatus("⏳ Fetching...");
  let kals = [], polys = [];
  try {
    const [k, p] = await Promise.all([fetchKalshi(), fetchPolymarket()]);
    kals = k; polys = p;
  } catch(e) {
    addError("Fetch failed: " + e.message);
  }

  const { live, close } = splitEdges(kals, polys, minScore, splitBps);
  renderArb(live, "arbRows", "badge-arb");
  renderArb(close, "closeRows", "badge-close");
  renderRaw(kals, polys);

  setStatus(`✅ Last update: ${nowHHMMSS()} | Live: ${live.length} | Close: ${close.length} | K:${kals.length} P:${polys.length}`);

  loop = setTimeout(tick, refreshSec*1000);
}

function start(){
  if (loop) return;
  document.getElementById("errors").innerHTML = "";
  tick();
}
function stop(){
  if (loop){
    clearTimeout(loop);
    loop = null;
  }
  setStatus("✅ Idle");
}

document.getElementById("startBtn").addEventListener("click", start);
document.getElementById("stopBtn").addEventListener("click", stop);
