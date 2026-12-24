/* ===== UI ===== */
const $ = (s, r) => (r || document).querySelector(s);
function put(parent, ...kids) { for (const k of kids.flat(3)) if (k != null && k !== false) parent.append(k); }
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v;
    else if (k === "checked") e.checked = true;
    else if (k === "disabled") e.disabled = true;
    else if (k === "style") e.style.cssText = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const STEPS = ["ייבוא", "שכבות", "קומות", "קנה מידה", "חדרים", "הפסדי חום", "מערכת", "אזורים ופריצות", "סעפת", "Bypass", "יצירה", "אורכים", "תוצאות", "ייצוא"];
/* the work is done in seven stages; a stage with several parts shows them in a second row */
const STAGES = [["חדרים", [0, 1, 2, 3, 4]], ["הפסדי חום", [5]], ["מערכת", [6]], ["מעגלים", [7, 8, 9, 10]], ["אורכים", [11]], ["תוצאות", [12]], ["ייצוא", [13]]];
const stageOf = i => STAGES.findIndex(s => s[1].includes(i));
const ROLES = [["wall", "קיר"], ["opening", "דלת או חלון"], ["fixture", "ריהוט וקבועות"], ["stairs", "מדרגות"], ["ignore", "התעלמות"]];
const OLD_TYPES = ["סלון", "חדר שינה", "חדר רחצה", "מעבר", "מחסן", "מרפסת"];
const ZONE_KINDS = ["מטבח", "אי", "ארון", "אמבטיה", "מקלחון", "אסלה", "כיור", "כיריים", "מדרגות", "ריהוט", "אחר"];
const zoneLabel = z => (z.kind === "אחר" && z.name && z.name.trim()) ? z.name.trim() : z.kind;
const FLOOR_NAMES = ["קומת קרקע", "קומה א׳", "קומה ב׳", "קומה ג׳", "קומה ד׳"];
const ROOM_COLORS = ["#2f7fb8", "#c26a2c", "#3e9a6b", "#8a62b8", "#b8497a", "#6f8f2a", "#2a9aa0", "#a8862a"];
const UNIT_OPTS = [["מ״מ", 0.1], ["ס״מ", 1], ["מטר", 100], ["אינץ׳", 2.54]];
const fmt = (v, d) => v.toLocaleString("he-IL", { minimumFractionDigits: d, maximumFractionDigits: d });

function fresh() { return { v: 1, stv: 2, source: null, fileName: "", roles: {}, unit: null, unitOk: false, floors: [], cur: 0, step: 0, seq: 1, geoChunks: 0, set: Object.assign({}, DEF_SET), pid: null, name: "", designer: "", manualPlans: [] }; }
function getMe() { try { return localStorage.getItem("ufh_me") || ""; } catch (e) { return ""; } }
function setMe(v) { try { localStorage.setItem("ufh_me", v); } catch (e) { } }
let PLAN = null, PLANKEY = "", EVAL = null, EVALKEY = "", TOP = null;
function plan() {
  const f = curFloor(); if (!f || !S.unit || !GEO) return null;
  const key = JSON.stringify([S.cur, f.rooms.map(r => [r.pts, r.heated, r.type]), f.zones.map(z => [z.pts, z.blocked, z.pass ? 1 : 0]), S.roles, S.unit, S.set.offset, S.set.anyRoom, f.excl || [], f.incl || []]);
  if (key !== PLANKEY) { try { PLAN = planContext(GEO, S.roles, f, S.unit, S.set); } catch (e) { PLAN = null; } PLANKEY = key; EVAL = null; EVALKEY = ""; TOP = null; }
  return PLAN && !PLAN.error ? PLAN : null;
}
function mansOf(f) { if (!f.mans) { f.mans = f.manifold ? [{ p: f.manifold, dir: "h", len: null }] : []; delete f.manifold; } return f.mans; }
function manLen(f, i) { const m = mansOf(f)[i]; return m.len || manifoldLen(Math.min(S.set.maxPorts, (EVAL && EVAL.portsBy[i]) || 2)); }
function manRect(f, i) { const m = mansOf(f)[i], L = manLen(f, i) / S.unit, D = 12 / S.unit; return m.dir === "v" ? [m.p[0] - D / 2, m.p[1] - L / 2, m.p[0] + D / 2, m.p[1] + L / 2] : [m.p[0] - L / 2, m.p[1] - D / 2, m.p[0] + L / 2, m.p[1] + D / 2]; }
function wallDir(p) { const inf = v => v == null ? Infinity : v, mh = Math.min(inf(rayHit(p[0], p[1], -1, 0)), inf(rayHit(p[0], p[1], 1, 0))), mv = Math.min(inf(rayHit(p[0], p[1], 0, -1)), inf(rayHit(p[0], p[1], 0, 1))); return mh < mv ? "v" : "h"; }
function evalCur() {
  const f = curFloor(), ctx = plan(); if (!ctx || !mansOf(f).length) { EVAL = null; EVALKEY = ""; return null; }
  const key = PLANKEY + JSON.stringify([f.mans.map(m => m.p), f.rooms.map(r => [r.sp || 0, r.nfix || 0, r.solo ? 1 : 0]), S.set.target, S.set.limit, S.set.spacing, S.set.maxPorts, S.set.crossWalls, S.set.pattern, S.set.transit, S.set.edge, S.set.lanes]);
  if (key !== EVALKEY) { const cells = f.mans.map(m => ctx.nearWalk(ctx.cellOf(m.p[0], m.p[1]))); EVAL = cells.some(c => c >= 0) ? evalManifold(ctx, f, S.set, cells, true) : null; if (EVAL) EVAL.cells = cells; if (EVAL) EVAL.paths = EVAL.loops.map(l => l.entry >= 0 ? pathTo(ctx, EVAL.dist, l.entry) : []); EVALKEY = key; }
  return EVAL;
}
/* lay the pipes, then feed what was actually laid back into the loop count: how much floor the transit pipes cover in the rooms they
   cross, how far each room really is, and whether a drawn loop came out longer than the limit. Then lay them again. */
function routeNow() {
  const f = curFloor(), ctx = PLAN, cells = EVAL.cells, mansArg = mansOf(f).map((m, i) => ({ c: cells[i], dir: m.dir })), adj = { bump: {}, noMerge: [] }, bumped = {}, lessDone = {}, sig = e => JSON.stringify(e.loops.map(l => [l.rooms || l.run, l.n])); let ev = EVAL, best = null;
  // how good a layout is: loops without a route and crossings first, then loops over the limit, then floor left cold, then the number of loops
  const grade = (e, rt) => [rt.spir.filter(q => q.noRoute && !q.noWay).length + (rt.cross ? rt.cross.length : 0), rt.spir.filter(q => q.drawn > S.set.limit + 0.5).length, rt.cold ? Math.round(rt.cold.total) : 0, e.ports], better = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };
  for (let it = 0; it < 4; it++) { let rt; try { rt = routeAll(ctx, f, S.set, ev, mansArg, S.unit); } catch (e) { rt = { byp: {}, bypPath: {}, tags: {}, spir: [], man: [], cross: [] }; } ev.route = rt; ev.spir = rt.spir;
    const g = grade(ev, rt); if (!best || better(g, best.g)) best = { ev, g };   // a later pass that turns out worse does not replace an earlier, better one
    if (it === 3 || !rt.through) break;
    // the first pass only measures; lengths are judged once the loop count rests on measured routes; the last extra pass is only for a loop that is still too long
    const long = it === 0 ? [] : rt.spir.filter(q => q.drawn > S.set.limit + 0.5), apart = it === 2 ? [] : rt.spir.filter(q => q.noRoute && !q.noWay && (ev.loops[q.loop].rooms || []).length > 1); let again = long.length + apart.length; if (it === 2 && !long.length) break;
    for (const q of long.concat(apart)) { const l = ev.loops[q.loop]; if ((l.rooms || []).length > 1) for (const r of (q.unlinked && q.unlinked.length && !long.includes(q) ? q.unlinked : l.rooms)) adj.noMerge.push(r); else adj.bump[l.room] = (adj.bump[l.room] || 0) + 1; }   // a shared loop that could not reach one of its rooms lets only that room go
    if (it < 2) { const covQ = rt.spir.filter(q => q.byTransit), cov = covQ.filter(q => q.parts <= 1).map(q => q.room); if (cov.length) { adj.skip = (adj.skip || []).concat(cov); again++; }   // floor already covered by passing pipes: no loop of its own
      for (const q of covQ) if (q.parts > 1 && !lessDone[q.room]) { lessDone[q.room] = 1; adj.bump[q.room] = (adj.bump[q.room] || 0) - 1; again++; }   // one of several loops of a room has nothing left to heat: one loop fewer
      for (const cl of (rt.coldLeft || [])) if (cl.room >= 0 && !bumped[cl.room] && f.rooms[cl.room] && !f.rooms[cl.room].nfix) { bumped[cl.room] = 1; adj.bump[cl.room] = (adj.bump[cl.room] || 0) + 1; again++; } }   // a big piece of a room got no pipe: one more loop for that room
    adj.throughM = rt.through; adj.leadM = rt.leadOf; const ne = evalManifold(ctx, f, S.set, cells, true, adj); ne.skipped = (adj.skip || []).slice();
    if (!again && sig(ne) === sig(ev) && (it > 0 || !rt.spir.some(q => q.drawn > S.set.limit + 0.5))) break;
    ne.cells = cells; ne.paths = ne.loops.map(l => l.entry >= 0 ? pathTo(ctx, ne.dist, l.entry) : []); ev = ne; }
  EVAL = best ? best.ev : ev; EVAL.cen = null;
}
function chooseAlt(i) { const f = curFloor(), t = TOP && TOP.alts[i]; if (!t) return; pushUndo(); f.mans = t.mans.map(mm => ({ p: [mm.x, mm.y], dir: mm.dir, len: null })); changed(); }
/* lay the pipes once from a suggested position: how many loops find no way from there */
function tryAlt(ctx, f, alt) { try { const mans = alt.mans.map(m => ({ c: ctx.nearWalk(ctx.cellOf(m.x, m.y)), dir: m.dir })), cells = mans.map(m => m.c); if (cells.some(c => c < 0)) return null; const e = evalManifold(ctx, f, S.set, cells, true), rt = routeAll(ctx, f, S.set, e, mans, S.unit); return { fail: rt.spir.filter(q => q.noRoute && !q.noWay).length + (rt.cross ? rt.cross.length : 0) }; } catch (e) { return null; } }
function runRank(forcePairs) { const f = curFloor(); setStatus("מחשב חלופות…"); setTimeout(() => { const c2 = plan(); const rk = c2 ? rankManifolds(c2, f, S.set, S.unit, f.src || null, forcePairs, 6) : { singles: [], pairs: [], need: 0 }; const usePairs = !!forcePairs && rk.pairs.length > 0; TOP = { alts: usePairs ? rk.pairs : rk.singles, pairs: usePairs, need: rk.need };
    if (c2) { TOP.alts.forEach((a, i) => { a.rank0 = i; a.tried = tryAlt(c2, f, a); }); TOP.alts.sort((a, b) => ((a.tried ? a.tried.fail : 50) - (b.tried ? b.tried.fail : 50)) || a.rank0 - b.rank0); TOP.alts = TOP.alts.slice(0, 3); }   /* a position from which every loop finds its way comes before one where some do not */
    setStatus(""); if (!TOP.alts.length) flash("לא נמצא קיר מתאים. סמן ״לאפשר גם בחללי מגורים״, או מקם ידנית."); renderAll(); }, 30); }
function loopState(l) { return l.len > S.set.limit ? "חריגה" : l.len > S.set.target ? "אזהרה" : "תקין"; }
let S = fresh(), GEO = null, PBB = null, PROLE = null, clusters = [], clSel = new Set();
let view = { s: 1, x: 0, y: 0 }, cw = 0, ch = 0, dpr = 1, ctx = null, cv = null, COL = {};
let LAYER_ORDER = null, autoNote = "", tool = null, draft = [], sel = null, cursorPt = null, measure = null, splitA = null, undo = [], redo = [], drawQueued = false, snapPts = null;

const curFloor = () => S.floors[S.cur] || null;
const uid = () => "i" + (S.seq++);

/* ---------- geometry load ---------- */
function setGeo(geo) {
  GEO = geo; LAYER_ORDER = null; PBB = new Float64Array(geo.prims.length * 4);
  geo.prims.forEach((pr, i) => { const b = bboxOf(pr.p); PBB.set(b, i * 4); });
  let guessedNow = false; for (const l of geo.layers) if (!S.roles[l]) { S.roles[l] = geo.pdf ? "ignore" : guessRole(l); guessedNow = true; }
  if (guessedNow && geo.pdf) { S.pdf = true; if (geo.pages > 1) S.pdfPages = geo.pages; if (geo.wallGuess) { S.roles[geo.wallGuess] = "wall"; S.autoWall = geo.wallGuess; } }
  if (guessedNow && !geo.layers.some(l => S.roles[l] === "wall")) {   // no layer is named like a wall layer: take the one with the most line length
    const tot = {}, skip = /tag|תגית|text|כיתוב|כיחוב|dim|מידו|hatch|defpoints/i;
    for (const pr of geo.prims) { if (S.roles[geo.layers[pr.l]] !== "ignore" || skip.test(geo.layers[pr.l])) continue; let L = 0; for (let q = 0; q + 3 < pr.p.length; q += 2) L += Math.hypot(pr.p[q + 2] - pr.p[q], pr.p[q + 3] - pr.p[q + 1]); tot[pr.l] = (tot[pr.l] || 0) + L; }
    let best = -1; for (const k in tot) if (best < 0 || tot[k] > tot[best]) best = +k; if (best >= 0) { S.roles[geo.layers[best]] = "wall"; S.autoWall = geo.layers[best]; }
  }
  rolesChanged();
}
function rolesChanged() {
  PROLE = new Uint8Array(GEO.prims.length);
  const idx = { ignore: 0, fixture: 1, opening: 2, stairs: 3, wall: 4 };
  GEO.prims.forEach((pr, i) => { PROLE[i] = idx[S.roles[GEO.layers[pr.l]]] || 0; });
  clusters = clusterPlans(GEO, S.roles).concat(S.manualPlans || []); snapPts = null;
}
function allBBox() { let b = [1e30, 1e30, -1e30, -1e30]; for (let i = 0; i < PBB.length; i += 4) { if (!PROLE[i / 4] && clusters.length) continue; b[0] = Math.min(b[0], PBB[i]); b[1] = Math.min(b[1], PBB[i + 1]); b[2] = Math.max(b[2], PBB[i + 2]); b[3] = Math.max(b[3], PBB[i + 3]); } return b[0] < b[2] ? b : [0, 0, 1, 1]; }
function fit(b, m) {
  if (!cw || !ch) return; m = m == null ? 0.08 : m; const w = (b[2] - b[0]) || 1, h = (b[3] - b[1]) || 1;
  view.s = Math.min(cw / (w * (1 + 2 * m)), ch / (h * (1 + 2 * m)));
  view.x = (b[0] + b[2]) / 2 - cw / view.s / 2; view.y = (b[1] + b[3]) / 2 + ch / view.s / 2; redraw();
}
function fitStep() { if (!GEO) return; const f = curFloor(); if (S.step >= 3 && f) fit(f.bbox); else fit(allBBox(), 0.05); }

/* ---------- canvas ---------- */
function readColors() { const cs = getComputedStyle(document.documentElement); for (const k of ["paper", "ink", "muted", "wall", "fixture", "opening", "stairs", "ignore", "return", "supply", "pin", "surface", "line"]) COL[k] = cs.getPropertyValue("--" + k).trim(); COL.roomA = parseFloat(cs.getPropertyValue("--room-a")) || 0.2; }
function resize() { const r = cv.parentElement.getBoundingClientRect(); const first = !cw; dpr = window.devicePixelRatio || 1; cw = Math.max(50, r.width); ch = Math.max(50, r.height); cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); if (first) fitStep(); else redraw(); }
function redraw() { if (drawQueued) return; drawQueued = true; requestAnimationFrame(() => { drawQueued = false; draw(); }); }
const X = x => (x - view.x) * view.s, Y = y => (view.y - y) * view.s;
const WX = px => px / view.s + view.x, WY = py => view.y - py / view.s;
function pathPoly(g, pts) { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.closePath(); }
function label(g, text, x, y, color, bold) { g.font = (bold ? "600 " : "") + "13px 'IBM Plex Sans Hebrew', Heebo, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.lineWidth = 3; g.strokeStyle = COL.paper; g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y); }
function offsetLine(pts, d) {   // parallel polyline; d > 0 is to the left of the travel direction
  const p = []; for (const q of pts) { const l = p[p.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 1e-9) p.push(q); } const n = p.length, out = []; if (n < 2) return out;
  const nrm = i => { const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; };
  for (let i = 0; i < n; i++) { const n1 = nrm(Math.max(0, i - 1)), n2 = nrm(Math.min(n - 2, i)), den = 1 + n1[0] * n2[0] + n1[1] * n2[1], k = 1 / Math.max(0.3, den); out.push([p[i][0] + d * (n1[0] + n2[0]) * k, p[i][1] + d * (n1[1] + n2[1]) * k]); }
  return out;
}
function offsetVar(p, d) {   // like offsetLine, with its own distance at every point
  const n = p.length, out = []; if (n < 2) return out; const nrm = i => { const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; };
  for (let i = 0; i < n; i++) { const n1 = nrm(Math.max(0, i - 1)), n2 = nrm(Math.min(n - 2, i)), den = 1 + n1[0] * n2[0] + n1[1] * n2[1], k = 1 / Math.max(0.3, den); out.push([p[i][0] + d[i] * (n1[0] + n2[0]) * k, p[i][1] + d[i] * (n1[1] + n2[1]) * k]); }
  return out;
}
function pairLines(lead, gNear, gFar, L0) {   // [one pipe, the other]: gNear apart for the first L0 of the way, then widening to gFar
  const pts = []; for (const q of lead) { const l = pts[pts.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 1e-9) pts.push(q); } if (pts.length < 2) return [[], []];
  if (!(L0 > 0) || gFar <= gNear) return [offsetLine(pts, gFar / 2), offsetLine(pts, -gFar / 2)];
  const T = (gFar - gNear) * 1.5, cuts = [L0, L0 + T], full = [pts[0]], s = [0]; let acc = 0;
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (const cu of cuts) if (cu > acc + 1e-9 && cu < acc + L - 1e-9) { const t = (cu - acc) / L; full.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); s.push(cu); } acc += L; full.push(b); s.push(acc); }
  const half = v => (v <= L0 ? gNear : v >= L0 + T ? gFar : gNear + (gFar - gNear) * (v - L0) / T) / 2, d = s.map(half);
  return [offsetVar(full, d), offsetVar(full, d.map(v => -v))];
}
function loopCenter(l, i) {   // manifold -> room entry, and for Bypass onward along the wall to the turning point
  const rt = EVAL.route && EVAL.route.byp[i], lead = l.kind === "bypass" && rt && rt.length > 1 ? rt : (EVAL.paths[i] || []).slice().reverse(); if (l.kind !== "bypass") return lead;
  const sm = PLAN.runs[l.run] && PLAN.runs[l.run].samples; if (!sm || !l.path) return lead; const seg = l.path.map(k => [sm[k].x, sm[k].y]);
  const all = lead.concat(seg); return all.length > 2 ? openSimplify(all) : all;
}
function loopSide(l, c) {   // which side of a Bypass line faces the room (the return pipe runs there)
  if (c.length < 2) return 1; const a = c[c.length - 2], b = c[c.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, t = 20 / S.unit, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const k = PLAN.cellOf(mx + nx * t, my + ny * t); return k >= 0 && PLAN.pipe[k] ? 1 : -1;
}
function draw() {
  const g = ctx; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch); if (!GEO) return;
  g.direction = "rtl"; g.lineJoin = "round"; g.lineCap = "round";
  const vx0 = view.x, vx1 = view.x + cw / view.s, vy1 = view.y, vy0 = view.y - ch / view.s;
  const f = curFloor(), unit = S.unit;
  // pin grid of the installation panel (5 cm)
  if (S.step >= 4 && f && unit) {
    const st = 5 / unit, px = st * view.s;
    if (px >= 7) { g.fillStyle = COL.pin; const r = px > 14 ? 1.5 : 1; const x0 = f.bbox[0] + Math.ceil((vx0 - f.bbox[0]) / st) * st, y0 = f.bbox[1] + Math.ceil((vy0 - f.bbox[1]) / st) * st;
      for (let x = x0; x <= vx1; x += st) for (let y = y0; y <= vy1; y += st) g.fillRect(X(x) - r / 2, Y(y) - r / 2, r, r); }
  }
  // plan geometry by role
  const styles = [[COL.ignore, 0.6], [COL.fixture, 0.8], [COL.opening, 1], [COL.stairs, 0.8], [COL.wall, 1.5]];
  for (let role = (S.step <= 1 ? 0 : 1); role < 5; role++) {
    g.beginPath();
    for (let i = 0; i < GEO.prims.length; i++) {
      if (PROLE[i] !== role) continue; const k = i * 4;
      if (PBB[k + 2] < vx0 || PBB[k] > vx1 || PBB[k + 3] < vy0 || PBB[k + 1] > vy1) continue;
      const p = GEO.prims[i].p; g.moveTo(X(p[0]), Y(p[1])); for (let q = 2; q < p.length; q += 2) g.lineTo(X(p[q]), Y(p[q + 1]));
    }
    g.strokeStyle = styles[role][0]; g.lineWidth = styles[role][1]; g.globalAlpha = (S.step >= 4 && role < 4) ? 0.6 : 1; g.stroke(); g.globalAlpha = 1;
  }
  // plan clusters (floors step)
  if (S.step === 2) clusters.forEach((b, i) => {
    const on = clSel.has(i); g.setLineDash(on ? [] : [6, 5]); g.lineWidth = on ? 2.5 : 1.2; g.strokeStyle = on ? COL.supply : COL.return;
    const m = 6 / view.s; g.strokeRect(X(b[0] - m), Y(b[3] + m), (b[2] - b[0] + 2 * m) * view.s, (b[3] - b[1] + 2 * m) * view.s); g.setLineDash([]);
    label(g, "תוכנית " + (i + 1), X((b[0] + b[2]) / 2), Y(b[3]) - 14, on ? COL.supply : COL.return, true);
  });
  if (S.step >= 2) S.floors.forEach((fl, i) => { if (S.step > 2 && i !== S.cur) return; if (S.step === 2) { g.lineWidth = 2; g.strokeStyle = COL.ink; const b = fl.bbox; g.strokeRect(X(b[0]), Y(b[3]), (b[2] - b[0]) * view.s, (b[3] - b[1]) * view.s); label(g, fl.name, X((b[0] + b[2]) / 2), Y(b[1]) + 14, COL.ink, true); } });
  // rooms and blocked zones
  if (S.step >= 4 && f) {
    f.rooms.forEach((r, i) => {
      const c = ROOM_COLORS[r.c % ROOM_COLORS.length], on = (sel && sel.id === r.id) || (S.step === 4 && multi.includes(r.id));
      pathPoly(g, r.pts); g.globalAlpha = r.heated ? COL.roomA : COL.roomA * 0.35; g.fillStyle = r.heated ? c : COL.muted; g.fill(); g.globalAlpha = 1;
      g.lineWidth = on ? 3 : 1.5; g.strokeStyle = on ? COL.supply : c; if (!r.heated) g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]);
    });
    f.zones.forEach(z => {
      const on = sel && sel.id === z.id; pathPoly(g, z.pts);
      if (z.pass) { g.globalAlpha = 0.25; g.fillStyle = "#2e7d32"; g.fill(); g.globalAlpha = 1; g.lineWidth = on ? 3 : 1.8; g.strokeStyle = "#2e7d32"; g.setLineDash([6, 3]); g.stroke(); g.setLineDash([]); if (S.step === 7 && !on) { const c = centroid(z.pts); label(g, "פריצה", X(c[0]), Y(c[1]), "#2e7d32", false); } return; }
      if (z.blocked) { g.globalAlpha = 0.28; g.fillStyle = COL.supply; g.fill(); g.globalAlpha = 1; }
      g.lineWidth = on ? 3 : 1.2; g.strokeStyle = COL.supply; g.setLineDash(z.blocked ? [] : [3, 4]); g.globalAlpha = z.blocked || S.step === 7 ? 1 : 0.35; g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      if (S.step === 7 && z.blocked && !on) { const c = centroid(z.pts); label(g, zoneLabel(z), X(c[0]), Y(c[1]), COL.supply, false); }
    });
    if (S.step !== 7) f.rooms.forEach(r => { const bb = bboxOf(r.pts.flat()), w = (bb[2] - bb[0]) * view.s, h = (bb[3] - bb[1]) * view.s; if (w < 46 || h < 22) return; const c = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2], two = unit && h >= 44;
      label(g, r.name, X(c[0]), Y(c[1]) - (two ? 8 : 0), COL.ink, true); if (two) label(g, fmt(polyArea(r.pts) * unit * unit / 1e4, 1) + " מ״ר", X(c[0]), Y(c[1]) + 9, COL.muted, false); });
  }
  // stage 2: Bypass path, transit paths, manifold and heat source
  if (S.step >= 8 && f && PLAN && !PLAN.error) {
    const line = (pts, col, w, dash, alpha) => { if (!pts || pts.length < 2) return; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.globalAlpha = alpha == null ? 1 : alpha; g.stroke(); g.setLineDash([]); g.globalAlpha = 1; };
    const rt = EVAL && S.step >= 9 ? EVAL.route : null, gap = Math.max(5 / unit, 3 / view.s), DD = [7, 3, 2, 3];
    const PAL = ["#c0392b", "#1f5fa8", "#2e7d32", "#8e44ad", "#d35400", "#00838f", "#ad1457", "#5d4037", "#827717", "#283593", "#00695c", "#bf360c", "#4527a0", "#558b2f"], BYC = "#37474f";
    // pipes are drawn with their bends: every corner is rounded with the bend radius
    const rline = (pts, col, w, rad, dash) => { if (!pts || pts.length < 2) return; g.beginPath(); g.moveTo(X(pts[0][0]), Y(pts[0][1]));
      for (let i = 1; i < pts.length - 1; i++) { const a = pts[i - 1], b = pts[i], c = pts[i + 1], r = Math.min(rad, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, Math.hypot(c[0] - b[0], c[1] - b[1]) / 2) * view.s; if (r > 0.6) g.arcTo(X(b[0]), Y(b[1]), X(c[0]), Y(c[1]), r); else g.lineTo(X(b[0]), Y(b[1])); }
      const e = pts[pts.length - 1]; g.lineTo(X(e[0]), Y(e[1])); g.strokeStyle = col; g.lineWidth = w; g.lineJoin = "round"; g.setLineDash(dash || []); g.stroke(); g.setLineDash([]); };
    const tagBox = (txt, wx, wy, col) => { g.font = "600 11px 'IBM Plex Sans Hebrew', sans-serif"; const tw = g.measureText(txt).width + 10, x = X(wx), y = Y(wy); g.fillStyle = COL.surface; g.strokeStyle = col || COL.ink; g.lineWidth = 1.5; g.beginPath(); if (g.roundRect) g.roundRect(x - tw / 2, y - 9, tw, 18, 4); else g.rect(x - tw / 2, y - 9, tw, 18); g.fill(); g.stroke(); g.fillStyle = COL.ink; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(txt, x, y + 0.5); };
    if (EVAL && !rt) {   // manifold step: a quick preview along the shortest paths
      if (!EVAL.cen) { EVAL.cen = EVAL.loops.map((l, i) => loopCenter(l, i)); EVAL.side = EVAL.loops.map((l, i) => l.kind === "bypass" ? loopSide(l, EVAL.cen[i]) : 1); }
      EVAL.loops.forEach((l, i) => { const c = EVAL.cen[i]; if (!c || c.length < 2) return; const byp = l.kind === "bypass", sup = byp ? c : offsetLine(c, gap / 2), ret = byp ? offsetLine(c, EVAL.side[i] * gap) : offsetLine(c, -gap / 2); if (ret.length < 2) return;
        line(ret, COL.return, 1.4, DD, 0.8); line(sup, COL.supply, 1.4, null, 0.8); const e1 = sup[sup.length - 1], e2 = ret[ret.length - 1]; line([e1, e2], COL.supply, 1.4, null, 0.8); });
    } else if (rt) {
      const labels = [], RB = 8 / unit, RL = 4 / unit, d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      const elbow = (A, Ap, B) => { if (!A || !B || Math.abs(A[0] - B[0]) < 1e-6 || Math.abs(A[1] - B[1]) < 1e-6) return []; const hz = Ap ? Math.abs(A[0] - Ap[0]) >= Math.abs(A[1] - Ap[1]) : true; return [hz ? [B[0], A[1]] : [A[0], B[1]]]; };   // from the end of a lane to a point, by a square corner
      // Bypass loops: out of their own pair of ports, to the wall, along it, and back the same way
      EVAL.loops.forEach((l, i) => { if (l.kind !== "bypass") return; const sm = PLAN.runs[l.run] && PLAN.runs[l.run].samples; if (!sm || !l.path) return; const run = ((rt.bypPath && rt.bypPath[i]) || l.path).map(k => [sm[k].x, sm[k].y]);
        const rs = run.length > 2 ? openSimplify(run) : run; if (rs.length < 2) return; const rr = offsetLine(rs, loopSide(l, rs) * gap), bl = rt.byp[i]; let sl = [], rl = [], leadLen = 0;
        if (bl && bl.pa && bl.pa.length > 1) { const q1 = bl.pa[bl.pa.length - 1], q2 = bl.pb[bl.pb.length - 1]; if (d2(q1, rs[0]) <= d2(q2, rs[0])) { sl = bl.pa; rl = bl.pb; } else { sl = bl.pb; rl = bl.pa; } leadLen = polyLen(bl.lead || []); }
        const e1 = rs[rs.length - 1], e2 = rr[rr.length - 1]; rline(squareUp(rl.concat(rr, [e1])), BYC, 1.5, RB, DD); rline(squareUp(sl.concat(rs)), BYC, 1.5, RB);
        const dl = 2 * (leadLen + polyLen(rs)) * unit / 100, mid = rs[(rs.length / 2) | 0]; labels.push([(rt.tags[i] || "B") + " · " + fmt(dl, 0) + " מ׳", mid[0], mid[1], BYC]); });
      // room loops, each in its own colour: the pair of pipes from the manifold, then the pattern in the room
      if (S.step >= 10) rt.spir.forEach((q, qi) => { const col = PAL[qi % PAL.length], sp = ((f.rooms[q.room] && f.rooms[q.room].sp) || S.set.spacing) / unit; let lc = null; (q.segs || [q]).forEach(sg => { let a = sg.pa || [], b = sg.pb || []; if (!sg.pa && sg.lead && sg.lead.length > 1) { a = offsetLine(sg.lead, gap / 2); b = offsetLine(sg.lead, -gap / 2); }
          if (sg.tail && sg.tail.length > 1) { a = squareUp(a.concat(offsetLine(sg.tail, gap / 2))); b = squareUp(b.concat(offsetLine(sg.tail, -gap / 2))); }
          const E = sg.lead && sg.lead.length ? sg.lead[sg.lead.length - 1] : null;
          if (sg.pat && sg.pat.length > 1) { const p0 = sg.pat[0], p1 = sg.pat[sg.pat.length - 1]; let s1 = a, s2 = b; if (a.length && b.length && d2(a[a.length - 1], p0) + d2(b[b.length - 1], p1) > d2(b[b.length - 1], p0) + d2(a[a.length - 1], p1)) { s1 = b; s2 = a; }
            const e1 = s1.length ? elbow(s1[s1.length - 1], s1[s1.length - 2], p0) : [], e2 = s2.length ? elbow(s2[s2.length - 1], s2[s2.length - 2], p1) : [];
            rline(squareUp(s1.concat(e1, sg.pat, e2, s2.slice().reverse())), col, 1.5, Math.min(sp / 2, RB)); if (!lc) lc = sg.pat[(sg.pat.length / 2) | 0]; }
          else { const sEnd = a.length ? [a[a.length - 1]] : (E ? [E] : []), rEnd = b.length ? [b[b.length - 1]] : (E ? [E] : []); const es = sg.sup.length && a.length ? elbow(a[a.length - 1], a[a.length - 2], sg.sup[0]) : [], er = sg.ret.length && b.length ? elbow(b[b.length - 1], b[b.length - 2], sg.ret[sg.ret.length - 1]) : [];
            rline(b, col, 1.4, RL); rline(a, col, 1.4, RL); if (sg.ret.length) rline(squareUp(sg.ret.concat(er, rEnd)), col, 1.4, Math.min(sp / 2, RB), DD); rline(squareUp(sEnd.concat(es, sg.sup, sg.ret.length ? [sg.ret[0]] : rEnd)), col, 1.4, Math.min(sp / 2, RB)); if (!lc) lc = sg.sup.length ? sg.sup[sg.sup.length - 1] : E; } });
        if (lc) labels.push([(q.tag || "F") + " · " + fmt(q.drawn, 0) + " מ׳", lc[0], lc[1], col]); });
      if (rt.cold) for (const q of rt.cold.patches) { g.beginPath(); g.arc(X(q.x), Y(q.y), Math.max(8, Math.sqrt(q.m2 / Math.PI) * 100 / unit * view.s), 0, 6.3); g.strokeStyle = "#1f5fa8"; g.lineWidth = 1.5; g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]); }   // floor far from any pipe
      if (rt.cross) for (const q of rt.cross) { g.beginPath(); g.arc(X(q[0]), Y(q[1]), 6, 0, 6.3); g.strokeStyle = COL.warn || "#b45309"; g.lineWidth = 2; g.stroke(); }   // self-check: where two loops cross
      { const placed = []; g.font = "600 11px 'IBM Plex Sans Hebrew', sans-serif";
        for (const t of labels) { const tw = g.measureText(t[0]).width + 10, x = X(t[1]), y = Y(t[2]); let dx = 0, dy = 0;
          for (const o of [[0, 0], [0, -22], [0, 22], [0, -44], [0, 44], [tw + 6, 0], [-tw - 6, 0], [tw + 6, -22], [-tw - 6, 22]]) { const bx = x + o[0], by = y + o[1]; if (!placed.some(q => Math.abs(q[0] - bx) < (q[2] + tw) / 2 + 2 && Math.abs(q[1] - by) < 20)) { dx = o[0]; dy = o[1]; break; } }
          placed.push([x + dx, y + dy, tw]); tagBox(t[0], t[1] + dx / view.s, t[2] - dy / view.s, t[3]); } }
    }
    PLAN.runs.forEach((r, i) => { if (r.off) line(r.pts, COL.muted, 2, [5, 5], 0.8); else if (!EVAL) line(r.pts, COL.supply, 2, [6, 5], 0.6); if (S.step === 9) { const p = r.pts[(r.pts.length / 2) | 0]; label(g, "קטע " + (i + 1), X(p[0]), Y(p[1]) - 12, r.off ? COL.muted : COL.supply, true); } });
    if (S.step === 8 && TOP) TOP.alts.forEach((t, i) => t.mans.forEach(mm => { const x = X(mm.x), y = Y(mm.y); g.beginPath(); g.arc(x, y, 12, 0, 6.3); g.fillStyle = COL.return; g.fill(); g.lineWidth = 2; g.strokeStyle = COL.paper; g.stroke(); g.font = "600 13px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = COL.surface; g.fillText(String(i + 1), x, y + 0.5); }));
    if (f.src) { const x = X(f.src[0]), y = Y(f.src[1]); g.fillStyle = COL.return; g.fillRect(x - 7, y - 7, 14, 14); g.lineWidth = 2; g.strokeStyle = COL.paper; g.strokeRect(x - 7, y - 7, 14, 14); label(g, "מקור חום", x, y - 18, COL.return, true); }
    mansOf(f).forEach((m, i) => { const bar = rt && rt.man && rt.man[i];
      if (bar) { g.beginPath(); g.moveTo(X(bar.a[0]), Y(bar.a[1])); g.lineTo(X(bar.b[0]), Y(bar.b[1])); g.strokeStyle = COL.ink; g.lineWidth = Math.max(5, 8 / unit * view.s); g.lineCap = "butt"; g.stroke(); const mx = (bar.a[0] + bar.b[0]) / 2, my = (bar.a[1] + bar.b[1]) / 2, off = 16 / view.s; label(g, (f.mans.length > 1 ? "סעפת " + (i + 1) : "סעפת") + " · " + (EVAL.portsBy[i] || 0), X(bar.horiz ? mx : mx - bar.out * off), Y(bar.horiz ? my - bar.out * off : my), COL.ink, true); return; }
      const r = manRect(f, i), w = Math.max(7, (r[2] - r[0]) * view.s), h = Math.max(7, (r[3] - r[1]) * view.s), x = X(m.p[0]), y = Y(m.p[1]); g.fillStyle = COL.supply; g.fillRect(x - w / 2, y - h / 2, w, h); g.lineWidth = 2; g.strokeStyle = COL.paper; g.strokeRect(x - w / 2, y - h / 2, w, h);
      label(g, (f.mans.length > 1 ? "סעפת " + (i + 1) : "סעפת") + (EVAL ? " · " + (EVAL.portsBy[i] || 0) : ""), x, y - h / 2 - 11, COL.supply, true); });
  }
  // dimensions of the selected rectangle
  if ((S.step === 4 || S.step === 7) && unit) { const o = selShape(), r = o && rectOf(o.pts); if (r) {
    const g2 = gapsOf(r), mx = (r.x0 + r.x1) / 2, my = (r.y0 + r.y1) / 2; g.strokeStyle = COL.supply; g.lineWidth = 1; g.setLineDash([4, 3]);
    const gap = (x0, y0, x1, y1, v) => { if (v == null || v * unit < 1 || v * unit > 3000) return; g.beginPath(); g.moveTo(X(x0), Y(y0)); g.lineTo(X(x1), Y(y1)); g.stroke(); label(g, fmt(v * unit, 0), X((x0 + x1) / 2), Y((y0 + y1) / 2), COL.supply, true); };
    gap(r.x0, my, r.x0 - (g2.l || 0), my, g2.l); gap(r.x1, my, r.x1 + (g2.r || 0), my, g2.r); gap(mx, r.y0, mx, r.y0 - (g2.b || 0), g2.b); gap(mx, r.y1, mx, r.y1 + (g2.t || 0), g2.t); g.setLineDash([]);
    if ((r.x1 - r.x0) * view.s > 50) label(g, fmt((r.x1 - r.x0) * unit, 0), X(mx), Y(r.y1) + 11, COL.supply, false);
    if ((r.y1 - r.y0) * view.s > 30) label(g, fmt((r.y1 - r.y0) * unit, 0), X(r.x0) + 16, Y(my), COL.supply, false);
  } }
  // plan texts
  const refW = clusters.length ? Math.max.apply(null, clusters.map(b => b[2] - b[0])) : 0;
  if ((S.step <= 3 || (f && !f.rooms.length)) && refW * view.s > 300) { for (const t of GEO.texts) { if (t.x < vx0 || t.x > vx1 || t.y < vy0 || t.y > vy1 || t.t.length > 24 || /[=\/]/.test(t.t)) continue; label(g, t.t, X(t.x), Y(t.y), COL.muted, false); } }
  // draft shape
  if (draft.length) {
    g.beginPath(); draft.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])));
    if ((tool === "rect" || tool === "plan") && cursorPt && draft.length === 1) { const a = draft[0]; g.rect(X(a[0]), Y(a[1]), (cursorPt[0] - a[0]) * view.s, -(cursorPt[1] - a[1]) * view.s); }
    else if (cursorPt) g.lineTo(X(cursorPt[0]), Y(cursorPt[1]));
    g.lineWidth = 2; g.strokeStyle = COL.supply; g.setLineDash([6, 4]); g.stroke(); g.setLineDash([]);
    g.fillStyle = COL.supply; for (const p of draft) { g.beginPath(); g.arc(X(p[0]), Y(p[1]), 4, 0, 6.3); g.fill(); }
  }
  if (measure && measure.length) { g.strokeStyle = COL.supply; g.fillStyle = COL.supply; g.lineWidth = 2; g.beginPath(); measure.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.stroke(); for (const p of measure) { g.beginPath(); g.arc(X(p[0]), Y(p[1]), 5, 0, 6.3); g.fill(); } }
  if (splitA) { g.fillStyle = COL.supply; g.beginPath(); g.arc(X(splitA.p[0]), Y(splitA.p[1]), 5, 0, 6.3); g.fill(); }
  if (cursorPt && tool) { g.strokeStyle = COL.supply; g.lineWidth = 1.5; const x = X(cursorPt[0]), y = Y(cursorPt[1]); g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.moveTo(x, y - 9); g.lineTo(x, y + 9); g.stroke(); }
}

/* ---------- snapping ---------- */
let wallSegs = null;
function buildSnap() {
  snapPts = []; wallSegs = []; const f = curFloor(); const b = f ? f.bbox : allBBox(); const m = (b[2] - b[0]) * 0.05;
  GEO.prims.forEach((pr, i) => { if (PROLE[i] !== 4) return; const k = i * 4; if (PBB[k + 2] < b[0] - m || PBB[k] > b[2] + m || PBB[k + 3] < b[1] - m || PBB[k + 1] > b[3] + m) return; for (let q = 0; q < pr.p.length; q += 2) snapPts.push(pr.p[q], pr.p[q + 1]); for (let q = 0; q + 3 < pr.p.length; q += 2) wallSegs.push(pr.p[q], pr.p[q + 1], pr.p[q + 2], pr.p[q + 3]); });
}
/* ---------- dimensions of rectangles ---------- */
function rectOf(pts) {
  if (!pts || pts.length !== 4) return null; const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), tol = 1e-7 * (Math.abs(x1) + Math.abs(y1) + 1);
  if (x1 - x0 <= tol || y1 - y0 <= tol) return null;
  for (const p of pts) if ((Math.abs(p[0] - x0) > tol && Math.abs(p[0] - x1) > tol) || (Math.abs(p[1] - y0) > tol && Math.abs(p[1] - y1) > tol)) return null;
  return { x0, y0, x1, y1 };
}
function rayHit(px, py, dx, dy) {
  if (!snapPts) buildSnap(); const tol = 0.5 / (S.unit || 1); let best = null;
  for (let i = 0; i < wallSegs.length; i += 4) {
    let ax = wallSegs[i], ay = wallSegs[i + 1], bx = wallSegs[i + 2], by = wallSegs[i + 3], p = px, q = py, d = dx;
    if (dy) { let t = ax; ax = ay; ay = t; t = bx; bx = by; by = t; p = py; q = px; d = dy; }   // swap axes so the ray always runs along "x"
    const lo = Math.min(ay, by), hi = Math.max(ay, by); if (q < lo - tol || q > hi + tol) continue; let x;
    if (hi - lo < tol) { const sl = Math.min(ax, bx), sh = Math.max(ax, bx); if (d < 0) { if (sl > p + tol) continue; x = Math.min(p, sh); } else { if (sh < p - tol) continue; x = Math.max(p, sl); } }
    else x = ax + (q - ay) / (by - ay) * (bx - ax);
    const dist = (x - p) * d; if (dist >= -tol && (best == null || dist < best)) best = Math.max(0, dist);
  }
  return best;
}
function gapsOf(r) {
  const side = (fx, fy, dx, dy) => { let best = null; for (const t of [0.15, 0.5, 0.85]) { const h = rayHit(fx(t), fy(t), dx, dy); if (h != null && (best == null || h < best)) best = h; } return best; };
  return { l: side(() => r.x0, t => r.y0 + t * (r.y1 - r.y0), -1, 0), r: side(() => r.x1, t => r.y0 + t * (r.y1 - r.y0), 1, 0), b: side(t => r.x0 + t * (r.x1 - r.x0), () => r.y0, 0, -1), t: side(t => r.x0 + t * (r.x1 - r.x0), () => r.y1, 0, 1) };
}
function selShape() { const f = curFloor(); if (!f || !sel) return null; return (S.step === 7 ? f.zones : f.rooms).find(o => o.id === sel.id) || null; }
function setRect(o, r) { o.pts = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]]; }
function editDim(key, cmVal) {
  const o = selShape(), r = o && rectOf(o.pts); if (!r || !(cmVal >= 0) || !isFinite(cmVal)) { renderAll(); return; }
  const v = cmVal / S.unit, g = gapsOf(r); pushUndo();
  if (key === "w") { if (v <= 0) return; if (g.r != null && (g.l == null || g.r < g.l)) r.x0 = r.x1 - v; else r.x1 = r.x0 + v; }
  else if (key === "h") { if (v <= 0) return; if (g.t != null && (g.b == null || g.t < g.b)) r.y0 = r.y1 - v; else r.y1 = r.y0 + v; }
  else if (key === "l" && g.l != null) { const d = v - g.l; r.x0 += d; r.x1 += d; }
  else if (key === "r" && g.r != null) { const d = g.r - v; r.x0 += d; r.x1 += d; }
  else if (key === "b" && g.b != null) { const d = v - g.b; r.y0 += d; r.y1 += d; }
  else if (key === "t" && g.t != null) { const d = g.t - v; r.y0 += d; r.y1 += d; }
  setRect(o, r); changed();
}
function rectFromCorner(wCm, hCm, qx, qy) {
  if (!(wCm > 0) || !(hCm > 0) || draft.length !== 1) return; const a = draft[0], w = wCm / S.unit * qx, h = hCm / S.unit * qy;
  addShape([[Math.min(a[0], a[0] + w), Math.min(a[1], a[1] + h)], [Math.max(a[0], a[0] + w), Math.min(a[1], a[1] + h)], [Math.max(a[0], a[0] + w), Math.max(a[1], a[1] + h)], [Math.min(a[0], a[0] + w), Math.max(a[1], a[1] + h)]]);
}
function numField(labelText, val, onset, dis) {
  const inp = el("input", { type: "number", inputmode: "decimal", step: "0.1", min: "0", value: val == null ? "" : String(Math.round(val * 10) / 10), disabled: dis, "aria-label": labelText + " בסנטימטרים", onchange: e => onset(parseFloat(e.target.value)), onkeydown: e => { if (e.key === "Enter") e.target.blur(); } });
  return el("label", { class: "dimf" }, el("span", { text: labelText }), inp);
}
function dimCard(p) {
  const u = S.unit;
  if (tool === "rect" && draft.length === 1) {
    const w = numField("רוחב", null, () => { }), h = numField("גובה", null, () => { }); const mk = (qx, qy) => () => rectFromCorner(parseFloat($("input", w).value), parseFloat($("input", h).value), qx, qy);
    put(p, el("div", { class: "dims" }, el("strong", { text: "מלבן לפי מידות, בס״מ" }), el("div", { class: "dimgrid" }, w, h),
      el("div", { class: "row" }, el("span", { class: "num", text: "לאיזה כיוון מהפינה שסומנה:" }), el("button", { class: "btn small", "aria-label": "למעלה ושמאלה", onclick: mk(-1, 1) }, "↖"), el("button", { class: "btn small", "aria-label": "למעלה וימינה", onclick: mk(1, 1) }, "↗"), el("button", { class: "btn small", "aria-label": "למטה ושמאלה", onclick: mk(-1, -1) }, "↙"), el("button", { class: "btn small", "aria-label": "למטה וימינה", onclick: mk(1, -1) }, "↘"))));
    return;
  }
  const o = selShape(); if (!o) return; const r = rectOf(o.pts);
  if (!r) { const bb = bboxOf(o.pts.flat()); put(p, el("div", { class: "dims" }, el("strong", { text: "מידות: " + (o.kind ? zoneLabel(o) : o.name) }), el("div", { class: "num", text: "גודל כולל " + fmt((bb[2] - bb[0]) * u, 0) + " × " + fmt((bb[3] - bb[1]) * u, 0) + " ס״מ. עריכת מידות זמינה למלבנים." }))); return; }
  const g = gapsOf(r), cmv = v => v == null ? null : v * u;
  put(p, el("div", { class: "dims" }, el("strong", { text: "מידות: " + (o.kind ? zoneLabel(o) : o.name) + ", בס״מ" }),
    el("div", { class: "dimgrid" }, numField("רוחב", (r.x1 - r.x0) * u, v => editDim("w", v)), numField("גובה", (r.y1 - r.y0) * u, v => editDim("h", v))),
    el("div", { class: "num", text: "מרחק מהקיר הקרוב בכל צד:" }),
    el("div", { class: "dimgrid" }, numField("מימין", cmv(g.r), v => editDim("r", v), g.r == null), numField("משמאל", cmv(g.l), v => editDim("l", v), g.l == null), numField("מלמעלה", cmv(g.t), v => editDim("t", v), g.t == null), numField("מלמטה", cmv(g.b), v => editDim("b", v), g.b == null))));
}
function snap(wx, wy) {
  if (!snapPts) buildSnap(); const tol = 14 / view.s; let best = null, bd = tol;
  const test = (x, y) => { const d = Math.hypot(x - wx, y - wy); if (d < bd) { bd = d; best = [x, y]; } };
  for (let i = 0; i < snapPts.length; i += 2) if (Math.abs(snapPts[i] - wx) < tol && Math.abs(snapPts[i + 1] - wy) < tol) test(snapPts[i], snapPts[i + 1]);
  const f = curFloor(); if (f) { for (const r of f.rooms) for (const p of r.pts) test(p[0], p[1]); for (const z of f.zones) for (const p of z.pts) test(p[0], p[1]); }
  if (best) return best;
  let x = wx, y = wy;
  if (S.unit && f) { const st = 5 / S.unit; x = f.bbox[0] + Math.round((wx - f.bbox[0]) / st) * st; y = f.bbox[1] + Math.round((wy - f.bbox[1]) / st) * st; }
  if (tool === "poly" && draft.length) { const p = draft[draft.length - 1]; if (Math.abs(x - p[0]) < Math.abs(y - p[1])) x = p[0]; else y = p[1]; }
  return [x, y];
}

/* ---------- pointer input ---------- */
const ptrs = new Map(); let gesture = null;
function onDown(e) { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY, sx: e.offsetX, sy: e.offsetY, moved: false }); if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gesture = { d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s, wx: WX((a.x + b.x) / 2), wy: WY((a.y + b.y) / 2) }; } }
function onMove(e) {
  const p = ptrs.get(e.pointerId);
  if (!p) { if (tool && e.pointerType === "mouse") { cursorPt = tool === "plan" ? [WX(e.offsetX), WY(e.offsetY)] : snap(WX(e.offsetX), WY(e.offsetY)); redraw(); } return; }
  const dx = e.offsetX - p.x, dy = e.offsetY - p.y; p.x = e.offsetX; p.y = e.offsetY;
  if (Math.hypot(p.x - p.sx, p.y - p.sy) > 7) p.moved = true;
  if (ptrs.size === 1 && p.moved) { view.x -= dx / view.s; view.y += dy / view.s; redraw(); }
  else if (ptrs.size === 2 && gesture) { const [a, b] = [...ptrs.values()]; a.moved = b.moved = true; const d = Math.hypot(a.x - b.x, a.y - b.y) || 1; view.s = gesture.s * d / gesture.d; const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; view.x = gesture.wx - mx / view.s; view.y = gesture.wy + my / view.s; redraw(); }
}
function onUp(e) { const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId); if (ptrs.size < 2) gesture = null; if (p && !p.moved && ptrs.size === 0 && e.type === "pointerup") tap(WX(p.x), WY(p.y), e); }
function onWheel(e) { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }
function zoomAt(px, py, k) { const wx = WX(px), wy = WY(py); view.s *= k; view.x = wx - px / view.s; view.y = wy + py / view.s; redraw(); }

/* ---------- actions ---------- */
function snap0() { return JSON.stringify({ floors: S.floors, seq: S.seq, roles: S.roles, unit: S.unit, unitOk: S.unitOk, cur: S.cur, set: S.set, manualPlans: S.manualPlans || [] }); }
function histButtons() { const u = $("#undo"), r = $("#redo"); if (!u || !r) return; u.disabled = !(undo.length || draft.length || splitA || (measure && measure.length)); r.disabled = !redo.length; }
function pushUndo() { undo.push(snap0()); if (undo.length > 60) undo.shift(); redo = []; histButtons(); }
function commitName(e) { const s0 = e.target._snap; if (s0 && s0 !== snap0()) { undo.push(s0); redo = []; histButtons(); } e.target._snap = snap0(); }
function applySnap(u) { const o = JSON.parse(u), rc = !!o.roles && JSON.stringify(o.roles) !== JSON.stringify(S.roles); S.floors = o.floors; S.seq = o.seq; if (o.roles) S.roles = o.roles; if (o.set) S.set = o.set; const mpc = JSON.stringify(o.manualPlans || []) !== JSON.stringify(S.manualPlans || []); S.manualPlans = o.manualPlans || []; if (mpc && GEO && !rc) rolesChanged(); S.unit = o.unit; S.unitOk = !!o.unitOk && !!S.floors.length; S.cur = Math.max(0, Math.min(o.cur || 0, S.floors.length - 1)); if (rc && GEO) rolesChanged(); if (sel && !selShape()) sel = null; changed(); }
function doUndo() {
  if (draft.length) { draft.pop(); if (!draft.length) cursorPt = null; renderAll(); return; }
  if (splitA) { splitA = null; renderAll(); return; }
  if (measure && measure.length) { measure.pop(); renderAll(); return; }
  const u = undo.pop(); if (!u) return; redo.push(snap0()); cancelTool(); applySnap(u);
}
function doRedo() { const u = redo.pop(); if (!u) return; undo.push(snap0()); cancelTool(); applySnap(u); }
function changed() { snapPts = null; renderAll(); scheduleSave(); }
function setTool(t) { tool = tool === t ? null : t; draft = []; cursorPt = null; splitA = null; measure = tool === "measure" ? [] : null; renderAll(); }
let multi = [];   // rooms picked together (Ctrl + click), for merging
function mergeSelected() {
  const f = curFloor(); if (!f) return; const ids = multi.filter(id => f.rooms.some(r => r.id === id));
  if (ids.length < 2) { multi = []; setTool("merge"); flash("בוחרים חדר, מחזיקים Ctrl ובוחרים חדר נוסף, ואז לוחצים ״איחוד״. במסך מגע: מקישים עכשיו על שני החדרים."); return; }
  let a = f.rooms.find(r => r.id === ids[0]), pts = a.pts, left = ids.slice(1), took = [];
  for (let guard = 0; left.length && guard < 20; guard++) { const k = left.findIndex(id => mergePolys(pts, f.rooms.find(r => r.id === id).pts, 5 / S.unit)); if (k < 0) break; const b = f.rooms.find(r => r.id === left[k]); pts = mergePolys(pts, b.pts, 5 / S.unit); took.push(b); left.splice(k, 1); }
  if (!took.length) { flash("החדרים שנבחרו לא צמודים זה לזה, ולכן אי אפשר לאחד אותם."); return; }
  pushUndo(); a.pts = pts; for (const b of took) f.rooms.splice(f.rooms.indexOf(b), 1); sel = { id: a.id }; multi = [a.id]; changed(); if (left.length) flash("אוחדו " + (took.length + 1) + " חדרים. " + left.length + " לא צמודים, ונשארו נפרדים.");
}
function cancelTool() { tool = null; draft = []; cursorPt = null; splitA = null; measure = null; }
function hitShape(wx, wy) { const f = curFloor(); if (!f) return null; const list = S.step === 7 ? f.zones : f.rooms; for (let i = list.length - 1; i >= 0; i--) if (pointInPoly(wx, wy, list[i].pts)) return list[i]; return null; }
function guessType(name) { return typeFromName(name) || "אחר"; }
function newRoom(f, name, type, pts) { return { id: uid(), name, type, heated: !UNHEATED_TYPES.includes(type), c: f.rooms.length, pts }; }
function nameFor(pts) { const ts = GEO.texts.filter(t => isRoomLabel(t.t) && !FIXTURE_WORDS.test(t.t.trim()) && pointInPoly(t.x, t.y, pts)); const t = ts.find(t => typeFromName(t.t)) || ts[0]; return t ? t.t : null; }
function addShape(pts) {
  const f = curFloor(); if (!f || pts.length < 3 || polyArea(pts) <= 0) return; pushUndo();
  if (S.step === 7) { const z = tool === "pass" ? { id: uid(), kind: "פריצת קיר", blocked: false, pass: true, pts } : { id: uid(), kind: "אחר", blocked: true, pts }; f.zones.push(z); sel = { id: z.id }; }
  else { const nm = nameFor(pts) || "חדר " + (f.rooms.length + 1); const r = newRoom(f, nm, guessType(nm), pts); f.rooms.push(r); sel = { id: r.id }; }
  draft = []; cursorPt = null; changed();
}
function tap(wx, wy, ev) {
  if (!GEO) return;
  if (S.step === 2 && tool === "plan") {
    if (!draft.length) { draft = [[wx, wy]]; cursorPt = [wx, wy]; renderAll(); return; }
    const a = draft[0], b = [Math.min(a[0], wx), Math.min(a[1], wy), Math.max(a[0], wx), Math.max(a[1], wy)]; if (b[2] - b[0] < 1e-9 || b[3] - b[1] < 1e-9) return;
    pushUndo(); (S.manualPlans = S.manualPlans || []).push(b); cancelTool(); rolesChanged(); clSel.clear(); clSel.add(clusters.length - 1); changed(); flash("התוכנית סומנה ונבחרה. לחץ ״צור קומה מהמסומן״."); return;
  }
  if (S.step === 2) { const i = clusters.findIndex(b => wx >= b[0] && wx <= b[2] && wy >= b[1] && wy <= b[3]); if (i >= 0) { clSel.has(i) ? clSel.delete(i) : clSel.add(i); renderAll(); } return; }
  if (tool === "measure") { const p = snap(wx, wy); if (measure.length >= 2) measure = []; measure.push(p); renderAll(); return; }
  if (S.step === 9) { const f6 = curFloor(), ctx = plan(); if (!ctx) return; let best = -1, bd = 16 / view.s, bp = null;
    ctx.runs.forEach((r, i) => { for (const p of r.samples) { const d = Math.hypot(p.x - wx, p.y - wy); if (d < bd) { bd = d; best = i; bp = p; } } }); if (best < 0) return;
    pushUndo(); toggleRun(f6, ctx.runs[best], bp); changed(); return; }
  if (S.step === 8) { const f7 = curFloor(); if (!f7) return;
    const ms = mansOf(f7);
    if (tool === "man0" || tool === "man1") { const i = tool === "man0" ? 0 : Math.min(1, ms.length), p = snap(wx, wy); pushUndo(); const m = { p, dir: wallDir(p), len: ms[i] ? ms[i].len : null }; if (i < ms.length) ms[i] = m; else ms.push(m); tool = null; changed(); return; }
    if (tool === "src") { pushUndo(); f7.src = snap(wx, wy); tool = null; TOP = null; changed(); return; }
    if (TOP) { const i = TOP.alts.findIndex(t => t.mans.some(mm => Math.hypot(X(mm.x) - X(wx), Y(mm.y) - Y(wy)) < 20)); if (i >= 0) chooseAlt(i); } return; }
  if (S.step !== 4 && S.step !== 7) return;
  const f = curFloor(); if (!f) return;
  if (tool === "strip" && S.step === 7) {   // a wardrobe: a 60 cm deep strip along the whole wall of the room that was tapped
    const r = f.rooms.find(q => pointInPoly(wx, wy, q.pts)); if (!r) { flash("מקישים בתוך חדר, קרוב לקיר שלאורכו עומד הארון."); return; }
    let bi = -1, bd = Infinity; const n = r.pts.length; for (let i = 0; i < n; i++) { const a = r.pts[i], b = r.pts[(i + 1) % n], vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((wx - a[0]) * vx + (wy - a[1]) * vy) / L2)), d = Math.hypot(wx - a[0] - t * vx, wy - a[1] - t * vy); if (d < bd) { bd = d; bi = i; } }
    const a = r.pts[bi], b = r.pts[(bi + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), dep = 60 / S.unit; if (L < 30 / S.unit) { flash("הקיר הזה קצר מדי לארון. אפשר לסמן במלבן."); return; }
    let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; if (!pointInPoly((a[0] + b[0]) / 2 + nx * dep / 2, (a[1] + b[1]) / 2 + ny * dep / 2, r.pts)) { nx = -nx; ny = -ny; }
    pushUndo(); const z = { id: uid(), kind: "ארון", blocked: true, pts: [[a[0], a[1]], [b[0], b[1]], [b[0] + nx * dep, b[1] + ny * dep], [a[0] + nx * dep, a[1] + ny * dep]] }; f.zones.push(z); sel = { id: z.id }; changed(); return;
  }
  if (tool === "rect" || tool === "pass") { const p = snap(wx, wy); cursorPt = p; if (!draft.length) { draft = [p]; renderAll(); } else { const a = draft[0]; if (Math.abs(p[0] - a[0]) > 1e-6 && Math.abs(p[1] - a[1]) > 1e-6) addShape([[a[0], a[1]], [p[0], a[1]], [p[0], p[1]], [a[0], p[1]]]); } return; }
  if (tool === "poly") { const p = snap(wx, wy); cursorPt = p; if (draft.length >= 3 && Math.hypot(p[0] - draft[0][0], p[1] - draft[0][1]) < 14 / view.s) { addShape(draft.slice()); return; } draft.push(p); renderHint(); redraw(); return; }
  if (tool === "split") {
    let r = sel && f.rooms.find(r => r.id === sel.id);
    if (!r) { r = hitShape(wx, wy); if (r) { sel = { id: r.id }; renderAll(); } return; }
    const p = snap(wx, wy), ne = nearestEdge(r.pts, p[0], p[1]); if (!ne || ne.d > 24 / view.s) return;
    if (!splitA) { splitA = ne; renderHint(); redraw(); return; }
    const parts = splitPoly(r.pts, splitA, ne); splitA = null;
    if (parts) { pushUndo(); const i = f.rooms.indexOf(r); const r2 = { id: uid(), name: r.name + " ב׳", type: r.type, heated: r.heated, c: f.rooms.length, pts: parts[1] }; r.pts = parts[0]; r.name = r.name + " א׳"; f.rooms.splice(i + 1, 0, r2); sel = null; tool = null; changed(); } else { renderHint(); redraw(); }
    return;
  }
  if (tool === "merge") {
    const h = hitShape(wx, wy); if (!h) return; const a = sel && f.rooms.find(r => r.id === sel.id);
    if (!a || a === h) { sel = { id: h.id }; renderAll(); return; }
    const pts = mergePolys(a.pts, h.pts, 5 / S.unit);
    if (!pts) { flash("שני האזורים לא צמודים זה לזה, ולכן אי אפשר לאחד אותם."); return; }
    pushUndo(); a.pts = pts; f.rooms.splice(f.rooms.indexOf(h), 1); sel = { id: a.id }; tool = null; changed(); return;
  }
  const h = hitShape(wx, wy);
  if (S.step === 4 && h && ev && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) { if (!multi.length && sel) multi = [sel.id]; multi = multi.includes(h.id) ? multi.filter(id => id !== h.id) : multi.concat(h.id); sel = { id: h.id }; renderAll(); return; }   // Ctrl + click adds a room to the selection
  sel = h ? { id: h.id } : null; multi = h && S.step === 4 ? [h.id] : []; renderAll();
  if (h) { const li = document.querySelector('[data-id="' + h.id + '"]'); if (li) li.scrollIntoView({ block: "nearest" }); }
}
function finishPoly() { if (draft.length >= 3) addShape(draft.slice()); }
function autoRooms() {
  const f = curFloor(); if (!f || !S.unit) return; const res = detectZones(GEO, S.roles, f.bbox, S.unit);
  const found = res.zones.filter(n => { const c = centroid(n.pts); return !f.rooms.some(r => pointInPoly(c[0], c[1], r.pts) || pointInPoly(centroid(r.pts)[0], centroid(r.pts)[1], n.pts)); });
  if (!found.length) { autoNote = res.error || (f.rooms.length ? "לא נמצאו אזורים נוספים מעבר למה שכבר מסומן." : "לא נמצא אף חדר סגור בתוכנית. כדאי לבדוק שני דברים. האחד, שמידות הקומה בשלב ״קנה מידה״ נכונות: כרגע " + floorDims(f, S.unit) + ". השני, שבשכבות שסומנו כקיר יש רק קירות, בלי צנרת, ריהוט או קווי מידה. אפשר גם לסמן חדרים ידנית במלבן או במצולע."); renderAll(); return; }
  autoNote = "";
  pushUndo(); let named = 0, pass = 0;
  for (const n of found) { const r = newRoom(f, n.name, n.type, n.pts); r.heated = n.heated; f.rooms.push(r); if (!/^חדר \d+$/.test(n.name) && n.type !== "מעבר") named++; if (n.type === "מעבר") pass++; }
  flash("זוהו " + found.length + " אזורים, " + named + " מהם קיבלו שם" + (pass ? ", ו־" + pass + " סומנו כמעבר" : "") + ". בדוק ותקן לפי הצורך."); changed();
}
function autoZones() {
  const f = curFloor(); if (!f || !S.unit) return; const z = suggestZones(GEO, S.roles, f.bbox, S.unit).filter(n => n.area >= 0.3 || n.blocked).filter(n => !f.zones.some(q => pointInPoly(centroid(n.pts)[0], centroid(n.pts)[1], q.pts)));
  if (!z.length) { flash("לא נמצאו פריטים נוספים בשכבות הריהוט."); return; }
  pushUndo(); for (const n of z) f.zones.push({ id: uid(), kind: n.kind, blocked: n.blocked, pts: n.pts }); flash("נוספו " + z.length + " הצעות. סמן ״חסום״ רק בפריטים קבועים."); changed();
}
let flashTimer = null; function flash(msg) { const h = $("#hint"); h.hidden = false; h.replaceChildren(el("span", { text: msg })); clearTimeout(flashTimer); flashTimer = setTimeout(renderHint, 5000); }

/* ---------- panels ---------- */
function stepOk(i) { if (i === 0) return true; if (!GEO) return false; if (i <= 2) return true; if (!S.floors.length) return false; if (i === 3) return true; if (i >= 9 && i <= 12) return S.unitOk && !!(curFloor() && mansOf(curFloor()).length); return S.unitOk; }
function go(i) { if (!stepOk(i)) return; S.step = i; cancelTool(); sel = null; multi = []; autoNote = ""; if (i === 3 && !S.unit) applySuggestedUnit(); renderAll(); $("#panel").scrollTop = 0; fitStep(); if (store.mode !== "gh") scheduleSave(); }   // moving between steps is not a change worth a cloud save
function renderSteps() {
  const nav = $("#steps"), si = stageOf(S.step), row1 = el("div", { class: "srow" }, STAGES.map((s, k) => { const first = s[1].find(i => stepOk(i)), target = k === si ? S.step : (first == null ? s[1][0] : (k < si ? s[1][s[1].length - 1] : first));
      return el("button", { class: "step" + (k < si ? " done" : ""), "aria-current": k === si ? "step" : null, disabled: first == null, onclick: () => go(stepOk(target) ? target : first) }, el("span", { class: "n", text: String(k + 1) }), s[0]); }));
  const subs = STAGES[si][1], row2 = subs.length > 1 ? el("div", { class: "srow sub" }, subs.map(i => el("button", { class: "step" + (i < S.step ? " done" : ""), "aria-current": i === S.step ? "true" : null, "data-step": String(i), disabled: !stepOk(i), onclick: () => go(i) }, STEPS[i]))) : null;
  nav.replaceChildren(...(row2 ? [row1, row2] : [row1])); const cur = row1.children[si]; if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest", inline: "center" });
  const fs = $("#floorSel"); fs.hidden = S.floors.length < 2 || S.step < 3; fs.replaceChildren(...S.floors.map((f, i) => el("option", { value: String(i), text: f.name }))); fs.value = String(S.cur);
}
function renderHint() {
  histButtons(); const h = $("#hint"); clearTimeout(flashTimer); let msg = null; const kids = [];
  if (tool === "pass") msg = draft.length ? "הקש על הפינה הנגדית של המלבן." : "הקש על פינה אחת של מלבן שמכסה את קטע הקיר שבו מותר לפרוץ.";
  else if (tool === "strip") msg = "הקש בתוך החדר, קרוב לקיר שלאורכו עומד הארון. הרצועה נוצרת בעומק 60 ס״מ, ואפשר לשנות את המידות אחר כך.";
  else if (tool === "rect") msg = draft.length ? "הקש על הפינה הנגדית." : "הקש על פינה אחת של המלבן.";
  else if (tool === "plan") msg = draft.length ? "הקש על הפינה הנגדית של התוכנית." : "הקש על פינה אחת של התוכנית, קצת מחוץ לקירות.";
  else if (tool === "poly") { msg = draft.length < 3 ? "הקש על פינות הצורה לפי הסדר." : "הקש על הנקודה הראשונה, או לחץ ״סיום״."; if (draft.length >= 3) kids.push(el("button", { class: "btn small primary", onclick: finishPoly }, "סיום")); }
  else if (tool === "split") msg = !(sel && curFloor().rooms.some(r => r.id === sel.id)) ? "הקש על החדר שרוצים לפצל." : splitA ? "הקש על הנקודה השנייה בגבול החדר." : "הקש על נקודה בגבול החדר שממנה יתחיל קו הפיצול.";
  else if (tool === "merge") msg = !(sel && curFloor().rooms.some(r => r.id === sel.id)) ? "הקש על האזור הראשון." : "הקש על האזור הצמוד שרוצים לאחד איתו.";
  else if (tool === "man0" || tool === "man1") msg = "הקש על הקיר שעליו תותקן הסעפת.";
  else if (tool === "src") msg = "הקש על משאבת החום, או על נקודת הכניסה של קו ההזנה.";
  else if (tool === "measure") msg = measure.length === 0 ? "הקש על קצה אחד של מידה ידועה." : measure.length === 1 ? "הקש על הקצה השני." : null;
  if (!msg) { h.hidden = true; return; }
  h.hidden = false; h.replaceChildren(el("span", { text: msg }), ...kids, el("button", { class: "btn small", onclick: () => { cancelTool(); renderAll(); } }, "צא מהכלי"));
}
function nextBtn(label, i) { return el("div", { class: "next" }, el("button", { class: "btn primary", disabled: !stepOk(i), onclick: () => go(i) }, label)); }
function floorDims(f, u) { return fmt((f.bbox[2] - f.bbox[0]) * u / 100, 2) + " × " + fmt((f.bbox[3] - f.bbox[1]) * u / 100, 2) + " מ׳"; }
const PDF_SCALES = [["קנה מידה 1:50", 50], ["קנה מידה 1:100", 100], ["קנה מידה 1:200", 200], ["קנה מידה 1:25", 25]].map(o => [o[0], o[1] * 2.54 / 72]);
function unitOptions() { return S.pdf ? PDF_SCALES : UNIT_OPTS; }
function suggestFor(f) { if (!S.pdf) return suggestUnit(f.bbox, GEO.insunits); const d = Math.max(f.bbox[2] - f.bbox[0], f.bbox[3] - f.bbox[1]); for (const o of [PDF_SCALES[1], PDF_SCALES[0], PDF_SCALES[2], PDF_SCALES[3]]) { const mm = d * o[1] / 100; if (mm >= 6 && mm <= 45) return { cm: o[1], declared: null, mismatch: false }; } return { cm: PDF_SCALES[1][1], declared: null, mismatch: false }; }
function applySuggestedUnit() { const f = curFloor(); if (!f) return; S.unit = suggestFor(f).cm; }

function panelImport(p) {
  put(p, el("h2", { text: "ייבוא תוכנית" }), el("p", { text: "טוענים את הקובץ שהלקוח שלח, DWG, DXF או PDF, ומשרטטים ישירות עליו. כל קובץ נפתח כפרויקט חדש, והפרויקטים הקודמים נשמרים." }),
    el("div", { class: "row" }, el("button", { class: "btn primary", onclick: () => $("#file").click() }, "טען קובץ DWG, DXF או PDF"), HAS_SAMPLE ? el("button", { class: "btn", onclick: loadSample }, "פתח את תוכנית הדוגמה") : null));
  if (GEO) {
    const walls = GEO.layers.filter(l => S.roles[l] === "wall").length, e = entryOf(S.pid);
    put(p, el("label", { class: "dimf", style: "margin-top:12px" }, el("span", { text: "שם הפרויקט", style: "min-width:6.5em" }), el("input", { type: "text", value: S.name, "aria-label": "שם הפרויקט", oninput: ev => { S.name = ev.target.value; if (e) e.name = S.name || "פרויקט"; renderProj(); }, onchange: () => { if (!S.name.trim()) { S.name = "פרויקט"; if (e) e.name = S.name; } if (e) cloud.touched.add(e.id); saveIndex(); scheduleSave(); renderAll(); } })),
      el("label", { class: "dimf", style: "margin-top:8px" }, el("span", { text: "מתכנן", style: "min-width:6.5em" }), el("input", { type: "text", value: S.designer || "", placeholder: "שם המתכנן, המהנדס או המשרד", "aria-label": "שם המתכנן", oninput: ev => { S.designer = ev.target.value; if (e) e.designer = S.designer; }, onchange: () => { S.designer = (S.designer || "").trim(); if (e) { e.designer = S.designer; cloud.touched.add(e.id); } if (S.designer) setMe(S.designer); saveIndex(); scheduleSave(); renderAll(); } })),
      el("div", { class: "note" }, el("strong", { text: S.source === "sample" ? "תוכנית הדוגמה: בית בשלוש קומות" : S.fileName }), el("br"), fmt(GEO.prims.length, 0) + " קווים ב־" + GEO.layers.length + " שכבות, מתוכן " + walls + " זוהו כקירות.", GEO.kbMode ? el("div", { text: "שמות החדרים פוענחו מקידוד מקלדת ישן." }) : null),
      nextBtn("המשך לשכבות", 1));
    if (WEB) put(p, el("div", { class: "row" }, el("button", { class: "btn small", onclick: exportProject }, "ייצא את הפרויקט לקובץ גיבוי")));
  }
  if (GEO && S.savedAt) put(p, el("p", { class: "num", text: "נשמר לאחרונה: " + new Date(S.savedAt).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }) + (S.savedBy ? ", על ידי " + S.savedBy : "") }));
  if (IDX.list.length) put(p, el("h3", { text: store.mode === "gh" ? "הפרויקטים המשותפים" : "הפרויקטים שלי" }), el("ul", { class: "list" }, IDX.list.map(e => { const on = e.id === S.pid;
    return el("li", { class: on ? "sel" : null }, el("span", { class: "name", title: e.name }, e.name, e.designer ? el("span", { class: "num", text: " · " + e.designer }) : null), on ? el("span", { class: "tag", text: "פתוח" }) : el("button", { class: "btn small", onclick: () => openProject(e.id) }, "פתח"), sureBtn("מחק", "למחוק?", () => deleteProject(e.id))); })));
  cloudPanel(p);
  put(p, el("p", { text: "קובץ התוכנית נקרא בדפדפן שלך. הקווים שמופיעים בשרטוט הם הקווים המקוריים מהקובץ, במידות המקוריות." }));
  if (WEB) put(p, el("p", { class: "num", text: "גרסה " + APP_VERSION }));
}
function panelLayers(p) {
  put(p, el("h2", { text: "שכבות" }), el("p", { text: "לכל שכבה נבחר תפקיד. הניחוש האוטומטי מתבסס על שם השכבה, ואפשר לתקן אותו." }));
  if (S.autoWall && S.roles[S.autoWall] === "wall") put(p, el("div", { class: "note", text: "אף שכבה בקובץ לא נקראת בשם של קירות. לכן השכבה ״" + S.autoWall + "״, שיש בה הכי הרבה קווים, סומנה כקירות. אם הקירות בשכבה אחרת, שנה את התפקיד ברשימה." }));
  else if (!GEO.layers.some(l => S.roles[l] === "wall")) put(p, el("div", { class: "note warn", text: "אף שכבה לא מסומנת כקיר. בחר את התפקיד ״קיר״ לשכבה שבה משורטטים הקירות." }));
  const cnt = {}; GEO.prims.forEach(pr => { cnt[pr.l] = (cnt[pr.l] || 0) + 1; });
  if (!LAYER_ORDER) { const rank = { wall: 0, opening: 1, stairs: 2, fixture: 3, ignore: 4 }; LAYER_ORDER = GEO.layers.map((l, i) => i).filter(i => cnt[i]).sort((a, b) => (rank[S.roles[GEO.layers[a]]] - rank[S.roles[GEO.layers[b]]]) || cnt[b] - cnt[a]); }   // sorted once, when the file is opened; changing a role later does not move the row
  const order = LAYER_ORDER;
  put(p, el("ul", { class: "list" }, order.map(i => { const name = GEO.layers[i];
    return el("li", null, el("span", { class: "sw", style: "background:var(--" + S.roles[name] + ")" }), el("span", { class: "name", text: name, title: name }), el("span", { class: "num", text: fmt(cnt[i], 0) }),
      el("select", { "aria-label": "תפקיד השכבה " + name, onchange: e => { pushUndo(); S.roles[name] = e.target.value; rolesChanged(); clSel.clear(); renderAll(); scheduleSave(); } }, ROLES.map(([v, t]) => el("option", { value: v, text: t, selected: S.roles[name] === v ? "" : null }))));
  })), nextBtn("המשך לקומות", 2));
}
function panelFloors(p) {
  put(p, el("h2", { text: "קומות" }));
  if (!GEO.layers.some(l => S.roles[l] === "wall")) { put(p, el("div", { class: "note warn", text: "אף שכבה לא מסומנת כקיר. בשלב ״שכבות״ בוחרים את התפקיד ״קיר״ לשכבה שבה משורטטים הקירות." }), el("div", { class: "row" }, el("button", { class: "btn primary", onclick: () => go(1) }, "חזור לשכבות"))); return; }
  const nAuto = clusters.length - (S.manualPlans || []).length;
  put(p, el("p", { text: (nAuto > 1 ? "בקובץ זוהו " + nAuto + " תוכניות נפרדות." : "בקובץ זוהתה תוכנית אחת.") + " מסמנים תוכנית בהקשה עליה בשרטוט ויוצרים ממנה קומה. אם הזיהוי לא מדויק, אפשר לסמן את גבולות התוכנית ידנית." }),
    el("div", { class: "row" }, el("button", { class: "btn" + (tool === "plan" ? " on" : ""), onclick: () => setTool("plan") }, "סמן תוכנית ידנית")));
  put(p, el("ul", { class: "list" }, clusters.map((b, i) => { const man = i >= nAuto;
    return el("li", null, el("input", { type: "checkbox", id: "cl" + i, checked: clSel.has(i), onchange: e => { e.target.checked ? clSel.add(i) : clSel.delete(i); renderAll(); } }), el("label", { class: "name", for: "cl" + i, text: "תוכנית " + (i + 1) + (man ? " (ידנית)" : "") }),
      el("span", { class: "num", text: S.unit ? floorDims({ bbox: b }, S.unit) : fmt(b[2] - b[0], 0) + " × " + fmt(b[3] - b[1], 0) + " יחידות" }),
      man ? el("button", { class: "x", "aria-label": "מחק את הסימון הידני", onclick: () => { pushUndo(); S.manualPlans.splice(i - nAuto, 1); rolesChanged(); clSel.clear(); changed(); } }, "×") : null); })));
  put(p, el("div", { class: "row" }, el("button", { class: "btn primary", disabled: !clSel.size, onclick: () => {
    const b = [1e30, 1e30, -1e30, -1e30]; for (const i of clSel) { const c = clusters[i]; b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[2]); b[3] = Math.max(b[3], c[3]); }
    pushUndo(); S.floors.push({ id: uid(), name: FLOOR_NAMES[S.floors.length] || "קומה " + (S.floors.length + 1), bbox: b, rooms: [], zones: [] }); S.cur = S.floors.length - 1; clSel.clear(); changed();
  } }, "צור קומה מהמסומן")));
  if (S.floors.length) {
    put(p, el("h3", { text: "קומות בפרויקט" }), el("ul", { class: "list" }, S.floors.map((f, i) => el("li", null,
      el("input", { type: "text", value: f.name, "aria-label": "שם הקומה", onfocus: e => { e.target._snap = snap0(); }, oninput: e => { f.name = e.target.value; redraw(); scheduleSave(); }, onchange: e => { commitName(e); renderSteps(); } }),
      el("span", { class: "num", text: f.rooms.length + " חדרים" }),
      el("button", { class: "x", "aria-label": "מחק את " + f.name, onclick: () => { pushUndo(); S.floors.splice(i, 1); S.cur = 0; if (!S.floors.length) S.unitOk = false; changed(); if (f.rooms.length) flash(f.name + " נמחקה. הכפתור ״בטל״ מחזיר אותה."); } }, "×")))));
    put(p, nextBtn("המשך לקנה מידה", 3));
  }
}
function panelScale(p) {
  const f = curFloor(); const dec = insunitsToCm(GEO.insunits); const sug = suggestFor(f), UO = unitOptions();
  put(p, el("h2", { text: "קנה מידה" }), el("p", { text: "בוחרים את יחידת השרטוט כך שמידות " + f.name + " יהיו נכונות." }));
  if (S.autoFloor && S.floors.length === 1 && !f.rooms.length) put(p, el("div", { class: "note", text: "הקובץ נקרא: " + fmt(GEO.prims.length, 0) + " קווים ותוכנית אחת. שכבת הקירות והקומה נקבעו אוטומטית, ונשאר רק לאשר שהמידות למטה נכונות." }));
  if (sug.mismatch && !S.pdf) { const dn = (UNIT_OPTS.find(o => o[1] === dec) || ["?"])[0], sn = (UNIT_OPTS.find(o => o[1] === sug.cm) || ["?"])[0];
    put(p, el("div", { class: "note warn", text: "הקובץ מוצהר ב" + dn + ", אבל כך רוחב הקומה יוצא " + fmt((f.bbox[2] - f.bbox[0]) * dec / 100, 2) + " מ׳. לפי המידות, השרטוט ב" + sn + "." })); }
  if (S.pdf) put(p, el("div", { class: "note warn", text: "בקובץ PDF אין מידות אמיתיות, רק קנה המידה של ההדפסה. בחר את קנה המידה שכתוב על התוכנית, ועדיף לאמת אותו בכיול לפי מידה ידועה." + (S.pdfPages ? " נטען העמוד הראשון מתוך " + S.pdfPages + "." : "") }));
  const custom = S.unit && !UO.some(o => Math.abs(o[1] - S.unit) < 1e-9);
  for (const [name, u] of UO) { const on = S.unit && Math.abs(S.unit - u) < 1e-9;
    put(p, el("label", { class: "opt" + (on ? " on" : "") }, el("input", { type: "radio", name: "unit", checked: on, onchange: () => { pushUndo(); S.unit = u; S.unitOk = false; changed(); } }), el("span", { text: name }), u === sug.cm ? el("span", { class: "tag", text: "מומלץ" }) : null, el("span", { class: "dim", text: floorDims(f, u) }))); }
  if (custom) put(p, el("div", { class: "opt on" }, el("span", { text: "לפי מדידה" }), el("span", { class: "dim", text: floorDims(f, S.unit) })));
  put(p, el("h3", { text: "כיול לפי מידה ידועה" }), el("p", { text: "מודדים בשרטוט מרחק שהמידה האמיתית שלו ידועה, למשל רוחב חדר שנמדד בשטח." }),
    el("div", { class: "row" }, el("button", { class: "btn" + (tool === "measure" ? " on" : ""), onclick: () => setTool("measure") }, "מדוד בין שתי נקודות")));
  if (measure && measure.length === 2) { const d = Math.hypot(measure[1][0] - measure[0][0], measure[1][1] - measure[0][1]); const inp = el("input", { type: "number", inputmode: "decimal", min: "1", step: "0.1", value: S.unit ? String(Math.round(d * S.unit * 10) / 10) : "", "aria-label": "המרחק האמיתי בסנטימטרים", style: "width:110px" });
    put(p, el("div", { class: "note" }, "נמדדו " + fmt(d, 1) + " יחידות שרטוט" + (S.unit ? ", כלומר " + fmt(d * S.unit, 1) + " ס״מ לפי היחידה שנבחרה." : "."), el("div", { class: "row" }, el("span", { text: "המרחק האמיתי בס״מ:" }), inp, el("button", { class: "btn", onclick: () => { const v = parseFloat(inp.value); if (v > 0 && d > 0) { pushUndo(); S.unit = v / d; S.unitOk = false; cancelTool(); changed(); } } }, "קבע לפי המדידה")))); }
  put(p, el("div", { class: "next" }, el("button", { class: "btn primary", disabled: !S.unit, onclick: () => { S.unitOk = true; go(4); } }, "אשר קנה מידה והמשך")));
}
function toolRow(items) { return el("div", { class: "row" }, items.map(([t, label, fn]) => el("button", { class: "btn" + (t && tool === t ? " on" : ""), onclick: fn || (() => setTool(t)) }, label))); }
function panelRooms(p) {
  const f = curFloor(), u = S.unit;
  put(p, el("h2", { text: "חדרים" }), el("p", { text: "הזיהוי האוטומטי מסמן חדרים סגורים, מחלק חלל פתוח לפי השמות שבתוכנית ומזהה מעברים. אחר כך מתקנים ב" + f.name + " בעזרת הכלים: מלבן, מצולע, פיצול ואיחוד." }),
    el("div", { class: "row" }, el("button", { class: "btn primary", onclick: autoRooms }, "זיהוי אוטומטי")),
    toolRow([["rect", "מלבן"], ["poly", "מצולע"], ["split", "פיצול"], [null, "איחוד" + (multi.length > 1 ? " (" + multi.length + ")" : ""), mergeSelected]]));
  if (autoNote) put(p, el("div", { class: "note warn", text: autoNote }));
  dimCard(p);
  if (!f.rooms.length) { put(p, el("div", { class: "note", text: "עדיין אין חדרים. התחל ב״זיהוי אוטומטי״, או סמן חדר במלבן: הקשה על פינה אחת ואז על הפינה הנגדית." })); }
  else put(p, el("ul", { class: "list" }, f.rooms.map(r => el("li", { class: "stack" + ((sel && sel.id === r.id) || multi.includes(r.id) ? " sel" : ""), "data-id": r.id },
    el("div", { class: "line" }, el("span", { class: "sw", style: "background:" + ROOM_COLORS[r.c % ROOM_COLORS.length] }),
      el("input", { type: "text", value: r.name, "aria-label": "שם החדר", onfocus: e => { sel = { id: r.id }; e.target._snap = snap0(); redraw(); }, oninput: e => { r.name = e.target.value; redraw(); scheduleSave(); }, onchange: commitName }),
      el("span", { class: "num", text: fmt(polyArea(r.pts) * u * u / 1e4, 1) + " מ״ר" }),
      el("button", { class: "x", "aria-label": "מחק את " + r.name, onclick: () => { pushUndo(); f.rooms.splice(f.rooms.indexOf(r), 1); sel = null; changed(); } }, "×")),
    el("div", { class: "line" }, el("select", { "aria-label": "סוג החדר", style: "max-width:none;flex:1", onchange: e => { pushUndo(); r.type = e.target.value; r.heated = !UNHEATED_TYPES.includes(r.type); changed(); } }, ROOM_TYPES.map(t => el("option", { value: t, text: t, selected: r.type === t ? "" : null }))),
      el("label", { class: "chk" }, el("input", { type: "checkbox", checked: r.heated, onchange: e => { pushUndo(); r.heated = e.target.checked; changed(); } }), "מחומם"))))));
  if (f.rooms.length) put(p, el("div", { class: "row" }, el("button", { class: "btn small", onclick: () => { pushUndo(); f.rooms = []; sel = null; changed(); flash("כל החדרים בקומה נמחקו. הכפתור ״בטל״ מחזיר אותם."); } }, "מחק את כל החדרים בקומה")));
  put(p, nextBtn("המשך להפסדי חום", 5));
}
function panelZones(p) {
  const f = curFloor(), u = S.unit;
  put(p, el("h2", { text: "אזורים חסומים" }), el("p", { text: "אזור חסום הוא שטח שלא פורסים בו צנרת: ארונות, מטבח, אמבטיה, מקלחון, אסלה ומדרגות. ריהוט נייד נשאר לא חסום." }),
    toolRow([["strip", "ארון לאורך קיר"], ["rect", "מלבן"], ["poly", "מצולע"], [null, "הצע מהריהוט", autoZones]]),
    el("h3", { text: "פריצות קיר" }), el("p", { text: "צנרת עוברת מחדר לחדר רק דרך פתחים. במקום שבו מותר לפרוץ קיר מסמנים מלבן על הקיר, והצנרת תוכל לעבור שם." }), toolRow([["pass", "סמן פריצת קיר"], [null, "הצע פריצות לחדרים בלי כניסה", suggestPass]]));
  { const ctx0 = plan(); if (ctx0) { let closed = 0; try { closed = suggestOpenings(ctx0, f, -1).length; } catch (e) { } if (closed) put(p, el("div", { class: "note warn", text: closed + " חדרים מחוממים בלי כניסה בתוכנית. בלי פתח או פריצה הם לא יקבלו צנרת." })); } }
  dimCard(p);
  if (!f.zones.length) put(p, el("div", { class: "note", text: "עדיין אין אזורים. ״הצע מהריהוט״ מוסיף את הפריטים שזוהו בתוכנית, ואת השאר מסמנים במלבן." }));
  else put(p, el("ul", { class: "list" }, f.zones.map(z => z.pass ? el("li", { class: "stack" + (sel && sel.id === z.id ? " sel" : ""), "data-id": z.id }, el("div", { class: "line" }, el("span", { class: "name", text: "פריצת קיר" }), el("span", { class: "num", text: (() => { const b = bboxOf(z.pts.flat()); return Math.round((b[2] - b[0]) * u) + " על " + Math.round((b[3] - b[1]) * u) + " ס״מ"; })() }), el("button", { class: "x", "aria-label": "מחק פריצת קיר", onclick: () => { pushUndo(); f.zones.splice(f.zones.indexOf(z), 1); sel = null; changed(); } }, "×"))) : el("li", { class: "stack" + (sel && sel.id === z.id ? " sel" : ""), "data-id": z.id }, el("div", { class: "line" },
    el("select", { "aria-label": "סוג האזור", style: "max-width:none;flex:1", onfocus: () => { sel = { id: z.id }; redraw(); }, onchange: e => { pushUndo(); z.kind = e.target.value; changed(); } }, ZONE_KINDS.map(k => el("option", { value: k, text: k, selected: z.kind === k ? "" : null }))),
    el("span", { class: "num", text: fmt(polyArea(z.pts) * u * u / 1e4, 2) + " מ״ר" }),
    el("label", { class: "chk" }, el("input", { type: "checkbox", checked: z.blocked, onchange: e => { pushUndo(); z.blocked = e.target.checked; changed(); } }), "חסום"),
    el("button", { class: "x", "aria-label": "מחק אזור " + zoneLabel(z), onclick: () => { pushUndo(); f.zones.splice(f.zones.indexOf(z), 1); sel = null; changed(); } }, "×")),
    z.kind === "אחר" ? el("div", { class: "line" }, el("input", { type: "text", value: z.name || "", placeholder: "שם האזור, למשל: אח או עמוד", "aria-label": "שם האזור", onfocus: e => { sel = { id: z.id }; e.target._snap = snap0(); redraw(); }, oninput: e => { z.name = e.target.value; const t = $(".dims strong"); if (t) t.textContent = "מידות: " + zoneLabel(z) + (rectOf(z.pts) ? ", בס״מ" : ""); redraw(); scheduleSave(); }, onchange: commitName })) : null))));
  put(p, nextBtn("המשך לסעפת", 8));
}
function setNum(key, lo, hi) { return e => { const v = parseFloat(e.target.value); if (!(v >= lo && v <= hi)) { renderAll(); return; } pushUndo(); S.set[key] = v; TOP = null; changed(); }; }
/* rooms with no way in: add a 90 cm opening for each, at the thinnest place of a wall shared with a room that can be reached */
function suggestPass() {
  const f = curFloor(), ctx = plan(); if (!f || !ctx) return; const ms = mansOf(f), start = ms.length ? ctx.nearWalk(ctx.cellOf(ms[0].p[0], ms[0].p[1])) : -1; let sug = []; try { sug = suggestOpenings(ctx, f, start); } catch (e) { }
  if (!sug.length) { flash("לכל החדרים המחוממים יש כניסה. אין מה להוסיף."); return; }
  pushUndo(); for (const s of sug) f.zones.push({ id: uid(), kind: "פריצת קיר", blocked: false, pass: true, pts: s.pts }); sel = null; changed();
  flash("נוספו " + sug.length + " פריצות, כל אחת ברוחב 90 ס״מ, במקום שבו הקיר הכי דק. בדוק שהמקום מתאים: אפשר להזיז, לשנות מידות או למחוק.");
}
function toggleRun(f, r, at) {   // a marker near the stretch switches it off; a small separate ring is off by default and a marker switches it on
  const near = e => r.samples.some(p => Math.hypot(p.x - e[0], p.y - e[1]) < 40 / S.unit), q = at || r.samples[(r.samples.length / 2) | 0];
  if (r.off) { f.excl = (f.excl || []).filter(e => !near(e)); if (r.minor) (f.incl = f.incl || []).push([q.x, q.y]); } else { f.incl = (f.incl || []).filter(e => !near(e)); if (!r.minor) (f.excl = f.excl || []).push([q.x, q.y]); }
}
function bpInfo(i) { const ls = EVAL ? EVAL.loops.filter(l => l.kind === "bypass" && l.run === i) : []; if (!ls.length) return ""; return " · " + (ls.length === 1 ? "מעגל אחד, " : ls.length + " מעגלים, עד ") + fmt(Math.max.apply(null, ls.map(l => l.len)), 1) + " מ׳"; }
function panelBypass(p) {
  const ctx = plan();
  put(p, el("h2", { text: "Bypass" }), el("p", { text: "מעגלי ה־Bypass מקיפים את הבית: בדרך כלל שניים, שיוצאים מהסעפת לשני הכיוונים ונפגשים בצד הרחוק. כל אחד רץ לאורך הקירות, מסתובב וחוזר לסעפת באותו מסלול. אין להם ראש חשמלי והם פתוחים תמיד, כדי לשמור על סירקולציה קבועה. הקשה על המסלול מבטלת או מחזירה אותו." }),
    el("div", { class: "dimgrid" }, el("label", { class: "dimf" }, el("span", { text: "מרחק מהקיר, ס״מ", style: "min-width:8.5em" }), el("input", { type: "number", inputmode: "numeric", min: "5", max: "30", step: "5", value: String(S.set.offset), "aria-label": "מרחק ה־Bypass מהקיר בסנטימטרים", onchange: setNum("offset", 5, 30) }))));
  if (!ctx) { put(p, el("div", { class: "note warn", text: "אי אפשר לחשב את המסלול. ודא שסומנו חדרים בקומה." })); return; }
  if (!ctx.runs.length) put(p, el("div", { class: "note warn", text: "לא נמצאו קירות חיצוניים ליד חדרים מחוממים. בדוק את סימון החדרים ואת השדה ״מחומם״." }));
  else { const f = curFloor(); let tot = 0; ctx.runs.forEach(r => { if (!r.off) tot += r.len; });
    put(p, el("ul", { class: "list" }, ctx.runs.map((r, i) => el("li", null, el("input", { type: "checkbox", id: "run" + i, checked: !r.off, onchange: () => { pushUndo(); toggleRun(f, r); changed(); } }), el("label", { class: "name", for: "run" + i, text: (r.closed ? "היקף הבית" : "קטע " + (i + 1)) + (r.minor ? " (אזור נפרד)" : "") }), el("span", { class: "num", text: fmt(r.len, 1) + " מ׳" + bpInfo(i) })))),
      el("div", { class: "note" }, el("strong", { text: "היקף חיצוני פעיל: " + fmt(tot, 1) + " מ׳" }), el("br"), "כל מעגל יוצא מהסעפת בקו אדום רציף, רץ לאורך הקיר, מסתובב בנקודה המסומנת בעיגול וחוזר לסעפת בקו כחול מקווקו.")); }
  put(p, nextBtn("המשך למעגלים", 10));
}
function hiddenWord(h) { return h >= 0.9 ? "מוסתר היטב" : h >= 0.6 ? "מוסתר חלקית" : h >= 0.4 ? "גלוי למחצה" : "בחלל מגורים"; }
function panelManifold(p) {
  const f = curFloor(), ctx = plan(), ms = mansOf(f), maxP = S.set.maxPorts;
  put(p, el("h2", { text: "סעפת" }), el("p", { text: "האפליקציה מציעה מיקומים לסעפת ומדרגת אותם. אפשר לבחור חלופה או למקם ידנית על קיר. אורך הסעפת נקבע לפי מספר המעגלים שלה, ואפשר לשנות אותו." }));
  if (!ctx) { put(p, el("div", { class: "note warn", text: "אי אפשר לחשב. ודא שסומנו חדרים בקומה." })); return; }
  put(p, toolRow([["src", f.src ? "הזז את מקור החום" : "סמן מקור חום"], ["man0", ms.length ? (ms.length > 1 ? "הזז סעפת 1" : "הזז את הסעפת") : "מקם סעפת ידנית"]].concat(ms.length ? [["man1", ms.length > 1 ? "הזז סעפת 2" : "הוסף סעפת שנייה"]] : [])),
    el("div", { class: "dimgrid" }, el("label", { class: "dimf", style: "grid-column:1 / -1" }, el("span", { text: "מקסימום מעגלים בסעפת אחת", style: "min-width:13em" }), el("input", { type: "number", inputmode: "numeric", min: "2", max: "16", step: "1", value: String(maxP), "aria-label": "מספר המעגלים המרבי בסעפת אחת", onchange: setNum("maxPorts", 2, 16) }))));
  const slider = (label, key, dis) => el("label", { class: "dimf" }, el("span", { text: label, style: "min-width:9em" }), el("input", { type: "range", min: "0", max: "100", step: "5", value: String(S.set[key]), disabled: dis, "aria-label": "משקל: " + label, onchange: e => { pushUndo(); S.set[key] = +e.target.value; TOP = null; changed(); } }));
  put(p, el("h3", { text: "משקל כל שיקול" }), slider("אורכי המעגלים", "wLen"), slider("מיקום מוסתר", "wHid"), slider("קרבה למקור החום", "wSrc", !f.src),
    el("div", { class: "row" }, el("label", { class: "chk" }, el("input", { type: "checkbox", checked: S.set.anyRoom, onchange: e => { pushUndo(); S.set.anyRoom = e.target.checked; changed(); } }), "לאפשר גם בחללי מגורים")),
    el("div", { class: "row" }, el("button", { class: "btn primary", onclick: () => runRank(false) }, TOP ? "חשב שוב" : "הצע מיקומים"), el("button", { class: "btn", onclick: () => runRank(true) }, "הצע שתי סעפות")));
  if (TOP && TOP.alts.length) {
    if (!TOP.pairs && TOP.need > maxP) put(p, el("div", { class: "note warn", text: "גם במיקום הטוב ביותר נדרשים " + TOP.need + " מעגלים, יותר מ־" + maxP + " היציאות של סעפת אחת. בשלב ״מעגלים״ תופיע הצעה איך לצמצם, ואפשר גם ללחוץ ״הצע שתי סעפות״." }));
    put(p, el("ul", { class: "list" }, TOP.alts.map((t, i) => { const on = ms.length === t.mans.length && t.mans.every((mm, k) => Math.hypot(ms[k].p[0] - mm.x, ms[k].p[1] - mm.y) < 1e-6);
      return el("li", { class: "stack" + (on ? " sel" : "") }, el("div", { class: "line" }, el("span", { class: "tag", text: String(i + 1) }), el("strong", { class: "name", text: "ב" + t.mans.map(mm => f.rooms[mm.room].name).join(" + ") }), el("button", { class: "btn small" + (on ? " on" : ""), onclick: () => chooseAlt(i) }, on ? "נבחרה" : "בחר")),
        el("div", { class: "num", style: "white-space:normal;flex:1 1 100%", text: (t.mans.length > 1 ? t.portsBy.join(" + ") : t.ports) + " מעגלים · הארוך " + fmt(t.max, 1) + " מ׳ · צנרת מעבר " + fmt(t.transit, 0) + " מ׳ · " + hiddenWord(t.hidden) + (t.src != null ? " · " + fmt(t.src, 1) + " מ׳ ממקור החום" : "") + (t.over ? " · חורג ב־" + t.over + " מעגלים" : "") + (t.tight ? " · הקיר קצר לסעפת" : "") + (t.viol ? " · " + t.viol + " חריגות אורך" : "") + (t.tried ? (t.tried.fail ? " · בפריסת ניסיון " + t.tried.fail + " מעגלים לא מצאו מסלול" : " · בפריסת ניסיון כל המעגלים מצאו מסלול") : "") })); })));
  }
  const e = evalCur();
  if (ms.length && e) {
    put(p, el("h3", { text: ms.length > 1 ? "הסעפות בקומה" : "הסעפת בקומה" }), el("ul", { class: "list" }, ms.map((m, i) => { const n = e.portsBy[i] || 0, over = n > maxP;
      return el("li", { class: "stack" }, el("div", { class: "line" }, el("strong", { class: "name", text: (ms.length > 1 ? "סעפת " + (i + 1) : "סעפת") + ": " + n + " מעגלים" + (over ? ", מעל המקסימום" : "") }), ms.length > 1 ? el("button", { class: "x", "aria-label": "הסר סעפת " + (i + 1), onclick: () => { pushUndo(); ms.splice(i, 1); changed(); } }, "×") : null),
        el("div", { class: "line" }, el("label", { class: "dimf", style: "flex:1" }, el("span", { text: "אורך, ס״מ" }), el("input", { type: "number", inputmode: "numeric", min: "15", max: "150", step: "5", value: String(manLen(f, i)), "aria-label": "אורך סעפת " + (i + 1) + " בסנטימטרים", onchange: ev => { const v = parseFloat(ev.target.value); if (!(v >= 15 && v <= 150)) { renderAll(); return; } pushUndo(); m.len = v; changed(); } })),
          m.len ? el("button", { class: "btn small", onclick: () => { pushUndo(); m.len = null; changed(); } }, "אוטומטי") : null,
          el("button", { class: "btn small", onclick: () => { pushUndo(); m.dir = m.dir === "v" ? "h" : "v"; changed(); } }, "סובב"))); })));
    const anyOver = ms.some((m, i) => (e.portsBy[i] || 0) > maxP);
    put(p, el("div", { class: "note" + (e.viol || anyOver ? " warn" : "") }, el("strong", { text: "סך הכול " + e.ports + " מעגלים, " + fmt(e.total, 0) + " מ׳ צנרת" }), el("br"), "המעגל הארוך ביותר " + fmt(e.max, 1) + " מ׳" + (e.viol ? ", " + e.viol + " מעגלים חורגים מגבול האורך." : e.warn ? ", " + e.warn + " מעגלים מעל היעד." : ", וכולם בתוך היעד."),
      anyOver ? el("div", { text: ms.length > 1 ? "גם בשתי סעפות יש סעפת עם יותר מ־" + maxP + " מעגלים. אפשר להגדיל מרווח בחדרים, לבטל חימום בחדרים, או להזיז סעפת." : "הסעפת צריכה יותר מ־" + maxP + " מעגלים. בשלב ״מעגלים״ מופיעה הצעה איך להיכנס ב־" + maxP + ", ואפשר גם ללחוץ ״הצע שתי סעפות״." }) : null));
  }
  put(p, el("div", { class: "next" }, el("button", { class: "btn primary", disabled: !ms.length, onclick: () => go(9) }, "המשך ל־Bypass")));
}
/* when the loops do not fit the manifold: which rooms could take a wider spacing so that they do */
function fitPlan(f, e) {
  if (e.fit !== undefined) return e.fit; e.fit = null; const ctx = plan(); if (!ctx || !EVAL || !EVAL.cells) return null; const wet = ["חדר רחצה", "שירותים"], saved = f.rooms.map(r => r.sp), chosen = []; let over = e.over;
  const order = f.rooms.map((r, i) => i).filter(i => f.rooms[i].heated && !wet.includes(f.rooms[i].type) && (f.rooms[i].sp || S.set.spacing) < 20).sort((a, b) => ctx.areaPipe[b] - ctx.areaPipe[a]);
  for (const i of order) { if (over <= 0) break; f.rooms[i].sp = 20; const t = evalManifold(ctx, f, S.set, EVAL.cells, false); if (t.over < over) { over = t.over; chosen.push(i); } else f.rooms[i].sp = saved[i]; }
  f.rooms.forEach((r, i) => { if (saved[i] === undefined) delete r.sp; else r.sp = saved[i]; }); e.fit = { rooms: chosen, over }; return e.fit;
}
function fitNote(f, e) {
  const fit = fitPlan(f, e), box = el("div", { class: "note warn" }, el("strong", { text: "המעגלים לא נכנסים בסעפת אחת." }), el("br"));
  if (fit && fit.rooms.length) { box.append((fit.over <= 0 ? "אפשר להיכנס ביציאות הקיימות אם מגדילים את המרווח ל־20 ס״מ ב: " : "הגדלת המרווח ל־20 ס״מ מקטינה את החוסר ל־" + fit.over + " יציאות. החדרים: ") + fit.rooms.map(i => f.rooms[i].name).join(", ") + ".",
    el("div", { class: "row" }, el("button", { class: "btn small", onclick: () => { pushUndo(); for (const i of fit.rooms) f.rooms[i].sp = 20; changed(); } }, "החל מרווח 20 בחדרים האלה"))); }
  box.append(el("div", { text: "אפשרויות נוספות: לבטל חימום בחדר שלא צריך אותו, להעלות את מספר היציאות בשלב ״סעפת״, או להוסיף שם סעפת שנייה." }));
  return box;
}
function panelLoops(p) {
  const f = curFloor(), e = evalCur();
  put(p, el("h2", { text: "יצירת המעגלים" }));
  const ms = mansOf(f), two = ms.length > 1, maxP = S.set.maxPorts;
  if (!ms.length || !e) { put(p, el("div", { class: "note warn", text: "קודם ממקמים את הסעפת." })); return; }
  const nB = e.nByp || 0, budget = e.budget || maxP * ms.length;
  put(p, el("p", { text: "בסעפת יש מספר יציאות קבוע. מעגלי ה־Bypass תופסים את שלהם, והחדרים מתחלקים בשאר: חדר גדול מפוצל למעגלים שווים, וחדרים קטנים וסמוכים חולקים מעגל אחד כדי שלא ייצאו מעגלים קצרים." }),
    el("div", { class: "note" + (e.over ? " warn" : "") }, el("strong", { text: e.ports + " מעגלים מתוך " + budget + " יציאות" }), el("br"), nB + " מעגלי Bypass ו־" + (e.ports - nB) + " מעגלי חדרים." + (e.over ? " חסרות " + e.over + " יציאות." : ""),
      e.stretchedTo > S.set.target ? el("div", { text: "היעד הוא " + S.set.target + " מ׳ למעגל. כדי לצמצם את מספר המעגלים הם הוארכו עד " + e.stretchedTo + " מ׳" + (e.over ? ", וגם כך הם לא נכנסים בסעפת אחת. עם סעפת שנייה כל מעגל נשאר עד היעד." : ".") }) : null));
  put(p, 
    e.over ? fitNote(f, e) : null,
    e.route && e.route.cross ? el("div", { class: "note" + (e.route.cross.length ? " warn" : "") }, e.route.cross.length ? el("strong", { text: "בדיקה עצמית: ב־" + e.route.cross.length + " מקומות צינורות של מעגלים שונים מצטלבים." }) : el("strong", { text: "בדיקה עצמית: אין אף הצטלבות בין צינורות." }), e.route.cross.length ? el("div", { text: "המקומות מסומנים על השרטוט בעיגול כתום." }) : el("div", { text: "הצנרת מונחת על רשת של 5 ס״מ, כמו על לוחות הפינים. משבצת שמעגל אחד תפס סגורה לכל האחרים." }),
      e.route.cold ? el("div", { text: e.route.cold.total >= 0.5 ? "כיסוי: " + fmt(e.route.cold.total, 1) + " מ״ר (" + fmt(100 * e.route.cold.total / Math.max(1, e.route.cold.heated), 1) + "%) מהרצפה המחוממת רחוקים יותר מ־20 ס״מ מצינור." + (e.route.cold.patches.length ? " המקומות הגדולים מסומנים בעיגול כחול מקווקו." : "") : "כיסוי: כל הרצפה המחוממת נמצאת עד 20 ס״מ מצינור." }) : null) : null,
    e.skipped && e.skipped.length ? el("div", { class: "note", text: "בלי מעגל משלהם, כי צנרת המעבר שעוברת בהם מכסה את הרצפה: " + e.skipped.map(i => f.rooms[i] ? f.rooms[i].name : "").filter(Boolean).join(", ") + "." }) : null,
    e.route && e.route.spir.some(q => q.noRoute) ? el("div", { class: "note warn" }, el("strong", { text: e.route.spir.filter(q => q.noRoute).length + " מעגלים בלי צנרת מהסעפת." }), el("div", { text: "לחדר בלי פתח מסמנים פריצת קיר בשלב ״אזורים ופריצות״. מעגל שלא נמצא לו מסלול פנוי מופיע בטבלת האורכים." })) : null,
    el("div", { class: "dimgrid" }, el("label", { class: "dimf" }, el("span", { text: "פריסה בחדר" }), el("select", { "aria-label": "צורת הפריסה של המעגל בחדר", onchange: ev => { pushUndo(); S.set.pattern = ev.target.value; changed(); } }, [["serp", "זיגזג"], ["spiral", "ספירלה"]].map(o => el("option", { value: o[0], text: o[1], selected: (S.set.pattern || "serp") === o[0] ? "" : null })))),
      el("label", { class: "dimf" }, el("span", { text: "מרווח מעבר, ס״מ" }), el("select", { "aria-label": "המרווח בין צינורות המעבר בסנטימטרים", onchange: ev => { pushUndo(); S.set.transit = +ev.target.value; changed(); } }, [5, 10, 15].map(v => el("option", { value: String(v), text: String(v), selected: (S.set.transit || 10) === v ? "" : null }))))),
    el("p", { text: "כל הצינורות רצים בקווים ישרים עם פניות בזווית ישרה, כמו על לוחות הפינים, ורדיוס הכיפוף מצויר בכל פנייה. צנרת המעבר עוברת מחדר לחדר רק דרך פתחים ופריצות שסומנו, והפריסה בחדר ממלאת את השטח שנשאר." }), nextBtn("המשך לבדיקת אורכים", 11));
}
/* stage 5: every loop against the longest length allowed; a loop that is too long is split in one press */
function panelLengths(p) {
  const f = curFloor(), e = evalCur(); put(p, el("h2", { text: "אורכי המעגלים" }));
  const ms = mansOf(f), two = ms.length > 1, maxP = S.set.maxPorts; if (!ms.length || !e) { put(p, el("div", { class: "note warn", text: "קודם ממקמים את הסעפת ויוצרים את המעגלים." })); return; }
  put(p, el("p", { text: "מעגל ארוך מהגבול מסומן באדום. ״פצל״ מחלק את החדר למעגל נוסף, ו״אחד״ מוריד מעגל. ״אוטומטי״ מחזיר את החלוקה לחישוב של התוכנה." }),
    el("div", { class: "dimgrid" }, el("label", { class: "dimf" }, el("span", { text: "יעד, מ׳" }), el("input", { type: "number", inputmode: "numeric", min: "40", max: "150", step: "5", value: String(S.set.target), "aria-label": "אורך יעד למעגל במטרים", onchange: setNum("target", 40, 150) })),
      el("label", { class: "dimf" }, el("span", { text: "גבול, מ׳" }), el("input", { type: "number", inputmode: "numeric", min: "40", max: "200", step: "5", value: String(S.set.limit), "aria-label": "אורך מרבי למעגל במטרים", onchange: setNum("limit", 40, 200) }))));
  const row = (name, sp, n, len, st, note, m, act) => el("tr", { class: st === "תקין" ? null : "bad" }, el("td", null, name, note ? el("div", { class: "num", text: note }) : null, act || null), two ? el("td", { class: "n", text: String(m + 1) }) : null, el("td", null, sp), el("td", { class: "n", text: String(n) }), el("td", { class: "n", text: fmt(len, 1) }), el("td", { text: st }));
  const rows = [];
  e.loops.forEach((l, li) => { if (l.kind !== "bypass") return; rows.push(row((e.route && e.route.tags[li] ? e.route.tags[li] + " · " : "") + "Bypass, קטע " + (l.run + 1) + (e.loops.filter(q => q.kind === "bypass" && q.run === l.run).length > 1 ? " חלק " + l.part : ""), "", 1, l.len, loopState(l), (l.unreachable ? "המרחק לסעפת הוא הערכה" : fmt(l.seg, 1) + " מ׳ לאורך הקיר") + " · ללא ראש חשמלי", l.m)); });
  e.loops.forEach((l, li) => { if (l.kind !== "room") return; const r = f.rooms[l.room], parts = (e.spir || []).filter(q => q.loop === li), dr = parts.map(q => fmt(q.drawn, 1)), drMax = parts.reduce((m, q) => Math.max(m, q.drawn), 0), coldM = e.route && e.route.cold ? (l.rooms || [l.room]).reduce((s, ri) => s + (e.route.cold.byRoom[ri] || 0), 0) : 0, low = coldM >= 0.5,
      notes = [(l.rooms || []).length > 1 ? "מעגל משותף לכמה חדרים" : null, parts.some(q => q.noWay) ? "אין פתח לחדר, ולכן אין צנרת מהסעפת. מסמנים פריצת קיר בשלב ״אזורים ופריצות״" : parts.some(q => q.noRoute) ? "לא נמצא מסלול פנוי מהסעפת בלי לחצות צנרת אחרת" : null, dr.length ? "בשרטוט: " + dr.join(", ") + " מ׳" : null, low ? fmt(coldM, 1) + " מ״ר בחדר רחוקים יותר מ־20 ס״מ מצינור" : null].filter(Boolean).join(" · "), st = parts.some(q => q.noRoute) ? "אין מסלול" : drMax > S.set.limit ? "חריגה" : (drMax > S.set.target && loopState(l) === "תקין") ? "אזהרה" : loopState(l);
    const rs = (l.rooms || [l.room]).map(ri => f.rooms[ri]), shared = rs.length > 1, fixed = rs.some(q => q.nfix || q.solo), sb = (t, fn, aria) => el("button", { class: "btn small", "aria-label": aria + " " + l.name, onclick: () => { pushUndo(); fn(); changed(); } }, t),
      act = el("div", { class: "row", style: "margin-top:4px" }, shared ? sb("הפרד", () => { for (const q of rs) q.solo = true; }, "הפרד את המעגל המשותף") : sb("פצל", () => { r.nfix = l.n + 1; }, "פצל למעגל נוסף את"), !shared && l.n > 1 ? sb("אחד", () => { r.nfix = l.n - 1; }, "הורד מעגל אחד מ") : null, fixed ? sb("אוטומטי", () => { for (const q of rs) { delete q.nfix; delete q.solo; } }, "חזור לחלוקה אוטומטית של") : null);
    rows.push(row((parts.length && parts[0].tag ? parts.map(q => q.tag).join(", ") + " · " : "") + l.name, el("select", { "aria-label": "מרווח בחדר " + l.name, style: "min-height:30px;padding:2px 4px", onchange: ev => { pushUndo(); for (const ri of (l.rooms || [l.room])) f.rooms[ri].sp = +ev.target.value; changed(); } }, [10, 15, 20].map(v => el("option", { value: String(v), text: String(v), selected: (r.sp || S.set.spacing) === v ? "" : null }))), l.n, l.len, st, notes || null, l.m, act)); });
  put(p, el("div", { class: "scroll" }, el("table", { class: "sum" }, el("thead", null, el("tr", null, el("th", { text: "מעגל" }), two ? el("th", { class: "n", text: "סעפת" }) : null, el("th", { text: "מרווח" }), el("th", { class: "n", text: "כמות" }), el("th", { class: "n", text: "אורך, מ׳" }), el("th", { text: "מצב" }))), el("tbody", null, rows))),
    el("div", { class: "note" + (e.viol ? " warn" : "") }, el("strong", { text: "סך הכול " + e.ports + " מעגלים, " + fmt(e.total, 0) + " מ׳ צנרת" }), el("br"), "המעגל הארוך ביותר " + fmt(e.max, 1) + " מ׳, והקצר ביותר " + fmt(e.min, 1) + " מ׳.", el("div", { text: ms.map((m, i) => (two ? "סעפת " + (i + 1) : "הסעפת") + ": " + (e.portsBy[i] || 0) + " מעגלים, באורך " + manLen(f, i) + " ס״מ" + ((e.portsBy[i] || 0) > maxP ? " (מעל המקסימום של " + maxP + ")" : "")).join(" · ") }), el("div", { text: e.loops.some(l => l.kind === "bypass") ? "ראשים חשמליים: " + (e.ports - e.loops.filter(l => l.kind === "bypass").length) + ". מעגלי ה־Bypass פתוחים תמיד, בלי ראש חשמלי." : "אין מעגל Bypass פעיל, ולכן אין סירקולציה קבועה כשכל הראשים החשמליים סגורים." })),
    nextBtn("המשך לתוצאות", 12));
}
/* ---------- stage 2: heat loss (for now: the output each room needs, set per square metre) ---------- */
const WET = ["חדר רחצה", "שירותים"];
function roomTi(r) { return r.ti || (WET.includes(r.type) ? 24 : S.set.tin); }
function roomQ(r) { return r.q || S.set.q; }
const COVERS = [[0.02, "אריחים או קרמיקה"], [0.04, "ויניל"], [0.1, "פרקט או למינציה"], [0.15, "שטיח"]];   /* resistance of the floor finish, m2K/W */
/* does the floor of each heated room give the heat the room needs, at its spacing and at the water temperatures of the system (EN 1264-2) */
function floorCheck(f) {
  const D = S.set.pipe / 1000, R = S.set.cover == null ? 0.02 : S.set.cover, su = (S.set.screed || 45) / 1000, tv = S.set.tf, tr = S.set.tr, sg = Math.max(1, tv - tr), out = [];
  f.rooms.forEach((r, i) => { if (!r.heated || !PLAN || !(PLAN.areaPipe[i] > 0.2)) return; const ti = roomTi(r), need = roomQ(r), sp = r.sp || S.set.spacing, dH = meanDiff(tv, tr, ti), K = floorKH(sp / 100, R, su, D), gives = K * dH;
    let rec = null; for (const s of [20, 15, 10]) if (floorKH(s / 100, R, su, D) * dH >= need) { rec = s; break; }
    const dNeed = need / K, E = Math.exp(sg / Math.max(0.1, dNeed)), tvNeed = ti + sg * E / (E - 1);   /* the flow temperature at which this spacing is enough, with the same spread */
    out.push({ i, name: r.name, need, gives, ok: gives >= need - 0.5, sp, rec, tvNeed }); });
  return out;
}
function applyRecSpacing() {
  const f = curFloor(), fc = floorCheck(f); pushUndo(); let n = 0; for (const q of fc) { const want = q.rec || 10, r = f.rooms[q.i]; if (want === q.sp) continue; if (want === S.set.spacing) delete r.sp; else r.sp = want; n++; }
  if (n) { changed(); flash("המרווח עודכן ב־" + n + " חדרים, והמעגלים חושבו מחדש."); } else flash("המרווחים כבר מתאימים. אין מה לשנות.");
}
function numF(label, key, lo, hi, step, aria) { return el("label", { class: "dimf" }, el("span", { text: label }), el("input", { type: "number", inputmode: "decimal", min: String(lo), max: String(hi), step: String(step || 1), value: String(S.set[key]), "aria-label": aria || label, onchange: setNum(key, lo, hi) })); }
function panelHeat(p) {
  const f = curFloor(), u = S.unit; put(p, el("h2", { text: "הפסדי חום" }), el("p", { text: "לכל חדר קובעים את טמפרטורת התכנון ואת ההספק שהרצפה צריכה לספק. מהמספרים האלה נגזרות בשלב ״תוצאות״ הספיקה בכל מעגל וטמפרטורת הרצפה." }),
    el("div", { class: "dimgrid" }, numF("טמפ׳ חוץ, °C", "tout", -15, 20, 1, "טמפרטורת החוץ לתכנון במעלות"), numF("טמפ׳ פנים, °C", "tin", 16, 26, 1, "טמפרטורת הפנים לתכנון במעלות"), numF("הספק, ואט למ״ר", "q", 20, 150, 5, "ההספק הנדרש בוואט למטר רבוע")));
  if (!f || !f.rooms.length) { put(p, el("div", { class: "note warn", text: "קודם מסמנים את החדרים." })); return; }
  let tot = 0; const rows = f.rooms.filter(r => r.heated).map(r => { const a = polyArea(r.pts) * u * u / 1e4, b = Math.min(a, blockedArea(r, f.zones, u, 5)), n = a - b, w = n * roomQ(r); tot += w;
    const inp = (val, lo, hi, fn, aria) => el("input", { type: "number", inputmode: "decimal", style: "width:64px;min-height:30px;padding:2px 4px", min: String(lo), max: String(hi), value: String(val), "aria-label": aria + " " + r.name, onchange: e => { const v = parseFloat(e.target.value); if (!(v >= lo && v <= hi)) { renderAll(); return; } pushUndo(); fn(v); changed(); } });
    return el("tr", null, el("td", { text: r.name }), el("td", { class: "n", text: fmt(n, 1) }), el("td", null, inp(roomTi(r), 10, 30, v => { r.ti = v; }, "טמפרטורת התכנון של")), el("td", null, inp(roomQ(r), 10, 200, v => { r.q = v; }, "ההספק למטר רבוע של")), el("td", { class: "n", text: fmt(w, 0) })); });
  put(p, el("div", { class: "scroll" }, el("table", { class: "sum" }, el("thead", null, el("tr", null, el("th", { text: "חדר" }), el("th", { class: "n", text: "מ״ר לחימום" }), el("th", { text: "°C" }), el("th", { text: "ואט למ״ר" }), el("th", { class: "n", text: "ואט" }))), el("tbody", null, rows, el("tr", { class: "tot" }, el("td", { text: "סך הכול" }), el("td"), el("td"), el("td"), el("td", { class: "n", text: fmt(tot, 0) }))))),
    el("div", { class: "note" }, el("strong", { text: "הפסד החום של הקומה: " + fmt(tot / 1000, 2) + " קילוואט" }), el("br"), "ההספק למטר רבוע הוא מספר שאתה קובע. חישוב מלא לפי קירות, חלונות ובידוד עוד לא נבנה."),
    nextBtn("המשך למערכת", 6));
}
/* ---------- stage 3: the floor system and the pipe ---------- */
function panelSystem(p) {
  put(p, el("h2", { text: "מערכת" }), el("p", { text: "ההגדרות של הצינור ושל הפריסה. הן חלות על כל הבית, ואת המרווח אפשר לשנות אחר כך לכל חדר בנפרד." }),
    el("h3", { text: "צינור" }), el("div", { class: "dimgrid" }, el("label", { class: "dimf" }, el("span", { text: "קוטר, מ״מ" }), el("select", { "aria-label": "קוטר הצינור במילימטרים", onchange: e => { pushUndo(); S.set.pipe = +e.target.value; changed(); } }, [16, 17, 20].map(v => el("option", { value: String(v), text: String(v), selected: S.set.pipe === v ? "" : null })))),
      numF("אורך מרבי, מ׳", "limit", 40, 200, 5, "האורך המרבי של מעגל במטרים"), numF("אורך יעד, מ׳", "target", 40, 150, 5, "אורך היעד של מעגל במטרים"), numF("רדיוס כיפוף, ס״מ", "bend", 5, 20, 1, "רדיוס הכיפוף המזערי בסנטימטרים")),
    el("h3", { text: "רצפה" }), el("div", { class: "dimgrid" }, el("label", { class: "dimf" }, el("span", { text: "כיסוי הרצפה" }), el("select", { "aria-label": "סוג כיסוי הרצפה", onchange: e => { pushUndo(); S.set.cover = +e.target.value; changed(); } }, COVERS.map(o => el("option", { value: String(o[0]), text: o[1], selected: Math.abs((S.set.cover == null ? 0.02 : S.set.cover) - o[0]) < 1e-6 ? "" : null })))),
      numF("מדה מעל הצינור, מ״מ", "screed", 20, 100, 5, "עובי המדה מעל הצינור במילימטרים")),
    el("h3", { text: "פריסה" }), el("div", { class: "dimgrid" }, el("label", { class: "dimf" }, el("span", { text: "מרווח בחדר, ס״מ" }), el("select", { "aria-label": "המרווח בין הצינורות בחדר בסנטימטרים", onchange: e => { pushUndo(); S.set.spacing = +e.target.value; TOP = null; changed(); } }, [10, 15, 20].map(v => el("option", { value: String(v), text: String(v), selected: S.set.spacing === v ? "" : null })))),
      el("label", { class: "dimf" }, el("span", { text: "מרווח מעבר, ס״מ" }), el("select", { "aria-label": "המרווח בין צינורות המעבר בסנטימטרים", onchange: e => { pushUndo(); S.set.transit = +e.target.value; changed(); } }, [5, 10, 15].map(v => el("option", { value: String(v), text: String(v), selected: (S.set.transit || 10) === v ? "" : null })))),
      el("label", { class: "dimf" }, el("span", { text: "מרחק מהקיר, ס״מ" }), el("select", { "aria-label": "המרחק בין הקירות לפריסה בסנטימטרים", onchange: e => { pushUndo(); S.set.edge = +e.target.value; changed(); } }, [5, 10, 15, 20].map(v => el("option", { value: String(v), text: String(v), selected: (S.set.edge || 10) === v ? "" : null })))),
      el("label", { class: "dimf" }, el("span", { text: "צורת הפריסה" }), el("select", { "aria-label": "צורת הפריסה של המעגל בחדר", onchange: e => { pushUndo(); S.set.pattern = e.target.value; changed(); } }, [["serp", "זיגזג"], ["spiral", "ספירלה"]].map(o => el("option", { value: o[0], text: o[1], selected: (S.set.pattern || "serp") === o[0] ? "" : null }))))),
    el("div", { class: "dimgrid" }, el("label", { class: "dimf", style: "grid-column:1/-1" }, el("span", { text: "סידור צנרת המעבר" }), el("select", { "aria-label": "איך מסדרים את צנרת המעבר", onchange: e => { pushUndo(); S.set.lanes = e.target.value; changed(); } }, [["wall", "לאורך הקירות, מה־Bypass פנימה"], ["mid", "כצרור באמצע החלל"]].map(o => el("option", { value: o[0], text: o[1], selected: (S.set.lanes || "wall") === o[0] ? "" : null }))))),
    el("p", { text: "לאורך הקירות: ה־Bypass רץ 10 ס״מ מהקיר החיצוני, המעגל שהולך הכי רחוק מונח לידו במרווח המעבר, והמעגל הבא לידו, וכן הלאה. ליד הסעפת הצינורות יוצאים במרחק 5 ס״מ זה מזה." }),
    el("h3", { text: "מים וסעפת" }), el("div", { class: "dimgrid" }, numF("הזנה, °C", "tf", 25, 55, 1, "טמפרטורת ההזנה במעלות"), numF("חזרה, °C", "tr", 20, 50, 1, "טמפרטורת החזרה במעלות"), numF("יציאות בסעפת", "maxPorts", 2, 16, 1, "מספר היציאות המרבי בסעפת"),
      el("label", { class: "dimf" }, el("span", { text: "גלילים, מ׳" }), el("input", { type: "text", value: S.set.rolls || "", "aria-label": "אורכי הגלילים שאפשר לקנות, במטרים, מופרדים בפסיקים", onchange: e => { pushUndo(); S.set.rolls = e.target.value; changed(); } }))),
    S.set.tr >= S.set.tf ? el("div", { class: "note warn", text: "טמפרטורת החזרה צריכה להיות נמוכה מטמפרטורת ההזנה." }) : null,
    nextBtn("המשך למעגלים", 7));
}
/* ---------- stage 6: results per loop (flow, pressure drop, floor temperature) ---------- */
function loopResults(f, e) {
  const ctx = PLAN, id = ({ 16: 12, 17: 13, 20: 16 })[S.set.pipe] || 12, D = id / 1000, A = Math.PI * D * D / 4, dT = Math.max(1, S.set.tf - S.set.tr), out = [];
  const hyd = (W, L) => { const lpm = W * 60 / (4186 * dT), v = lpm / 60000 / A, Re = v * D / 0.75e-6, fr = Re < 1 ? 0 : Re < 2300 ? 64 / Re : 0.3164 / Math.pow(Re, 0.25); return { lpm, v, kpa: fr * (L / D) * 994 * v * v / 2 / 1000 }; };
  // every room's heat is divided among the loops by the metres of pipe each has in that room: transit pipes heat the rooms they cross
  const sh = e.route && e.route.share, R = f.rooms.length, Qr = f.rooms.map((r, i) => r.heated ? ctx.areaPipe[i] * roomQ(r) : 0), T = new Float64Array(R); if (sh) for (const k in sh) for (let i = 0; i < R; i++) T[i] += sh[k][i];
  const loadOf = key => { const a = sh && sh[key]; if (!a) return null; let W = 0; for (let i = 0; i < R; i++) if (T[i] > 0) W += Qr[i] * a[i] / T[i]; return W; };
  e.loops.forEach((l, li) => { if (l.kind === "bypass") { const s = loadOf("B" + li), W = s == null ? l.seg * 0.225 * S.set.q : s, h = hyd(W, l.len); out.push({ name: (e.route && e.route.tags[li]) || "Bypass", m: l.m, W, len: l.len, lpm: h.lpm, kpa: h.kpa, v: h.v, tf: null, byp: true }); return; }
    const rooms = (l.rooms || [l.room]), Wall = rooms.reduce((s, ri) => s + ctx.areaPipe[ri] * roomQ(f.rooms[ri]), 0), r0 = f.rooms[rooms[0]], q = roomQ(r0), tfl = roomTi(r0) + Math.pow(q / 8.92, 1 / 1.1), all = e.spir || [];
    let k = 0; all.forEach((pt, si) => { if (pt.loop !== li) return; k++; const s = loadOf("F" + si), W = s == null ? Wall / l.n : s, len = pt.drawn, h = hyd(W, len); out.push({ name: (pt.tag ? pt.tag + " · " : "") + l.name, m: l.m, W, len, lpm: h.lpm, kpa: h.kpa, v: h.v, tf: tfl, lim: WET.includes(r0.type) ? 33 : 29, dead: !!pt.noRoute }); });
    for (; k < l.n; k++) { const W = Wall / l.n, h = hyd(W, l.len); out.push({ name: l.name, m: l.m, W, len: l.len, lpm: h.lpm, kpa: h.kpa, v: h.v, tf: tfl, lim: WET.includes(r0.type) ? 33 : 29 }); } });
  return out;
}
function panelResults(p) {
  const f = curFloor(), e = evalCur(); put(p, el("h2", { text: "תוצאות" })); if (!e || !mansOf(f).length) { put(p, el("div", { class: "note warn", text: "קודם ממקמים את הסעפת ויוצרים את המעגלים." })); return; }
  const res = loopResults(f, e), ms = mansOf(f), dT = S.set.tf - S.set.tr;
  put(p, el("p", { text: "לכל מעגל: ההספק שהוא מספק, הספיקה, מפל הלחץ בצינור וטמפרטורת הרצפה. מים " + S.set.tf + "/" + S.set.tr + " °C, צינור " + S.set.pipe + " מ״מ." }),
    el("div", { class: "scroll" }, el("table", { class: "sum" }, el("thead", null, el("tr", null, el("th", { text: "מעגל" }), el("th", { class: "n", text: "ואט" }), el("th", { class: "n", text: "ליטר לדקה" }), el("th", { class: "n", text: "קילופסקל" }), el("th", { class: "n", text: "רצפה °C" }))),
      el("tbody", null, res.map(r => { const bad = r.kpa > 25 || (r.tf != null && r.tf > r.lim); return el("tr", { class: bad ? "bad" : null }, el("td", null, r.name, bad ? el("div", { class: "num", text: [r.kpa > 35 ? "מפל לחץ מעל 35 קילופסקל (350 מיליבר), הגבול למעגל" : r.kpa > 25 ? "מפל לחץ מעל 25 קילופסקל: גבוה, אך מתחת לגבול של 35" : null, r.tf != null && r.tf > r.lim ? "רצפה חמה מ־" + r.lim + " °C" : null].filter(Boolean).join(" · ") }) : null), el("td", { class: "n", text: fmt(r.W, 0) }), el("td", { class: "n", text: fmt(r.lpm, 2) }), el("td", { class: "n", text: fmt(r.kpa, 1) }), el("td", { class: "n", text: r.tf == null ? "" : fmt(r.tf, 1) })); })))));
  ms.forEach((m, i) => { const mine = res.filter(r => (r.m || 0) === i); if (!mine.length) return; const flow = mine.reduce((s, r) => s + r.lpm, 0), head = mine.reduce((s, r) => Math.max(s, r.kpa), 0), W = mine.reduce((s, r) => s + r.W, 0);
    put(p, el("div", { class: "note" }, el("strong", { text: (ms.length > 1 ? "סעפת " + (i + 1) : "הסעפת") + ": " + fmt(flow, 1) + " ליטר לדקה, " + fmt(head, 1) + " קילופסקל" }), el("br"), mine.length + " מעגלים, " + fmt(W / 1000, 2) + " קילוואט. מפל הלחץ הוא של המעגל הקשה ביותר, בלי הסעפת, הברזים וקו ההזנה.")); });
  if (dT <= 0) put(p, el("div", { class: "note warn", text: "טמפרטורת החזרה צריכה להיות נמוכה מטמפרטורת ההזנה. מתקנים בשלב ״מערכת״." }));
  else { const fc = floorCheck(f), short = fc.filter(q => !q.ok), tvAll = fc.reduce((m, q) => Math.max(m, q.tvNeed), 0), cov = (COVERS.find(o => Math.abs(o[0] - (S.set.cover == null ? 0.02 : S.set.cover)) < 1e-6) || [0, "כיסוי"])[1];
    put(p, el("h3", { text: "האם הרצפה מספקת את החום" }), el("p", { text: "לכל חדר: ההספק שהוא צריך לעומת מה שהרצפה נותנת במרווח שלו, במים " + S.set.tf + "/" + S.set.tr + " °C, עם " + cov + " ומדה של " + (S.set.screed || 45) + " מ״מ מעל הצינור." }),
      el("div", { class: "scroll" }, el("table", { class: "sum" }, el("thead", null, el("tr", null, el("th", { text: "חדר" }), el("th", { class: "n", text: "מרווח" }), el("th", { class: "n", text: "נדרש, ואט למ״ר" }), el("th", { class: "n", text: "הרצפה נותנת" }), el("th", { class: "n", text: "מרווח מומלץ" }))),
        el("tbody", null, fc.map(q => el("tr", { class: q.ok ? null : "bad" }, el("td", null, q.name, q.ok ? null : el("div", { class: "num", text: q.rec ? "חסר. מרווח " + q.rec + " ס״מ מספיק" : "חסר גם במרווח 10. נדרשת הזנה של " + fmt(Math.ceil(q.tvNeed), 0) + " °C" })), el("td", { class: "n", text: String(q.sp) }), el("td", { class: "n", text: fmt(q.need, 0) }), el("td", { class: "n", text: fmt(q.gives, 0) }), el("td", { class: "n", text: q.rec ? String(q.rec) : "10" })))))),
      el("div", { class: "note" + (short.length ? " warn" : "") }, el("strong", { text: short.length ? "ב־" + short.length + " מתוך " + fc.length + " חדרים הרצפה לא מספקת את ההספק." : "בכל " + fc.length + " החדרים הרצפה מספקת את ההספק." }), el("br"), short.length ? "במרווחים הנוכחיים נדרשת טמפרטורת הזנה של " + fmt(Math.ceil(tvAll), 0) + "/" + fmt(Math.ceil(tvAll) - dT, 0) + " °C כדי לכסות את כל החדרים. אפשר גם לצופף את הצנרת." : "ההזנה הנמוכה ביותר שעדיין מכסה את כל החדרים במרווחים האלה: " + fmt(Math.ceil(tvAll), 0) + " °C.",
        fc.some(q => (q.rec || 10) !== q.sp) ? el("div", { class: "row", style: "margin-top:8px" }, el("button", { class: "btn", onclick: applyRecSpacing }, "החל את המרווח המומלץ בכל החדרים")) : null)); }
  put(p, el("div", { class: "note", text: "זה חישוב מקורב. ההספק של כל חדר מתחלק בין המעגלים לפי אורך הצנרת שיש לכל אחד בחדר, כולל צנרת שרק עוברת בו. מפל הלחץ לפי נוסחת בלזיוס בצינור ישר, וטמפרטורת הרצפה לפי העקומה הבסיסית של התקן האירופי 1264. הספק הרצפה לפי הנוסחה של EN 1264-2 לצנרת בתוך מדה, עם צינור בעובי דופן 2 מ״מ, והוא תלוי בכיסוי ובעובי המדה שהוגדרו בשלב ״מערכת״. הספיקה שבטבלה היא מה שמכוונים במד הספיקה של כל מעגל." }), nextBtn("המשך לייצוא", 13));
}
function panelSummary(p) {
  put(p, el("h2", { text: "ייצוא" }), el("p", { class: "plain", text: "פרויקט: " + (S.name || "") + (S.designer ? " · מתכנן: " + S.designer : "") }));
  let gt = 0, gn = 0; const u = S.unit;
  S.floors.forEach(f => {
    put(p, el("h3", { text: f.name }));
    if (!f.rooms.length) { put(p, el("p", { text: "בקומה הזו עדיין לא סומנו חדרים." })); return; }
    let ta = 0, tb = 0, tn = 0; const rows = f.rooms.map(r => { const a = polyArea(r.pts) * u * u / 1e4, b = Math.min(a, blockedArea(r, f.zones, u, 5)), n = r.heated ? a - b : 0; ta += a; tb += r.heated ? b : 0; tn += n;
      return el("tr", { class: r.heated ? null : "off" }, el("td", { text: r.name }), el("td", { text: r.type }), el("td", { class: "n", text: fmt(a, 1) }), el("td", { class: "n", text: r.heated ? fmt(b, 1) : "" }), el("td", { class: "n", text: r.heated ? fmt(n, 1) : "לא מחומם" })); });
    gt += ta; gn += tn;
    put(p, el("div", { class: "scroll" }, el("table", { class: "sum" }, el("thead", null, el("tr", null, el("th", { text: "חדר" }), el("th", { text: "סוג" }), el("th", { class: "n", text: "שטח, מ״ר" }), el("th", { class: "n", text: "חסום" }), el("th", { class: "n", text: "לחימום" }))),
      el("tbody", null, rows, el("tr", { class: "tot" }, el("td", { text: "סך הכול" }), el("td"), el("td", { class: "n", text: fmt(ta, 1) }), el("td", { class: "n", text: fmt(tb, 1) }), el("td", { class: "n", text: fmt(tn, 1) }))))));
  });
  if (gn > 0) {
    const panels = Math.ceil(gn / 1.12), packs = Math.ceil(panels / 12);
    put(p, el("div", { class: "note" }, el("strong", { text: "שטח לחימום בכל הבית: " + fmt(gn, 1) + " מ״ר" }), el("br"), "בלוחות של 140 על 80 ס״מ אלה כ־" + panels + " לוחות, כלומר " + packs + " מארזים של 12, לפני פחת חיתוך."));
  }
  const f0 = curFloor(), e = f0 && mansOf(f0).length && S.unitOk ? evalCur() : null;
  if (e) { if (!e.route) { try { routeNow(); } catch (err) { } } const ev = EVAL || e, lens = []; ev.loops.forEach((l, li) => { if (l.kind === "bypass") { lens.push(l.len); return; } const parts = (ev.spir || []).filter(q => q.loop === li); for (let k = 0; k < l.n; k++) lens.push(parts[k] ? parts[k].drawn : l.len); });
    const rolls = String(S.set.rolls || "").split(/[^0-9.]+/).map(Number).filter(v => v > 0).sort((a, b) => a - b), cnt = {}; if (!rolls.length) rolls.push(100);
    // loops are cut from rolls, several to a roll where they fit: for every roll length, pack the longest loops first, and keep the length that buys the least pipe
    let bestR = null; for (const RL of rolls) { if (lens.some(L => L > RL)) continue; const bins = []; for (const L of lens.slice().sort((a, b) => b - a)) { let k = bins.findIndex(v => v + L <= RL); if (k < 0) { bins.push(0); k = bins.length - 1; } bins[k] += L; } if (!bestR || bins.length * RL < bestR.n * bestR.len || (bins.length * RL === bestR.n * bestR.len && RL > bestR.len)) bestR = { len: RL, n: bins.length }; }
    if (bestR) cnt[bestR.len] = bestR.n; else for (const L of lens) { const r = rolls.find(v => v >= L) || rolls[rolls.length - 1]; cnt[r] = (cnt[r] || 0) + 1; }
    const nB = ev.loops.filter(l => l.kind === "bypass").length, tot = lens.reduce((s, v) => s + v, 0), ms = mansOf(f0), item = (a, b) => el("tr", null, el("td", { text: a }), el("td", { class: "n", text: b }));
    put(p, el("h3", { text: "כתב כמויות, " + f0.name }), el("div", { class: "scroll" }, el("table", { class: "sum" }, el("thead", null, el("tr", null, el("th", { text: "פריט" }), el("th", { class: "n", text: "כמות" }))), el("tbody", null,
      item("צינור " + S.set.pipe + " מ״מ, סך הכול", fmt(tot, 0) + " מ׳"), Object.keys(cnt).sort((a, b) => a - b).map(r => item("גלילים של " + r + " מ׳", String(cnt[r]))), bestR ? item("עודף צינור בגלילים", fmt(bestR.n * bestR.len - tot, 0) + " מ׳") : null,
      ms.map((m, i) => item((ms.length > 1 ? "סעפת " + (i + 1) : "סעפת") + ", יציאות", String(ev.portsBy[i] || 0))), item("ראשים חשמליים", String(ev.ports - nB)), item("מעגלי Bypass, בלי ראש חשמלי", String(nB))))),
      el("div", { class: "note", text: "כל מעגל נחתך מגליל בחתיכה אחת, בלי חיבורים. כמה מעגלים נחתכים מאותו גליל כשהם נכנסים בו, ונבחר אורך הגליל שדורש לקנות הכי מעט צינור. הלוחות מופיעים למעלה, לפי השטח לחימום." })); }
  put(p, HAS_SAMPLE ? el("div", { class: "note", text: "להדפסה או לשמירה כקובץ PDF: בתפריט של הדף בוחרים Export ואז PDF." }) : el("div", { class: "row" }, el("button", { class: "btn primary", onclick: () => { try { window.print(); } catch (err) { } } }, "הדפס או שמור כ־PDF")),
    el("p", { text: "ההדפסה כוללת את השרטוט כפי שהוא מוצג עכשיו ואת הטבלאות. שרטוט בקנה מידה על גיליון, דוח הפסדי חום וטבלת סעפת למתקין עוד לא נבנו." }));
}
function renderPanel() { const p = $("#panel"); const top = p.scrollTop; p.replaceChildren();
  if (store.mode === "gh" && cloud.conflict && GEO) put(p, el("div", { class: "note warn" }, el("strong", { text: "מישהו אחר שמר גרסה חדשה של הפרויקט הזה." }), el("br"), "השינויים שלך עוד לא נשמרו בענן. בוחרים איזו גרסה להשאיר:", el("div", { class: "row" }, el("button", { class: "btn small", onclick: () => resolveConflict(false) }, "טען את הגרסה מהענן"), sureBtn("שמור את שלי במקומה", "לדרוס את הגרסה שבענן?", () => resolveConflict(true))))); [panelImport, panelLayers, panelFloors, panelScale, panelRooms, panelHeat, panelSystem, panelZones, panelManifold, panelBypass, panelLoops, panelLengths, panelResults, panelSummary][S.step](p); p.scrollTop = top; }
let ROUTING = false;
function renderAll() { renderProj(); if (!stepOk(S.step)) S.step = GEO ? Math.min(S.step, S.floors.length ? 3 : 2) : 0; if (S.step > 13) S.step = 13; if (GEO && S.step >= 8) { plan(); evalCur();
    // laying the pipes takes a moment: the screen is drawn first, with a note, and the pipes appear when they are ready
    if (S.step >= 9 && EVAL && !EVAL.route && !ROUTING) { ROUTING = true; setStatus("מניח את הצנרת…"); setTimeout(() => { try { if (EVAL && !EVAL.route) routeNow(); } finally { ROUTING = false; setStatus(""); renderAll(); } }, 40); } } $("#empty").hidden = !!GEO; renderSteps(); renderPanel(); renderHint(); redraw(); }

/* ---------- import ---------- */
function resetProject() { S = fresh(); GEO = null; PLAN = null; PLANKEY = ""; EVAL = null; EVALKEY = ""; TOP = null; undo = []; redo = []; clSel.clear(); cancelTool(); sel = null; histButtons(); }
function loadSample() {
  try { startProject("תוכנית דוגמה", "sample", "תוכנית דוגמה", unpackGeo(JSON.parse($("#sample").textContent))); }
  catch (e) { setStatus("טעינת הדוגמה נכשלה"); }
}
function decodeDXF(buf) {
  let text = new TextDecoder("utf-8").decode(buf);
  const head = text.slice(0, 20000), ver = (head.match(/\$ACADVER\s+1\s+(AC\d+)/) || [])[1], cp = (head.match(/\$DWGCODEPAGE\s+3\s+ANSI_(\d+)/i) || [])[1];
  if (ver && ver < "AC1021" && cp && cp !== "1252") { try { text = new TextDecoder("windows-" + cp).decode(buf); } catch (e) { } }
  return text;
}
let dwgMod = null;
async function dwgModule() {
  if (dwgMod) return dwgMod; if (!window.__dwgFactory) throw new Error("no reader");
  const bin = Uint8Array.from(atob($("#dwgwasm").textContent.trim()), c => c.charCodeAt(0));
  const wasm = new Uint8Array(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  dwgMod = await window.__dwgFactory({ wasmBinary: wasm, print() { }, printErr() { } }); return dwgMod;
}
async function dwgToDxf(buf) {
  const M = await dwgModule();
  try { M.FS.writeFile("in.dwg", new Uint8Array(buf)); M.dwg_write_dxf("in.dwg", "out.dxf"); return new TextDecoder("utf-8").decode(M.FS.readFile("out.dxf")); }
  finally { for (const f of ["in.dwg", "out.dxf"]) { try { M.FS.unlink(f); } catch (e) { } } }
}
/* ---------- project backup file (website build) ---------- */
const HAS_SAMPLE = !!(document.getElementById("sample") && document.getElementById("sample").textContent.trim().length > 10);
function exportProject() {
  if (!GEO) return; const data = JSON.stringify({ ufhProject: 1, name: S.name, state: S, geo: packGeo(GEO) }), a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "application/json" })); a.download = (S.name || "project").replace(/[\\/:*?"<>|]+/g, "_") + ".ufh.json"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function importProject(obj) {
  const geo = unpackGeo(obj.geo), st = obj.state || {}; await flushSave(); resetProject(); S = Object.assign(fresh(), st); S.set = Object.assign({}, DEF_SET, st.set || {}); if (!st.stv) S.step = ({ 5: 7, 6: 8, 7: 9, 8: 10, 9: 13 })[S.step] || S.step; S.stv = 2; S.pid = null; S.geoChunks = 0;
  registerProject(obj.name || st.name || "פרויקט"); setGeo(geo); renderAll(); fitStep(); setStatus(""); await saveGeo(); scheduleSave();
}
/* ---------- PDF (vector) ---------- */
const PDF_BASE = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/build/"; let pdfLib = null;
async function loadPdfLib() {
  if (pdfLib) return pdfLib; const r = await Promise.all([import(PDF_BASE + "pdf.min.mjs"), import(PDF_BASE + "pdf.worker.min.mjs")]);
  globalThis.pdfjsWorker = r[1]; r[0].GlobalWorkerOptions.workerSrc = PDF_BASE + "pdf.worker.min.mjs"; pdfLib = r[0]; return pdfLib;   // the parser runs on the page itself, no separate worker
}
async function pdfToGeo(buf) {
  const lib = await loadPdfLib(), doc = await lib.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise, page = await doc.getPage(1), ol = await page.getOperatorList(), O = lib.OPS;
  const layers = [], lidx = new Map(), prims = [], texts = [], tot = {}, wid = {}, L = n => { if (!lidx.has(n)) { lidx.set(n, layers.length); layers.push(n); } return lidx.get(n); };
  let m = [1, 0, 0, 1, 0, 0], lw = 1, sc = "#000000", fc = "#000000"; const stack = [], view = page.view, pw = Math.abs(view[2] - view[0]), ph = Math.abs(view[3] - view[1]);
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const stroked = new Set([O.stroke, O.closeStroke, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke]), filled = new Set([O.fill, O.eoFill]);
  const colName = c => { c = String(c || "").toLowerCase(); return c === "#000000" ? "שחור" : c === "#ffffff" ? "לבן" : c; };
  for (let i = 0; i < ol.fnArray.length; i++) { const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === O.save) stack.push([m, lw, sc, fc]); else if (fn === O.restore) { const s = stack.pop(); if (s) { m = s[0]; lw = s[1]; sc = s[2]; fc = s[3]; } }
    else if (fn === O.transform) m = mul(m, a); else if (fn === O.setLineWidth) lw = a[0]; else if (fn === O.setStrokeRGBColor) sc = a[0]; else if (fn === O.setFillRGBColor) fc = a[0];
    else if (fn === O.paintFormXObjectBegin) { stack.push([m, lw, sc, fc]); if (a && a[0]) m = mul(m, a[0]); } else if (fn === O.paintFormXObjectEnd) { const s = stack.pop(); if (s) { m = s[0]; lw = s[1]; sc = s[2]; fc = s[3]; } }
    else if (fn === O.constructPath) { const isS = stroked.has(a[0]), isF = filled.has(a[0]); if (!isS && !isF) continue; const d = a[1] && a[1][0]; if (!d) continue;
      const w = lw * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), name = isS ? "קו " + colName(sc) + " בעובי " + w.toFixed(2) : "מילוי " + colName(fc); if (!isS && String(fc).toLowerCase() === "#ffffff") continue;
      const li = L(name), T = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; let cur = null, sx = 0, sy = 0, px = 0, py = 0;
      const flush = () => { if (cur && cur.length >= 4) { const bb = bboxOf(cur); if (!(bb[2] - bb[0] > 0.97 * pw && bb[3] - bb[1] > 0.97 * ph)) { prims.push({ l: li, p: cur }); let len = 0; for (let q = 0; q + 3 < cur.length; q += 2) len += Math.hypot(cur[q + 2] - cur[q], cur[q + 3] - cur[q + 1]); tot[li] = (tot[li] || 0) + len; if (isS) wid[li] = w; } } cur = null; };
      const add = (x, y) => { const t = T(x, y); cur.push(t[0], t[1]); px = x; py = y; };
      for (let k = 0; k < d.length;) { const c = d[k++];
        if (c === 0) { flush(); cur = []; sx = d[k]; sy = d[k + 1]; add(sx, sy); k += 2; }
        else if (c === 1) { if (cur) add(d[k], d[k + 1]); k += 2; }
        else if (c === 2) { if (cur) { const x0 = px, y0 = py; for (let s = 1; s <= 8; s++) { const t = s / 8, u1 = 1 - t; add(u1 * u1 * u1 * x0 + 3 * u1 * u1 * t * d[k] + 3 * u1 * t * t * d[k + 2] + t * t * t * d[k + 4], u1 * u1 * u1 * y0 + 3 * u1 * u1 * t * d[k + 1] + 3 * u1 * t * t * d[k + 3] + t * t * t * d[k + 5]); } } k += 6; }
        else if (c === 3) { if (cur) { const x0 = px, y0 = py; for (let s = 1; s <= 6; s++) { const t = s / 6, u1 = 1 - t; add(u1 * u1 * x0 + 2 * u1 * t * d[k] + t * t * d[k + 2], u1 * u1 * y0 + 2 * u1 * t * d[k + 1] + t * t * d[k + 3]); } } k += 4; }
        else if (c === 4) { if (cur) add(sx, sy); }
        else break; }
      flush(); }
  }
  try { const tc = await page.getTextContent(), tl = L("טקסט"); for (const it of tc.items) { const s = (it.str || "").trim(); if (s && it.transform) texts.push({ l: tl, x: it.transform[4], y: it.transform[5], t: s }); } } catch (e) { }
  // walls are normally plotted with the heaviest pen: the thickest line style that still carries a real share of the drawing
  let maxLen = 0; for (const k in tot) if (wid[k] != null) maxLen = Math.max(maxLen, tot[k]); let guess = -1; for (const k in tot) if (wid[k] != null && tot[k] >= 0.1 * maxLen && (guess < 0 || wid[k] > wid[guess])) guess = +k;
  return { layers, prims, texts, insunits: 0, kbMode: false, pdf: true, pages: doc.numPages, wallGuess: guess >= 0 ? layers[guess] : null };
}
function isPdf(buf) { const h = new Uint8Array(buf, 0, Math.min(5, buf.byteLength)); return h.length >= 4 && h[0] === 0x25 && h[1] === 0x50 && h[2] === 0x44 && h[3] === 0x46; }
function isDwg(buf) { const h = new Uint8Array(buf, 0, Math.min(6, buf.byteLength)); return h.length >= 4 && h[0] === 0x41 && h[1] === 0x43 && h[2] === 0x31 && (h[3] === 0x30 || h[3] === 0x2e); }
function loadFile(file) {
  if (!file) return; setStatus("קורא את הקובץ…");
  const rd = new FileReader();
  rd.onload = async () => {
    let geo = null, dwg = false, pdf = false;
    try { const h8 = new Uint8Array(rd.result, 0, Math.min(40, rd.result.byteLength)); let head = ""; for (const b of h8) head += String.fromCharCode(b);
      if (/^\s*\{\s*"ufhProject"/.test(head)) { const obj = JSON.parse(new TextDecoder("utf-8").decode(rd.result)); if (obj && obj.geo && obj.geo.P) { await importProject(obj); return; } } } catch (e) { setStatus(""); flash("קובץ הגיבוי פגום ולא ניתן לטעון אותו."); return; }
    try { dwg = isDwg(rd.result); pdf = !dwg && isPdf(rd.result);
      if (pdf) { setStatus("קורא את קובץ ה־PDF…"); await new Promise(r => setTimeout(r, 30)); geo = await pdfToGeo(rd.result); }
      else if (dwg) { setStatus("ממיר את קובץ ה־DWG…"); await new Promise(r => setTimeout(r, 30)); geo = parseDXF(await dwgToDxf(rd.result)); } else geo = parseDXF(decodeDXF(rd.result)); } catch (e) { geo = null; }
    if (!geo || !geo.prims.length) { setStatus(""); flash(pdf ? (geo ? "ב־PDF הזה אין קווים, כנראה כי הוא סרוק או מכיל תמונה. כרגע נתמך רק PDF שיוצא ישירות מתוכנת שרטוט." : "קריאת ה־PDF נכשלה בתצוגה הזו. אפשר לנסות קובץ DWG או DXF.") : dwg ? "קריאת ה־DWG נכשלה בתצוגה הזו. ייצא DXF מתוכנת השרטוט, או שלח את הקובץ ל־Claude בצ׳אט." : "לא הצלחתי לקרוא את הקובץ. נתמכים קובצי DWG, DXF ו־PDF וקטורי."); return; }
    startProject(file.name.replace(/\.[^.]+$/, ""), "upload", file.name, geo);
  };
  rd.onerror = () => { setStatus(""); flash("קריאת הקובץ נכשלה."); };
  rd.readAsArrayBuffer(file);
}

/* ---------- saving: several projects, one index ---------- */
const store = { mode: "none", db: null, uid: null, ready: false };
let saveTimer = null, saving = false, dirty = false, IDX = { v: 1, cur: null, list: [] };
function setStatus(t) { $("#status").textContent = t; }
const docRef = k => store.db.collection("data/users/" + store.uid).doc(k);
/* shared storage: a private GitHub repository. index.json lists the projects, projects/<id>.json holds one project, geo/<id>_<n>.json its plan */
const cloud = { on: false, repo: "", token: "", sha: {}, conflict: false, local: null, touched: new Set(), removed: new Set(), lastCheck: 0, lastSave: 0, isPublic: false };
function cloudCfg() { try { return JSON.parse(localStorage.getItem("ufh_cloud") || "null"); } catch (e) { return null; } }
function keyPath(k) { return k === "index" ? "index.json" : k.slice(0, 2) === "p_" ? "projects/" + k.slice(2) + ".json" : k.slice(0, 2) === "g_" ? "geo/" + k.slice(2) + ".json" : "misc/" + k + ".json"; }
const b64e = s => { const b = new TextEncoder().encode(s); let bin = ""; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(bin); };
const b64d = s => { const bin = atob(s.replace(/\s/g, "")), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return new TextDecoder("utf-8").decode(b); };
const ghHeaders = raw => ({ Authorization: "Bearer " + cloud.token, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" });
function gh(method, path, body, raw) { return fetch("https://api.github.com/repos/" + cloud.repo + "/contents/" + path.split("/").map(encodeURIComponent).join("/") + (method === "GET" ? "?t=" + Date.now() : ""), { method, headers: ghHeaders(raw), body: body ? JSON.stringify(body) : undefined, cache: "no-store" }); }
async function ghGet(path) {
  const r = await gh("GET", path); if (r.status === 404) { delete cloud.sha[path]; return null; } if (!r.ok) throw new Error("gh " + r.status); const j = await r.json(); cloud.sha[path] = j.sha; let text;
  if (j.content && j.encoding === "base64") text = b64d(j.content); else { const r2 = await gh("GET", path, null, true); if (!r2.ok) throw new Error("gh " + r2.status); text = await r2.text(); }
  return JSON.parse(text);
}
async function ghPut(path, obj, msg) {
  const send = () => gh("PUT", path, { message: msg || "עדכון", content: b64e(JSON.stringify(obj)), sha: cloud.sha[path] }); let r = await send();
  if (r.status === 422 && !cloud.sha[path]) { const m = await gh("GET", path); if (m.ok) { cloud.sha[path] = (await m.json()).sha; r = await send(); } }
  if (r.status === 409 || (r.status === 422 && cloud.sha[path])) { const e = new Error("conflict"); e.conflict = true; throw e; }
  if (!r.ok) throw new Error("gh " + r.status); cloud.sha[path] = (await r.json()).content.sha; cloud.lastSave = Date.now();
}
async function ghDel(path, msg) { if (!cloud.sha[path]) { const m = await gh("GET", path); if (!m.ok) return; cloud.sha[path] = (await m.json()).sha; } await gh("DELETE", path, { message: msg || "מחיקה", sha: cloud.sha[path] }); delete cloud.sha[path]; }
const lsGet = k => { try { const v = localStorage.getItem("ufh_" + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
async function putDoc(k, obj, msg) { if (store.mode === "gh") await ghPut(keyPath(k), obj, msg); else if (store.mode === "db") await docRef(k).set(obj); else if (store.mode === "local") localStorage.setItem("ufh_" + k, JSON.stringify(obj)); }
async function getDoc(k) { if (store.mode === "gh") return ghGet(keyPath(k)); if (store.mode === "db") { const s = await docRef(k).get(); return s.exists ? s.data() : null; } if (store.mode === "local") { const v = localStorage.getItem("ufh_" + k); return v ? JSON.parse(v) : null; } return null; }
async function delDoc(k) { try { if (store.mode === "gh") await ghDel(keyPath(k), "מחיקת פרויקט"); else if (store.mode === "db") { const r = docRef(k); if (typeof r.delete === "function") await r.delete(); else await r.set({ v: 0 }); } else if (store.mode === "local") localStorage.removeItem("ufh_" + k); } catch (e) { } }
const entryOf = pid => IDX.list.find(e => e.id === pid) || null;
async function saveIndex() {
  if (!store.ready || store.mode === "none") return;
  if (store.mode !== "gh") { try { await putDoc("index", { v: 1, s: JSON.stringify(IDX) }); } catch (e) { } return; }
  try { localStorage.setItem("ufh_cur_gh", IDX.cur || ""); } catch (e) { } if (!cloud.touched.size && !cloud.removed.size) return;
  for (let attempt = 0; attempt < 4; attempt++) {   // two people can add projects at the same time: on a clash, take the newer list and put our own changes on top
    try { await ghPut("index.json", { v: 1, list: IDX.list }, "רשימת הפרויקטים"); cloud.touched.clear(); cloud.removed.clear(); return; }
    catch (e) { if (!e.conflict) { setStatus("עדכון רשימת הפרויקטים נכשל"); return; } const remote = await ghGet("index.json"), rl = remote && Array.isArray(remote.list) ? remote.list : [], mine = new Map(IDX.list.map(x => [x.id, x]));
      const merged = rl.filter(x => !cloud.removed.has(x.id)).map(x => cloud.touched.has(x.id) && mine.has(x.id) ? mine.get(x.id) : x); for (const id of cloud.touched) if (!merged.some(x => x.id === id) && mine.has(id)) merged.push(mine.get(id)); IDX.list = merged; }
  }
}
function registerProject(name) {
  const id = "p" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); let nm = name || "פרויקט", k = 2; while (IDX.list.some(e => e.name === nm)) nm = (name || "פרויקט") + " " + (k++);
  if (!S.designer) S.designer = getMe();
  IDX.list.push({ id, name: nm, key: "p_" + id, gk: "g_" + id + "_", designer: S.designer || "" }); cloud.touched.add(id); IDX.cur = id; S.pid = id; S.name = nm; saveIndex();
}
function scheduleSave() {
  if (!GEO) return; dirty = true; clearTimeout(saveTimer);
  if (store.mode === "gh") { if (cloud.conflict) { setStatus("לא נשמר: בענן יש גרסה חדשה יותר"); return; } setStatus("שינויים שעוד לא נשמרו בענן"); saveTimer = setTimeout(doSave, Math.max(6000, cloud.lastSave + 20000 - Date.now())); return; }   // each cloud save is a commit, so they are spaced out
  if (store.ready && store.mode !== "none") setStatus("שומר…"); saveTimer = setTimeout(doSave, 1200);
}
async function doSave() {
  if (!store.ready || store.mode === "none" || !GEO) return; if (saving) { clearTimeout(saveTimer); saveTimer = setTimeout(doSave, 800); return; }
  const e = entryOf(S.pid); if (!e) return; saving = true; dirty = false;
  if (store.mode === "gh" && cloud.conflict) { saving = false; dirty = true; return; }
  S.savedBy = getMe() || ""; S.savedAt = Date.now();
  try { await putDoc(e.key, { v: 1, s: JSON.stringify(S) }, (S.savedBy || "שמירה") + ": " + (S.name || "פרויקט")); setStatus(store.mode === "gh" ? "נשמר בענן" : store.mode === "db" ? "נשמר" : "נשמר בדפדפן הזה"); }
  catch (err) { if (err && err.conflict) { cloud.conflict = true; dirty = true; saving = false; setStatus("לא נשמר: בענן יש גרסה חדשה יותר"); renderAll(); return; } dirty = true; setStatus(store.mode === "gh" ? "השמירה בענן נכשלה, אנסה שוב" : "השמירה נכשלה"); if (store.mode === "gh") { saving = false; clearTimeout(saveTimer); saveTimer = setTimeout(doSave, 15000); return; } }
  saving = false; if (dirty) scheduleSave();
}
async function flushSave() { clearTimeout(saveTimer); let n = 0; while (saving && n++ < 100) await new Promise(r => setTimeout(r, 60)); if (dirty) await doSave(); }
async function saveGeo() {
  S.geoChunks = 0; const e = entryOf(S.pid); if (!e || !store.ready || store.mode === "none") return;
  try { const s = JSON.stringify(packGeo(GEO)); const n = Math.ceil(s.length / 150000); if (n > 30) { setStatus("הקובץ גדול מדי לשמירה. בביקור הבא יהיה צריך לטעון אותו שוב."); return; }
    for (let i = 0; i < n; i++) { if (store.mode === "gh") setStatus("מעלה את התוכנית לענן, חלק " + (i + 1) + " מתוך " + n + "…"); await putDoc(e.gk + i, { s: s.slice(i * 150000, (i + 1) * 150000) }, "תוכנית: " + (S.name || "")); } S.geoChunks = n; } catch (err) { S.geoChunks = 0; if (store.mode === "gh") setStatus("העלאת התוכנית לענן נכשלה"); }
}
async function readProject(e) {
  const d0 = await getDoc(e.key); if (!d0 || d0.v !== 1 || !d0.s) throw new Error("empty"); const p = JSON.parse(d0.s); let geo = null;
  if (p.source === "sample") geo = unpackGeo(JSON.parse($("#sample").textContent));
  else if (p.geoChunks > 0) { let s = ""; for (let i = 0; i < p.geoChunks; i++) { const d = await getDoc(e.gk + i); if (!d) throw new Error("missing"); s += d.s; } geo = unpackGeo(JSON.parse(s)); }
  if (!geo) throw new Error("nogeo"); return { p, geo };
}
function applyProject(e, p, geo) {
  resetProject(); S = Object.assign(fresh(), p); S.set = Object.assign({}, DEF_SET, p.set || {}); if (!(p.set && p.set.v >= 2)) { if (S.set.target === 80) S.set.target = 90; S.set.v = 2; } if (!(p.set && p.set.v >= 4)) { S.set.transit = 15; S.set.v = 4; }   /* loops lie beside each other one spacing apart, starting from the Bypass */
  if (!(p.set && p.set.v >= 5)) { if (S.set.target === 90) S.set.target = 80; S.set.v = 5; }   /* the designer's loop target is 80 m: a project that still carries the earlier default of 90 moves to it */
  if (!p.stv) { S.step = ({ 5: 7, 6: 8, 7: 9, 8: 10, 9: 13 })[S.step] || S.step; } S.stv = 2; for (const f of S.floors) for (const r of f.rooms) if (typeof r.type === "number") r.type = OLD_TYPES[r.type] || "אחר";
  S.pid = e.id; S.name = e.name; if (S.designer && e.designer !== S.designer) e.designer = S.designer; IDX.cur = e.id; setGeo(geo); renderAll(); fitStep();
}
async function openProject(pid) {
  const e = entryOf(pid); if (!e || pid === S.pid) { renderAll(); return; } setStatus("טוען את הפרויקט…"); await flushSave();
  try { const r = await readProject(e); cloud.conflict = false; applyProject(e, r.p, r.geo); saveIndex(); setStatus(store.mode === "gh" ? "הפרויקט נטען מהענן" : store.mode === "db" ? "הפרויקט נטען" : "הפרויקט נטען מהדפדפן הזה"); }
  catch (err) { setStatus(""); renderAll(); flash("לא הצלחתי לפתוח את ״" + e.name + "״. ייתכן שקובץ התוכנית שלו לא נשמר."); }
}
async function deleteProject(pid) {
  const e = entryOf(pid); if (!e) return; const wasCur = S.pid === pid; if (wasCur) { clearTimeout(saveTimer); dirty = false; }
  let n = 0; try { const d0 = await getDoc(e.key); if (d0 && d0.s) n = JSON.parse(d0.s).geoChunks || 0; } catch (err) { }
  IDX.list = IDX.list.filter(q => q.id !== pid); cloud.removed.add(pid); cloud.touched.delete(pid); if (IDX.cur === pid) IDX.cur = null; await saveIndex(); delDoc(e.key); for (let i = 0; i < n; i++) delDoc(e.gk + i);
  if (wasCur) { resetProject(); setStatus(""); } renderAll();
}
async function startProject(name, source, fileName, geo) {
  await flushSave(); resetProject(); S.source = source; S.fileName = fileName; registerProject(name); setGeo(geo); S.step = 1;
  if (clusters.length === 1 && GEO.layers.some(l => S.roles[l] === "wall")) { S.floors.push({ id: uid(), name: FLOOR_NAMES[0], bbox: clusters[0], rooms: [], zones: [] }); S.cur = 0; applySuggestedUnit(); S.autoFloor = true; S.step = 3; }   // one plan in the file: nothing to choose
  renderAll(); fitStep(); setStatus("");
  if (source === "upload") await saveGeo(); scheduleSave();
}
/* ---------- shared storage: connect, refresh, upload ---------- */
async function connectCloud(repo, token) {
  cloud.repo = String(repo || "").trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/+$/, ""); cloud.token = String(token || "").trim(); cloud.sha = {};
  if (!/^[^\/\s]+\/[^\/\s]+$/.test(cloud.repo) || !cloud.token) throw new Error("ממלאים שם מאגר בצורה שם־משתמש/שם־מאגר, וקוד גישה.");
  let r; try { r = await fetch("https://api.github.com/repos/" + cloud.repo, { headers: ghHeaders(), cache: "no-store" }); } catch (e) { throw new Error("אין חיבור ל־GitHub. בדוק את החיבור לאינטרנט."); }
  if (r.status === 401) throw new Error("קוד הגישה שגוי, או שפג תוקפו."); if (r.status === 404 || r.status === 403) throw new Error("המאגר לא נמצא, או שלקוד הגישה אין הרשאה אליו."); if (!r.ok) throw new Error("GitHub החזיר שגיאה " + r.status + ".");
  const info = await r.json(); if (info.permissions && info.permissions.push === false) throw new Error("לקוד הגישה אין הרשאת כתיבה למאגר."); cloud.isPublic = info.private === false;
  await flushSave(); if (store.mode !== "gh") cloud.local = IDX.list.slice();
  store.mode = "gh"; cloud.on = true; cloud.conflict = false; cloud.touched.clear(); cloud.removed.clear(); try { localStorage.setItem("ufh_cloud", JSON.stringify({ repo: cloud.repo, token: cloud.token })); } catch (e) { }
  resetProject(); const ix = await ghGet("index.json"); IDX = { v: 1, cur: null, list: ix && Array.isArray(ix.list) ? ix.list : [] }; let cur = null; try { cur = localStorage.getItem("ufh_cur_gh") || null; } catch (e) { }
  setStatus("מחובר לענן"); renderAll(); if (cur && entryOf(cur)) await openProject(cur);
}
async function disconnectCloud() {
  await flushSave(); try { localStorage.removeItem("ufh_cloud"); } catch (e) { } cloud.on = false; cloud.token = ""; cloud.conflict = false; store.mode = "local"; resetProject(); IDX = { v: 1, cur: null, list: [] }; cloud.local = null;
  await restore(); setStatus("עובד מהמכשיר הזה בלבד"); renderAll();
}
async function refreshCloud(quiet) {
  if (store.mode !== "gh") return; cloud.lastCheck = Date.now();
  try { const ix = await ghGet("index.json"), rl = ix && Array.isArray(ix.list) ? ix.list : [], mine = new Map(IDX.list.map(x => [x.id, x]));
    const merged = rl.filter(x => !cloud.removed.has(x.id)).map(x => cloud.touched.has(x.id) && mine.has(x.id) ? mine.get(x.id) : x); for (const id of cloud.touched) if (!merged.some(x => x.id === id) && mine.has(id)) merged.push(mine.get(id)); IDX.list = merged;
    const e = entryOf(S.pid); if (e && GEO) { const path = keyPath(e.key), r = await gh("GET", path); if (r.ok) { const j = await r.json(); if (cloud.sha[path] && j.sha !== cloud.sha[path]) { if (dirty || saving) { cloud.conflict = true; setStatus("בענן יש גרסה חדשה יותר של הפרויקט"); } else { const pid = S.pid, st = S.step; S.pid = null; await openProject(pid); if (stepOk(st)) { S.step = st; } flash("הפרויקט עודכן ממכשיר אחר, ונטענה הגרסה החדשה."); } } } }
    renderAll(); if (!quiet) flash("רשימת הפרויקטים עודכנה מהענן."); } catch (err) { if (!quiet) flash("לא הצלחתי להתעדכן מהענן. בדוק את החיבור לאינטרנט."); }
}
async function resolveConflict(keepMine) {
  const e = entryOf(S.pid); if (!e) return;
  if (keepMine) { const path = keyPath(e.key), r = await gh("GET", path); if (r.ok) cloud.sha[path] = (await r.json()).sha; cloud.conflict = false; dirty = true; await doSave(); renderAll(); }
  else { const pid = S.pid; dirty = false; clearTimeout(saveTimer); cloud.conflict = false; S.pid = null; await openProject(pid); }
}
async function uploadLocal(le) {
  const d0 = lsGet(le.key); if (!d0 || !d0.s) { flash("הפרויקט לא נמצא במכשיר."); return; } const p = JSON.parse(d0.s), id = "p" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), ne = { id, name: le.name, key: "p_" + id, gk: "g_" + id + "_", designer: p.designer || le.designer || "" };
  setStatus("מעלה את ״" + le.name + "״ לענן…");
  try { for (let i = 0; i < (p.geoChunks || 0); i++) { const d = lsGet(le.gk + i); if (!d) throw new Error("missing"); await putDoc(ne.gk + i, d, "תוכנית: " + le.name); } p.pid = id;
    await putDoc(ne.key, { v: 1, s: JSON.stringify(p) }, (getMe() || "העלאה") + ": " + le.name); IDX.list.push(ne); cloud.touched.add(id); await saveIndex(); cloud.local = (cloud.local || []).filter(x => x.id !== le.id); setStatus("״" + le.name + "״ הועלה לענן"); renderAll(); }
  catch (err) { setStatus(""); flash("ההעלאה של ״" + le.name + "״ נכשלה."); }
}
function cloudPanel(p) {
  if (!WEB) return; put(p, el("h3", { text: "שמירה משותפת" }));
  if (store.mode !== "gh") {
    const cfg = cloudCfg() || {}, repo = el("input", { type: "text", value: cfg.repo || "moadi1987-eng/ufh-projects", "aria-label": "שם המאגר הפרטי", dir: "ltr", style: "flex:1" }), tok = el("input", { type: "password", value: "", placeholder: "github_pat_…", "aria-label": "קוד הגישה", dir: "ltr", autocomplete: "off", style: "flex:1" }), err = el("div", { class: "note warn", hidden: true });
    put(p, el("p", { text: "כרגע הפרויקטים נשמרים רק במכשיר הזה. חיבור למאגר פרטי ב־GitHub שומר אותם בענן, וכל מי שמחזיק בקוד הגישה רואה את אותה רשימת פרויקטים." }),
      el("label", { class: "dimf" }, el("span", { text: "מאגר", style: "min-width:5em" }), repo), el("label", { class: "dimf", style: "margin-top:8px" }, el("span", { text: "קוד גישה", style: "min-width:5em" }), tok), err,
      el("div", { class: "row" }, el("button", { class: "btn primary", onclick: async ev => { const b = ev.currentTarget; b.disabled = true; err.hidden = true; setStatus("מתחבר…"); try { await connectCloud(repo.value, tok.value); } catch (e2) { setStatus(""); err.textContent = e2.message || "החיבור נכשל."; err.hidden = false; b.disabled = false; } } }, "התחבר")),
      el("p", { class: "num", text: "קוד הגישה נשמר רק בדפדפן של המכשיר הזה, ונשלח רק ל־GitHub." }));
    return;
  }
  put(p, el("div", { class: "note" }, el("strong", { text: "מחובר למאגר " + cloud.repo }), el("br"), "כל שמירה נכנסת למאגר, עם שם השומר והשעה. " + (getMe() ? "השם שלך במכשיר הזה: " + getMe() + "." : "כדי שיירשם מי שמר, מלא את השדה ״מתכנן״ בפרויקט כלשהו.")),
    cloud.isPublic ? el("div", { class: "note warn", text: "שים לב: המאגר הזה פומבי, וכל אחד יכול לראות את התוכניות שבו. מומלץ להפוך אותו לפרטי בהגדרות המאגר ב־GitHub." }) : null,
    el("div", { class: "row" }, el("button", { class: "btn small", onclick: () => refreshCloud(false) }, "רענן מהענן"), GEO ? el("button", { class: "btn small", onclick: async () => { clearTimeout(saveTimer); cloud.lastSave = 0; dirty = true; await doSave(); renderAll(); } }, "שמור עכשיו") : null, sureBtn("התנתק", "להתנתק מהענן?", disconnectCloud)));
  if (cloud.local && cloud.local.length) put(p, el("p", { text: "פרויקטים שנשמרו רק במכשיר הזה. אפשר להעלות אותם לענן:" }), el("ul", { class: "list" }, cloud.local.map(le => el("li", null, el("span", { class: "name", text: le.name, title: le.name }), el("button", { class: "btn small", onclick: () => uploadLocal(le) }, "העלה לענן")))));
}
async function restore() {
  try {
    const pending = IDX.list, di = await getDoc("index");
    if (di && di.v === 1 && di.s) { const ix = JSON.parse(di.s); if (ix && Array.isArray(ix.list)) IDX = { v: 1, cur: ix.cur || null, list: ix.list }; }
    else { const d0 = await getDoc("project"); if (d0 && d0.v === 1 && d0.s) { const p = JSON.parse(d0.s); IDX = { v: 1, cur: "legacy", list: [{ id: "legacy", name: p.name || (p.source === "sample" ? "תוכנית דוגמה" : (p.fileName || "הפרויקט שלי").replace(/\.[^.]+$/, "")), key: "project", gk: "geo" }] }; } }
    for (const e of pending) if (!entryOf(e.id)) IDX.list.push(e);
    if (GEO) { if (S.pid) IDX.cur = S.pid; return; }
    const e = IDX.cur && entryOf(IDX.cur); if (!e) return;
    const r = await readProject(e); if (GEO) return; applyProject(e, r.p, r.geo); setStatus(store.mode === "db" ? "הפרויקט נטען" : "הפרויקט נטען מהדפדפן הזה");
  } catch (err) { /* start with no open project */ }
}
async function initStore() {
  try { if (window.claude && window.claude.use) { const r = await Promise.all([window.claude.use("db"), window.claude.use("user")]); if (r[0] && r[1]) { const id = await r[1].id(); if (id) { store.db = r[0]; store.uid = id; store.mode = "db"; } } } } catch (e) { }
  if (store.mode === "none") { try { localStorage.setItem("ufh_t", "1"); localStorage.removeItem("ufh_t"); store.mode = "local"; } catch (e) { } }
  await restore(); store.ready = true; renderAll();
  if (store.mode === "none") setStatus("השינויים לא נשמרים בתצוגה הזו"); else { if (IDX.list.length) saveIndex(); if (GEO && S.pid && S.source === "upload" && !S.geoChunks) saveGeo().then(scheduleSave); else if (dirty) scheduleSave(); }
  if (WEB && store.mode === "local") { const cfg = cloudCfg(); if (cfg && cfg.repo && cfg.token) { setStatus("מתחבר לענן…"); try { await connectCloud(cfg.repo, cfg.token); } catch (e) { setStatus(""); flash("החיבור לענן נכשל: " + (e.message || "") + " עובדים בינתיים מהמכשיר."); renderAll(); } } }
  window.addEventListener("beforeunload", ev => { if (store.mode === "gh" && (dirty || saving) && !cloud.conflict) { ev.preventDefault(); ev.returnValue = ""; } });
  window.addEventListener("focus", () => { if (store.mode === "gh" && Date.now() - cloud.lastCheck > 30000) refreshCloud(true); });
}
function renderProj() {
  const ps = $("#projSel"); if (!ps) return; ps.hidden = !IDX.list.length; document.body.classList.toggle("hasproj", IDX.list.length > 0);
  ps.replaceChildren(...(S.pid ? [] : [el("option", { value: "", text: "בחר פרויקט" })]), ...IDX.list.map(e => el("option", { value: e.id, text: e.name })), el("option", { value: "__new", text: "＋ פרויקט חדש" })); ps.value = S.pid || "";
}
function sureBtn(label, sure, fn, cls) { return el("button", { class: cls || "btn small", onclick: e => { const b = e.currentTarget; if (b.dataset.sure) fn(); else { b.dataset.sure = "1"; b.textContent = sure; b.classList.add("on"); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = label; b.classList.remove("on"); } }, 4000); } } }, label); }

/* ---------- boot ---------- */
function boot() {
  cv = $("#cv"); ctx = cv.getContext("2d"); readColors();
  cv.addEventListener("pointerdown", onDown); cv.addEventListener("pointermove", onMove); cv.addEventListener("pointerup", onUp); cv.addEventListener("pointercancel", onUp); cv.addEventListener("wheel", onWheel, { passive: false });
  new ResizeObserver(resize).observe(cv.parentElement);
  const mq = window.matchMedia("(prefers-color-scheme: dark)"); const th = () => { readColors(); redraw(); }; if (mq.addEventListener) mq.addEventListener("change", th);
  new MutationObserver(th).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  $("#file").addEventListener("change", e => { loadFile(e.target.files[0]); e.target.value = ""; });
  $("#projSel").addEventListener("change", e => { const v = e.target.value; if (v === "__new") flushSave().then(() => { resetProject(); IDX.cur = null; saveIndex(); setStatus(""); renderAll(); }); else if (v) openProject(v); });
  $("#undo").addEventListener("click", doUndo); $("#redo").addEventListener("click", doRedo);
  $("#floorSel").addEventListener("change", e => { S.cur = +e.target.value; cancelTool(); sel = null; snapPts = null; renderAll(); fitStep(); scheduleSave(); });
  $("#zin").addEventListener("click", () => zoomAt(cw / 2, ch / 2, 1.4)); $("#zout").addEventListener("click", () => zoomAt(cw / 2, ch / 2, 1 / 1.4)); $("#zfit").addEventListener("click", fitStep);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && tool) { cancelTool(); renderAll(); } else if ((e.ctrlKey || e.metaKey) && !/^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || "")) { const k = e.key.toLowerCase(); if (k === "z") { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); } else if (k === "y") { e.preventDefault(); doRedo(); } } });
  renderAll(); initStore();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
