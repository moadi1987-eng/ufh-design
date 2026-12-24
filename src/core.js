/* ===== core logic (no DOM) ===== */
const KB = {};
"qwertyuiopasdfghjkl;zxcvbnm,.".split("").forEach((c, i) => { KB[c] = "/'קראטוןםפשדגכעיחלךףזסבהנמצתץ"[i]; });
function kbDecode(s) { let o = ""; for (const ch of s) o += KB[ch] || ch; return o; }
function looksKb(s) { return /^[a-z,.;'" \/\-0-9]+$/.test(s) && /[a-z]{2}/.test(s); }

function parseDXF(text) {
  const lines = text.split(/\r?\n/);
  const n = lines.length - 1;
  let i = 0;
  const codeAt = k => parseInt(lines[k], 10);
  let insunits = 0;
  const blocks = {};
  const ents = [];
  let section = null, curBlock = null, cur = null, inPoly = null;
  const finish = () => {
    if (!cur) return;
    if (cur.type === "VERTEX" && inPoly) { inPoly.xs.push(cur.x || 0); inPoly.ys.push(cur.y || 0); cur = null; return; }
    if (cur.type === "SEQEND") { if (inPoly) { (curBlock ? curBlock.ents : ents).push(inPoly); inPoly = null; } cur = null; return; }
    if (cur.type === "POLYLINE") { inPoly = cur; inPoly.xs = []; inPoly.ys = []; cur = null; return; }
    if (section === "BLOCKS") {
      if (cur.type === "BLOCK") { curBlock = { name: cur.name, bx: cur.x || 0, by: cur.y || 0, ents: [] }; }
      else if (cur.type === "ENDBLK") { if (curBlock) blocks[curBlock.name] = curBlock; curBlock = null; }
      else if (curBlock) curBlock.ents.push(cur);
    } else if (section === "ENTITIES") ents.push(cur);
    cur = null;
  };
  let hdrVar = null;
  for (; i < n; i += 2) {
    const code = codeAt(i); const val = lines[i + 1];
    if (isNaN(code)) continue;
    if (code === 0) {
      finish();
      const v = val.trim();
      if (v === "SECTION") { section = "?"; continue; }
      if (v === "ENDSEC") { section = null; continue; }
      if (section === "BLOCKS" || section === "ENTITIES") cur = { type: v, xs: [], ys: [] };
      continue;
    }
    if (section === "?" && code === 2) { section = val.trim(); continue; }
    if (section === "HEADER") {
      if (code === 9) hdrVar = val.trim();
      else if (hdrVar === "$INSUNITS" && code === 70) insunits = parseInt(val, 10) || 0;
      continue;
    }
    if (!cur) continue;
    const t = cur.type;
    switch (code) {
      case 8: cur.layer = val.trim(); break;
      case 2: cur.name = val.trim(); break;
      case 1: cur.text = (cur.text || "") + val; break;
      case 3: if (t === "MTEXT") cur.text = (cur.text || "") + val; break;
      case 10: if (t === "LWPOLYLINE" || t === "SPLINE") cur.xs.push(parseFloat(val)); else cur.x = parseFloat(val); break;
      case 20: if (t === "LWPOLYLINE" || t === "SPLINE") cur.ys.push(parseFloat(val)); else cur.y = parseFloat(val); break;
      case 11: if (t === "MLINE") cur.xs.push(parseFloat(val)); else cur.x2 = parseFloat(val); break;
      case 21: if (t === "MLINE") cur.ys.push(parseFloat(val)); else cur.y2 = parseFloat(val); break;
      case 40: cur.r = parseFloat(val); break;
      case 41: cur.sx = parseFloat(val); break;
      case 42: cur.sy = parseFloat(val); break;
      case 50: cur.a0 = parseFloat(val); break;
      case 51: cur.a1 = parseFloat(val); break;
      case 70: cur.flag = parseInt(val, 10); break;
    }
  }
  finish();
  // flatten
  const layerIdx = new Map(), layers = [];
  const L = name => { name = name || "0"; if (!layerIdx.has(name)) { layerIdx.set(name, layers.length); layers.push(name); } return layerIdx.get(name); };
  const prims = [], texts = [];
  const arcPts = (cx, cy, r, a0, a1) => {
    if (a1 <= a0) a1 += 360; const steps = Math.max(6, Math.ceil((a1 - a0) / 12)); const p = [];
    for (let k = 0; k <= steps; k++) { const a = (a0 + (a1 - a0) * k / steps) * Math.PI / 180; p.push(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
    return p;
  };
  function emit(e, tf, layerOverride, blockName, depth) {
    const t = e.type; let lay = e.layer || "0"; if (lay === "0" && layerOverride) lay = layerOverride;
    let p = null;
    if (t === "LINE") p = [e.x, e.y, e.x2, e.y2];
    else if (t === "LWPOLYLINE" || t === "POLYLINE" || t === "SPLINE" || t === "MLINE") {
      p = []; for (let k = 0; k < e.xs.length && k < e.ys.length; k++) p.push(e.xs[k], e.ys[k]);
      if (t !== "SPLINE" && t !== "MLINE" && (e.flag & 1) && p.length >= 4) p.push(p[0], p[1]);
    } else if (t === "ARC") p = arcPts(e.x, e.y, e.r, e.a0 || 0, e.a1 || 0);
    else if (t === "CIRCLE") p = arcPts(e.x, e.y, e.r, 0, 360);
    else if (t === "TEXT" || t === "MTEXT") {
      if (!e.text || e.x == null) return;
      let s = e.text.replace(/\\[A-Za-z][^;]*;/g, "").replace(/[{}]/g, "").replace(/\\P/g, " ").trim();
      if (!s) return; const q = tf ? tf(e.x, e.y) : [e.x, e.y];
      texts.push({ l: L(lay), x: q[0], y: q[1], t: s }); return;
    } else if (t === "INSERT") {
      const b = blocks[e.name]; if (!b || depth > 8) return;
      const ix = e.x || 0, iy = e.y || 0, sx = e.sx == null ? 1 : e.sx, sy = e.sy == null ? 1 : e.sy;
      const rot = (e.a0 || 0) * Math.PI / 180, c = Math.cos(rot), s = Math.sin(rot);
      const tf2 = (x, y) => { x = (x - b.bx) * sx; y = (y - b.by) * sy; let X = ix + x * c - y * s, Y = iy + x * s + y * c; return tf ? tf(X, Y) : [X, Y]; };
      for (const be of b.ents) emit(be, tf2, lay, blockName || e.name, depth + 1);
      return;
    }
    if (!p || p.length < 4 || p.some(v => !isFinite(v))) return;
    if (tf) { const q = []; for (let k = 0; k < p.length; k += 2) { const r = tf(p[k], p[k + 1]); q.push(r[0], r[1]); } p = q; }
    const o = { l: L(lay), p }; if (blockName) o.b = blockName; prims.push(o);
  }
  for (const e of ents) emit(e, null, null, null, 0);
  // keyboard-encoded Hebrew?
  const heb = texts.filter(t => /[\u0590-\u05FF]/.test(t.t)).length;
  const kb = texts.filter(t => looksKb(t.t)).length;
  const kbMode = heb === 0 && kb >= 3;
  if (kbMode) for (const t of texts) if (looksKb(t.t)) t.t = kbDecode(t.t);
  return { layers, prims, texts, insunits, kbMode };
}

/* ---- geometry helpers ---- */
function bboxOf(p) { let x0 = 1e30, y0 = 1e30, x1 = -1e30, y1 = -1e30; for (let k = 0; k < p.length; k += 2) { if (p[k] < x0) x0 = p[k]; if (p[k] > x1) x1 = p[k]; if (p[k + 1] < y0) y0 = p[k + 1]; if (p[k + 1] > y1) y1 = p[k + 1]; } return [x0, y0, x1, y1]; }
function polyArea(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; }
function pointInPoly(x, y, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function centroid(pts) { let x = 0, y = 0; for (const p of pts) { x += p[0]; y += p[1]; } return [x / pts.length, y / pts.length]; }

const ROLE_GUESS = [
  [/tag|תגית|text|כיתוב|כיחוב|dim|מידו|hatch/i, "ignore"],
  [/wall|קיר|kir|wand|mur|בלוק|בטון|עמוד|column|struct|קונסטרוק|שלד|בניה|בנייה/i, "wall"],
  [/glaz|window|door|דלת|חלון|דלח|חלונ|אלומיניום/i, "opening"],
  [/stair|מדרג|binyan/i, "stairs"],
  [/furn|ריהוט|רהיט|סניט|sanit|ifcflow|ifcbuildingelementproxy|fixt|עיצוב|bloks/i, "fixture"],
];
function guessRole(name) { for (const [re, r] of ROLE_GUESS) if (re.test(name)) return r; return "ignore"; }

/* separate plans in one file: wall lines are drawn on a coarse grid, and lines that sit close together form one plan.
   A sheet frame (a thin ring around everything, with its title block) is recognised and left out. */
function clusterPlans(geo, roles) {
  const segs = []; let X0 = 1e30, Y0 = 1e30, X1 = -1e30, Y1 = -1e30;
  for (const pr of geo.prims) { if (roles[geo.layers[pr.l]] !== "wall") continue; const p = pr.p; for (let k = 0; k + 3 < p.length; k += 2) { segs.push(p[k], p[k + 1], p[k + 2], p[k + 3]); X0 = Math.min(X0, p[k], p[k + 2]); X1 = Math.max(X1, p[k], p[k + 2]); Y0 = Math.min(Y0, p[k + 1], p[k + 3]); Y1 = Math.max(Y1, p[k + 1], p[k + 3]); } }
  if (!segs.length) return []; const ext = Math.max(X1 - X0, Y1 - Y0) || 1, cell = ext / 180, W = Math.ceil((X1 - X0) / cell) + 7, H = Math.ceil((Y1 - Y0) / cell) + 7, ox = X0 - 3 * cell, oy = Y0 - 3 * cell;
  const raw = new Uint8Array(W * H), cnt = new Int32Array(W * H), thick = new Uint8Array(W * H);
  for (let i = 0; i < segs.length; i += 4) { const gx0 = (segs[i] - ox) / cell, gy0 = (segs[i + 1] - oy) / cell, gx1 = (segs[i + 2] - ox) / cell, gy1 = (segs[i + 3] - oy) / cell, steps = Math.max(1, Math.ceil(Math.max(Math.abs(gx1 - gx0), Math.abs(gy1 - gy0)) * 2));
    for (let s = 0; s <= steps; s++) { const k = Math.floor(gy0 + (gy1 - gy0) * s / steps) * W + Math.floor(gx0 + (gx1 - gx0) * s / steps); raw[k] = 1; } cnt[Math.floor((gy0 + gy1) / 2) * W + Math.floor((gx0 + gx1) / 2)]++; }
  const R = 2; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (raw[y * W + x]) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) thick[yy * W + xx] = 1; }
  const comp = components(W, H, c => thick[c] === 1), n = comp.comps.length, st = []; for (let i = 0; i <= n; i++) st.push({ x0: W, y0: H, x1: -1, y1: -1, cells: 0, segs: 0 });
  for (let c = 0; c < W * H; c++) { const id = comp.lab[c]; if (!id) continue; const s = st[id]; if (raw[c]) { const x = c % W, y = (c / W) | 0; s.cells++; if (x < s.x0) s.x0 = x; if (x > s.x1) s.x1 = x; if (y < s.y0) s.y0 = y; if (y > s.y1) s.y1 = y; } s.segs += cnt[c]; }
  let list = st.filter(s => s.cells > 0).map(s => ({ s, w: s.x1 - s.x0 + 1, h: s.y1 - s.y0 + 1 }));
  // a frame: few lines for its size, and it wraps around at least one other group
  const inside = (a, b) => a !== b && b.s.x0 >= a.s.x0 && b.s.x1 <= a.s.x1 && b.s.y0 >= a.s.y0 && b.s.y1 <= a.s.y1;
  list = list.filter(a => { if (a.w * a.h <= 0.3 * W * H) return true; const fillRatio = a.s.cells / (a.w * a.h); let inner = 0; for (const b of list) if (inside(a, b) && b.s.segs >= 6) inner += b.s.segs; return !(inner > 0 && (fillRatio < 0.045 || (fillRatio < 0.12 && inner >= 1.2 * a.s.segs))); });
  let out = list.filter(a => (a.s.segs >= 8 && a.w > 0.03 * 180) || (a.w > 0.15 * 180 * (X1 - X0) / ext && a.h > 0.15 * 180 * (Y1 - Y0) / ext)).map(a => [ox + a.s.x0 * cell, oy + a.s.y0 * cell, ox + (a.s.x1 + 1) * cell, oy + (a.s.y1 + 1) * cell]);
  // tighten each box to the wall lines that lie in it
  out = out.map(b => { let x0 = 1e30, y0 = 1e30, x1 = -1e30, y1 = -1e30; for (let i = 0; i < segs.length; i += 4) { const mx = (segs[i] + segs[i + 2]) / 2, my = (segs[i + 1] + segs[i + 3]) / 2; if (mx < b[0] || mx > b[2] || my < b[1] || my > b[3]) continue; x0 = Math.min(x0, segs[i], segs[i + 2]); x1 = Math.max(x1, segs[i], segs[i + 2]); y0 = Math.min(y0, segs[i + 1], segs[i + 3]); y1 = Math.max(y1, segs[i + 1], segs[i + 3]); } return x1 > x0 ? [Math.max(x0, b[0] - cell), Math.max(y0, b[1] - cell), Math.min(x1, b[2] + cell), Math.min(y1, b[3] + cell)] : b; });
  if (!out.length) out = [[X0, Y0, X1, Y1]];   // a simple drawing made of a few lines is still one plan
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return out;
}

const UNITS = [["מ\"מ", 0.1], ["ס\"מ", 1], ["מ'", 100], ["אינץ'", 2.54]];
function insunitsToCm(u) { return { 1: 2.54, 2: 30.48, 4: 0.1, 5: 1, 6: 100 }[u] || null; }
function suggestUnit(bbox, insunits) {
  const d = Math.max(bbox[2] - bbox[0], bbox[3] - bbox[1]);
  const ok = s => { const m = d * s / 100; return m >= 4 && m <= 60; };
  const dec = insunitsToCm(insunits);
  if (dec && ok(dec)) return { cm: dec, declared: dec, mismatch: false };
  for (const s of [1, 0.1, 100, 2.54]) if (ok(s)) return { cm: s, declared: dec, mismatch: !!dec };
  return { cm: dec || 1, declared: dec, mismatch: false };
}

/* ---- room detection on a raster ---- */
function detectRooms(geo, roles, bbox, cmPerUnit, opt) {
  opt = Object.assign({ res: 5, maxGap: 260, wallT: 45, minArea: 1.2, minHalf: 40 }, opt || {});
  const res = opt.res / cmPerUnit;              // cell size in drawing units
  const pad = 100 / cmPerUnit;
  const ox = bbox[0] - pad, oy = bbox[1] - pad;
  const W = Math.ceil((bbox[2] - bbox[0] + 2 * pad) / res), H = Math.ceil((bbox[3] - bbox[1] + 2 * pad) / res);
  if (W * H > 4e6) return { rooms: [], error: "השטח גדול מדי לזיהוי אוטומטי" };
  const B = new Uint8Array(W * H);
  const xsSet = new Set(), ysSet = new Set();
  const plot = (x0, y0, x1, y1) => {
    let gx0 = (x0 - ox) / res, gy0 = (y0 - oy) / res, gx1 = (x1 - ox) / res, gy1 = (y1 - oy) / res;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(gx1 - gx0), Math.abs(gy1 - gy0)) * 2));
    for (let s = 0; s <= steps; s++) { const cx = Math.floor(gx0 + (gx1 - gx0) * s / steps), cy = Math.floor(gy0 + (gy1 - gy0) * s / steps); if (cx >= 0 && cy >= 0 && cx < W && cy < H) B[cy * W + cx] = 1; }
  };
  for (const pr of geo.prims) {
    if (roles[geo.layers[pr.l]] !== "wall") continue;
    const p = pr.p; const bb = bboxOf(p);
    if (bb[2] < bbox[0] - pad || bb[0] > bbox[2] + pad || bb[3] < bbox[1] - pad || bb[1] > bbox[3] + pad) continue;
    for (let k = 0; k + 3 < p.length; k += 2) {
      plot(p[k], p[k + 1], p[k + 2], p[k + 3]);
      if (Math.abs(p[k] - p[k + 2]) < res * 0.2) xsSet.add(p[k]);
      if (Math.abs(p[k + 1] - p[k + 3]) < res * 0.2) ysSet.add(p[k + 1]);
    }
  }
  // gap closing
  const maxG = Math.round(opt.maxGap / opt.res), T = Math.round(opt.wallT / opt.res);
  const vext = (x, y) => { let c = 1; for (let k = y - 1; k >= 0 && B[k * W + x] && c <= T + 1; k--) c++; for (let k = y + 1; k < H && B[k * W + x] && c <= T + 1; k++) c++; return c; };
  const hext = (x, y) => { let c = 1; for (let k = x - 1; k >= 0 && B[y * W + k] && c <= T + 1; k--) c++; for (let k = x + 1; k < W && B[y * W + k] && c <= T + 1; k++) c++; return c; };
  const fill = [];
  for (let y = 0; y < H; y++) { let last = -1; for (let x = 0; x < W; x++) if (B[y * W + x]) { if (last >= 0 && x - last > 1 && x - last - 1 <= maxG && vext(last, y) <= T && vext(x, y) <= T) for (let k = last + 1; k < x; k++) fill.push(y * W + k); last = x; } }
  for (let x = 0; x < W; x++) { let last = -1; for (let y = 0; y < H; y++) if (B[y * W + x]) { if (last >= 0 && y - last > 1 && y - last - 1 <= maxG && hext(x, last) <= T && hext(x, y) <= T) for (let k = last + 1; k < y; k++) fill.push(k * W + x); last = y; } }
  for (const k of fill) B[k] = 2;
  // components of free cells
  const lab = new Int32Array(W * H); let nlab = 0; const comps = [];
  const stack = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (B[s] || lab[s]) continue; nlab++; let sp = 0; stack[sp++] = s; lab[s] = nlab; let cnt = 0, border = false, mx0 = W, my0 = H, mx1 = 0, my1 = 0;
    while (sp) { const c = stack[--sp]; cnt++; const x = c % W, y = (c / W) | 0; if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true; if (x < mx0) mx0 = x; if (x > mx1) mx1 = x; if (y < my0) my0 = y; if (y > my1) my1 = y;
      if (x > 0 && !B[c - 1] && !lab[c - 1]) { lab[c - 1] = nlab; stack[sp++] = c - 1; } if (x < W - 1 && !B[c + 1] && !lab[c + 1]) { lab[c + 1] = nlab; stack[sp++] = c + 1; }
      if (y > 0 && !B[c - W] && !lab[c - W]) { lab[c - W] = nlab; stack[sp++] = c - W; } if (y < H - 1 && !B[c + W] && !lab[c + W]) { lab[c + W] = nlab; stack[sp++] = c + W; } }
    comps.push({ id: nlab, cnt, border, mx0, my0, mx1, my1 });
  }
  // distance transform (chessboard) to drop slivers
  const D = new Uint16Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = y * W + x; if (B[c]) D[c] = 0; else { let d = 9999; if (x > 0) d = Math.min(d, D[c - 1] + 1); if (y > 0) d = Math.min(d, D[c - W] + 1); D[c] = d; } }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const c = y * W + x; if (!B[c]) { let d = D[c]; if (x < W - 1) d = Math.min(d, D[c + 1] + 1); if (y < H - 1) d = Math.min(d, D[c + W] + 1); D[c] = d; } }
  const maxD = new Uint16Array(nlab + 1); for (let c = 0; c < W * H; c++) if (lab[c] && D[c] > maxD[lab[c]]) maxD[lab[c]] = D[c];
  const cellA = (opt.res / 100) * (opt.res / 100);
  const XS = [...xsSet].sort((a, b) => a - b), YS = [...ysSet].sort((a, b) => a - b);
  const snapTo = (v, arr) => { let lo = 0, hi = arr.length - 1; if (hi < 0) return v; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m; else hi = m; } const c = Math.abs(arr[lo] - v) < Math.abs(arr[hi] - v) ? arr[lo] : arr[hi]; return Math.abs(c - v) <= res * 1.6 ? c : v; };
  const rooms = [];
  for (const cp of comps) {
    if (cp.border || cp.cnt * cellA < opt.minArea || maxD[cp.id] < opt.minHalf / opt.res) continue;
    const poly = traceOutline(lab, W, H, cp);
    if (!poly || poly.length < 4) continue;
    let pts = poly.map(([gx, gy]) => [snapTo(ox + gx * res, XS), snapTo(oy + gy * res, YS)]);
    pts = simplify(pts, res * 0.6);
    if (pts.length >= 3) rooms.push({ pts, area: polyArea(pts) * cmPerUnit * cmPerUnit / 1e4 });
  }
  return { rooms, W, H };
}
/* trace outer boundary of a labelled component along cell edges (grid-corner coords) */
function traceOutline(lab, W, H, cp) {
  const id = cp.id; const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === id;
  // start: topmost-leftmost cell (min y, then min x)
  let sx = -1, sy = -1;
  outer: for (let y = cp.my0; y <= cp.my1; y++) for (let x = cp.mx0; x <= cp.mx1; x++) if (inside(x, y)) { sx = x; sy = y; break outer; }
  if (sx < 0) return null;
  // walk corners; region kept on the left-hand side while moving. start at corner (sx,sy) heading +x (inside is below in grid coords → use consistent rule)
  let x = sx, y = sy, dx = 1, dy = 0; const pts = [[x, y]]; let guard = 0;
  do {
    // cells around corner (x,y): a=(x-1,y-1) b=(x,y-1) c=(x-1,y) d=(x,y)
    // moving direction (dx,dy); try turn right-hand... use standard square tracing on corners
    let moved = false;
    for (const [ndx, ndy] of [[dy, -dx], [dx, dy], [-dy, dx], [-dx, -dy]]) { // order: turn left (in grid), straight, right, back
      // edge from (x,y) to (x+ndx,y+ndy): boundary edge if exactly one of its two adjacent cells is inside, with inside on a fixed side
      let c1, c2;
      if (ndx === 1) { c1 = inside(x, y - 1); c2 = inside(x, y); }         // moving +x: above=(x,y-1), below=(x,y)
      else if (ndx === -1) { c1 = inside(x - 1, y); c2 = inside(x - 1, y - 1); } // moving -x: below=(x-1,y), above=(x-1,y-1)
      else if (ndy === 1) { c1 = inside(x, y); c2 = inside(x - 1, y); }    // moving +y: right=(x,y), left=(x-1,y)
      else { c1 = inside(x - 1, y - 1); c2 = inside(x, y - 1); }           // moving -y: left=(x-1,y-1), right=(x,y-1)
      if (!c1 && c2) { if (ndx !== dx || ndy !== dy) pts.push([x, y]); x += ndx; y += ndy; dx = ndx; dy = ndy; moved = true; break; }
    }
    if (!moved) return null;
    if (++guard > 4 * W * H) return null;
  } while (x !== sx || y !== sy);
  // remove duplicate first
  if (pts.length > 1 && pts[0][0] === pts[1][0] && pts[0][1] === pts[1][1]) pts.shift();
  return pts;
}
function simplify(pts, tol) {
  // remove near-duplicate & collinear points (closed polygon), then merge tiny jogs
  let out = [];
  for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push(p); }
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], b = out[i], c = out[(i + 1) % out.length];
      const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])); const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      if (cross / len < tol * 0.5) { out.splice(i, 1); changed = true; break; }
    }
  }
  return out;
}

/* ---- blocked-zone suggestions from fixtures & stairs ---- */
function suggestZones(geo, roles, bbox, cmPerUnit) {
  const items = [];
  for (const pr of geo.prims) { const r = roles[geo.layers[pr.l]]; if (r !== "fixture" && r !== "stairs") continue; const b = bboxOf(pr.p); if (b[2] < bbox[0] || b[0] > bbox[2] || b[3] < bbox[1] || b[1] > bbox[3]) continue; items.push({ b, r, name: pr.b || "" }); }
  const thr = 12 / cmPerUnit; const par = items.map((_, i) => i);
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const cell = 60 / cmPerUnit, grid = new Map();
  items.forEach((it, i) => { const b = it.b; for (let gx = Math.floor((b[0] - thr) / cell); gx <= Math.floor((b[2] + thr) / cell); gx++) for (let gy = Math.floor((b[1] - thr) / cell); gy <= Math.floor((b[3] + thr) / cell); gy++) { const k = gx + "," + gy; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); } });
  const near = (a, b) => a[0] <= b[2] + thr && b[0] <= a[2] + thr && a[1] <= b[3] + thr && b[1] <= a[3] + thr;
  for (const arr of grid.values()) for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) { const a = arr[i], b = arr[j]; if (items[a].r === items[b].r && near(items[a].b, items[b].b)) { const ra = find(a), rb = find(b); if (ra !== rb) par[ra] = rb; } }
  const m = new Map();
  items.forEach((it, i) => { const r = find(i); const c = m.get(r) || { b: [1e30, 1e30, -1e30, -1e30], r: it.r, names: new Set(), n: 0 }; c.b[0] = Math.min(c.b[0], it.b[0]); c.b[1] = Math.min(c.b[1], it.b[1]); c.b[2] = Math.max(c.b[2], it.b[2]); c.b[3] = Math.max(c.b[3], it.b[3]); if (it.name) c.names.add(it.name); c.n++; m.set(r, c); });
  const out = [];
  for (const c of m.values()) {
    const w = (c.b[2] - c.b[0]) * cmPerUnit, h = (c.b[3] - c.b[1]) * cmPerUnit; const a = w * h / 1e4;
    if (a < 0.12 || Math.min(w, h) < 25) continue;
    const nm = [...c.names].join(" ").toLowerCase();
    let kind = "ריהוט", blocked = false;
    const cx = (c.b[0] + c.b[2]) / 2, cy = (c.b[1] + c.b[3]) / 2;
    const tnear = geo.texts.filter(t => t.x >= c.b[0] - 20 / cmPerUnit && t.x <= c.b[2] + 20 / cmPerUnit && t.y >= c.b[1] - 20 / cmPerUnit && t.y <= c.b[3] + 20 / cmPerUnit).map(t => t.t).join(" ");
    if (c.r === "stairs") { kind = "מדרגות"; blocked = true; }
    else if (/sink|כיור/.test(nm)) { kind = "כיור"; blocked = true; }
    else if (/hob|cook|כיריים/.test(nm)) { kind = "כיריים"; blocked = true; }
    else if (/toilet|wc|אסלה/.test(nm + tnear)) { kind = "אסלה"; blocked = true; }
    else if (/bath|אמבט/.test(nm + tnear)) { kind = "אמבטיה"; blocked = true; }
    else if (/shower|מקלח/.test(nm + tnear)) { kind = "מקלחון"; blocked = true; }
    if (blocked && c.r !== "stairs") { if (Math.min(w, h) <= 80 && Math.max(w, h) >= 150 && /כיור|כיריים/.test(kind)) kind = "מטבח"; else if (a > 2.2) blocked = false; }
    out.push({ kind, blocked, pts: [[c.b[0], c.b[1]], [c.b[2], c.b[1]], [c.b[2], c.b[3]], [c.b[0], c.b[3]]], area: a });
  }
  out.sort((a, b) => (b.blocked - a.blocked) || (b.area - a.area));
  return out;
}


/* ---- compact storage form ---- */
function packGeo(geo) {
  let x0 = 1e30, x1 = -1e30; for (const pr of geo.prims) for (let k = 0; k < pr.p.length; k += 2) { if (pr.p[k] < x0) x0 = pr.p[k]; if (pr.p[k] > x1) x1 = pr.p[k]; }
  const dec = Math.max(0, Math.min(6, Math.ceil(5 - Math.log10(Math.max(1e-9, x1 - x0))))), f = Math.pow(10, dec), r = v => Math.round(v * f) / f;
  const B = {}; const P = geo.prims.map((pr, i) => { if (pr.b) B[i] = pr.b; return [pr.l].concat(pr.p.map(r)); });
  return { L: geo.layers, u: geo.insunits, k: geo.kbMode, T: geo.texts.map(t => [t.l, r(t.x), r(t.y), t.t]), P, B };
}
function unpackGeo(o) {
  return { layers: o.L, insunits: o.u, kbMode: o.k, texts: o.T.map(t => ({ l: t[0], x: t[1], y: t[2], t: t[3] })), prims: o.P.map((a, i) => { const pr = { l: a[0], p: a.slice(1) }; if (o.B && o.B[i]) pr.b = o.B[i]; return pr; }) };
}
/* split polygon by a chord between two boundary points a,b = {i: edge index, p:[x,y]} */
function nearestEdge(pts, x, y) {
  let best = null;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; const dx = b[0] - a[0], dy = b[1] - a[1]; const L2 = dx * dx + dy * dy || 1; let t = ((x - a[0]) * dx + (y - a[1]) * dy) / L2; t = Math.max(0, Math.min(1, t)); const px = a[0] + t * dx, py = a[1] + t * dy; const d = Math.hypot(px - x, py - y); if (!best || d < best.d) best = { i, p: [px, py], d }; }
  return best;
}
function splitPoly(pts, a, b) {
  if (a.i > b.i) { const t = a; a = b; b = t; }
  if (a.i === b.i) return null;
  const n = pts.length, A = [a.p], Bq = [b.p];
  for (let k = a.i + 1; k <= b.i; k++) A.push(pts[k]); A.push(b.p);
  for (let k = b.i + 1; k <= n + a.i; k++) Bq.push(pts[k % n]); Bq.push(a.p);
  const clean = q => simplify(q, 1e-9);
  const r1 = clean(A), r2 = clean(Bq);
  if (r1.length < 3 || r2.length < 3 || polyArea(r1) < 1e-9 || polyArea(r2) < 1e-9) return null;
  return [r1, r2];
}
/* area of room covered by blocked zones (m2), sampled on a grid of res cm */
function blockedArea(room, zones, cmPerUnit, resCm) {
  const res = (resCm || 5) / cmPerUnit; const bb = bboxOf(room.pts.flat()); let n = 0;
  const zs = zones.filter(z => z.blocked).map(z => ({ pts: z.pts, bb: bboxOf(z.pts.flat()) })).filter(z => z.bb[0] < bb[2] && z.bb[2] > bb[0] && z.bb[1] < bb[3] && z.bb[3] > bb[1]);
  if (!zs.length) return 0;
  for (let y = bb[1] + res / 2; y < bb[3]; y += res) for (let x = bb[0] + res / 2; x < bb[2]; x += res) { if (!pointInPoly(x, y, room.pts)) continue; for (const z of zs) if (x >= z.bb[0] && x <= z.bb[2] && y >= z.bb[1] && y <= z.bb[3] && pointInPoly(x, y, z.pts)) { n++; break; } }
  return n * res * res * cmPerUnit * cmPerUnit / 1e4;
}

/* ===== smart zoning: closed rooms, open-plan areas by label, passages ===== */
const ROOM_TYPES = ["סלון", "פינת ישיבה", "פינת אוכל", "מטבח", "מטבחון", "חדר שינה הורים", "חדר שינה ילדים", "חדר שינה", "חדר רחצה", "שירותים", "חדר ארונות", "מזווה", "חדר שירות", "מחסן", "ממ״ד", "חדר עבודה", "כניסה", "מעבר", "חלל כפול", "מדרגות", "מרפסת", "חניה", "אחר"];
const UNHEATED_TYPES = ["חלל כפול", "מדרגות", "מרפסת", "חניה"];
const TYPE_RULES = [
  [/חלל כפול|חלל/, "חלל כפול"], [/מדרגות|מדרגה/, "מדרגות"], [/מרפסת|פרגולה|חצר|גינה|גג|פטיו/, "מרפסת"], [/חני/, "חניה"],
  [/מטבחון/, "מטבחון"], [/מטבח/, "מטבח"], [/אוכל/, "פינת אוכל"], [/ישיבה|משפחה|טלוויזיה/, "פינת ישיבה"], [/סלון|מגורים/, "סלון"],
  [/^ש['׳.]|שירותי|שרותי|נוחיות|wc/i, "שירותים"], [/רחצה|אמבט|מקלח/, "חדר רחצה"],
  [/הורים|מאסטר/, "חדר שינה הורים"], [/ילד|נוער/, "חדר שינה ילדים"], [/שינה|אורחים/, "חדר שינה"],
  [/ארונות|הלבשה/, "חדר ארונות"], [/מזווה/, "מזווה"], [/שירות|כביסה/, "חדר שירות"], [/מחסן/, "מחסן"], [/ממ["״]ד|מרחב מוגן/, "ממ״ד"],
  [/עבודה|משרד|סטודיו/, "חדר עבודה"], [/כניסה|מבואה|לובי/, "כניסה"], [/מעבר|מסדרון|פרוזדור/, "מעבר"],
];
function typeFromName(name) { for (const [re, t] of TYPE_RULES) if (re.test(name)) return t; return null; }
const FIXTURE_WORDS = /^(אמבטיה|אמבט|מקלחון|מקלחת|כיור|אסלה|בידה|מקרר|תנור|כיריים|מדיח|מכונת כביסה|מייבש|ארון|ארונות|מיטה|ספה|שולחן|פרי סטנדינג|אי|בר)$/;
function isRoomLabel(s) { return s.length >= 2 && s.length <= 22 && !/[=\/\\0-9]/.test(s) && /[\u0590-\u05FFa-zA-Z]{2}/.test(s); }

function dtCheb(src, W, H) {
  const D = new Uint16Array(W * H), INF = 60000;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = y * W + x; if (src[c]) { D[c] = 0; continue; } let d = INF; if (x > 0) d = Math.min(d, D[c - 1] + 1); if (y > 0) { d = Math.min(d, D[c - W] + 1); if (x > 0) d = Math.min(d, D[c - W - 1] + 1); if (x < W - 1) d = Math.min(d, D[c - W + 1] + 1); } D[c] = d; }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const c = y * W + x; let d = D[c]; if (!d) continue; if (x < W - 1) d = Math.min(d, D[c + 1] + 1); if (y < H - 1) { d = Math.min(d, D[c + W] + 1); if (x < W - 1) d = Math.min(d, D[c + W + 1] + 1); if (x > 0) d = Math.min(d, D[c + W - 1] + 1); } D[c] = d; }
  return D;
}
/* label 4-connected components of cells where pred(c) is true; returns {lab, comps:[{id,cnt,mx0,my0,mx1,my1,border}]} */
function components(W, H, pred) {
  const lab = new Int32Array(W * H), stack = new Int32Array(W * H), comps = []; let n = 0;
  for (let s = 0; s < W * H; s++) {
    if (lab[s] || !pred(s)) continue; n++; let sp = 0; stack[sp++] = s; lab[s] = n; const cp = { id: n, cnt: 0, mx0: W, my0: H, mx1: 0, my1: 0, border: false };
    while (sp) { const c = stack[--sp]; cp.cnt++; const x = c % W, y = (c / W) | 0; if (x === 0 || y === 0 || x === W - 1 || y === H - 1) cp.border = true; if (x < cp.mx0) cp.mx0 = x; if (x > cp.mx1) cp.mx1 = x; if (y < cp.my0) cp.my0 = y; if (y > cp.my1) cp.my1 = y;
      if (x > 0 && !lab[c - 1] && pred(c - 1)) { lab[c - 1] = n; stack[sp++] = c - 1; } if (x < W - 1 && !lab[c + 1] && pred(c + 1)) { lab[c + 1] = n; stack[sp++] = c + 1; }
      if (y > 0 && !lab[c - W] && pred(c - W)) { lab[c - W] = n; stack[sp++] = c - W; } if (y < H - 1 && !lab[c + W] && pred(c + W)) { lab[c + W] = n; stack[sp++] = c + W; } }
    comps.push(cp);
  }
  return { lab, comps };
}

function rasterFloor(geo, roles, bbox, cmPerUnit, opt) {
  opt = Object.assign({ res: 5, maxGap: 300, wallT: 65, seal: 150, passHalf: 65, minArea: 0.8, minHalf: 35, openMin: 120 }, opt || {});
  const res = opt.res / cmPerUnit, pad = (opt.seal + 100) / cmPerUnit, ox = bbox[0] - pad, oy = bbox[1] - pad;
  const W = Math.ceil((bbox[2] - bbox[0] + 2 * pad) / res), H = Math.ceil((bbox[3] - bbox[1] + 2 * pad) / res), N = W * H;
  if (N > 5e6) return { error: "השטח גדול מדי לזיהוי אוטומטי" };
  const B = new Uint8Array(N), xsSet = new Set(), ysSet = new Set();
  const plot = (x0, y0, x1, y1, val) => { const gx0 = (x0 - ox) / res, gy0 = (y0 - oy) / res, gx1 = (x1 - ox) / res, gy1 = (y1 - oy) / res; const steps = Math.max(1, Math.ceil(Math.max(Math.abs(gx1 - gx0), Math.abs(gy1 - gy0)) * 2)); for (let s = 0; s <= steps; s++) { const cx = Math.floor(gx0 + (gx1 - gx0) * s / steps + 1e-4), cy = Math.floor(gy0 + (gy1 - gy0) * s / steps + 1e-4); if (cx >= 0 && cy >= 0 && cx < W && cy < H && B[cy * W + cx] !== 1) B[cy * W + cx] = val || 1; } };   // the small bias keeps lines that sit exactly on a cell edge in one row despite rounding noise
  const inBox = bb => !(bb[2] < bbox[0] - pad || bb[0] > bbox[2] + pad || bb[3] < bbox[1] - pad || bb[1] > bbox[3] + pad);
  const stairBoxes = [], kitchenPts = [], fixtures = [];
  for (const pr of geo.prims) {
    const role = roles[geo.layers[pr.l]], p = pr.p; if (!role || role === "ignore") continue; const bb = bboxOf(p); if (!inBox(bb)) continue;
    if (role === "wall") { for (let k = 0; k + 3 < p.length; k += 2) { plot(p[k], p[k + 1], p[k + 2], p[k + 3]); if (Math.abs(p[k] - p[k + 2]) < res * 0.2) xsSet.add(p[k]); if (Math.abs(p[k + 1] - p[k + 3]) < res * 0.2) ysSet.add(p[k + 1]); } }
    else if (role === "opening") { for (let k = 0; k + 3 < p.length; k += 2) { const dx = Math.abs(p[k] - p[k + 2]), dy = Math.abs(p[k + 1] - p[k + 3]); if ((dx < res * 0.3 || dy < res * 0.3) && (dx + dy) * cmPerUnit >= opt.openMin) plot(p[k], p[k + 1], p[k + 2], p[k + 3], 3); } }
    else if (role === "stairs") stairBoxes.push(bb);
    else if (role === "fixture" && pr.b) fixtures.push({ bb, name: pr.b.toLowerCase() });
  }
  // openings in walls (flank test)
  const maxG = Math.round(opt.maxGap / opt.res), T = Math.round(opt.wallT / opt.res);
  const vext = (x, y) => { let c = 1; for (let k = y - 1; k >= 0 && B[k * W + x] && c <= T + 1; k--) c++; for (let k = y + 1; k < H && B[k * W + x] && c <= T + 1; k++) c++; return c; };
  const hext = (x, y) => { let c = 1; for (let k = x - 1; k >= 0 && B[y * W + k] && c <= T + 1; k--) c++; for (let k = x + 1; k < W && B[y * W + k] && c <= T + 1; k++) c++; return c; };
  // an opening is closed when both sides are short wall ends, or when one side is the end of a wall body (a double-line wall at least 90 cm long and up to 45 cm thick) and the other side is a wall running across it: a doorway next to a corner
  const capMax = Math.round(45 / opt.res), stepB = Math.round(30 / opt.res);
  const inWall = (x, y, vert) => {   // is this cell part of a thick wall running along the line: between its two faces, or on one face with the other face close by
    if (x < 0 || y < 0 || x >= W || y >= H) return false; const st = vert ? 1 : W, lim = vert ? W : H, pos = vert ? x : y, c0 = y * W + x;
    const near = dir => { for (let k = 2; k <= capMax; k++) { const p = pos + dir * k; if (p < 0 || p >= lim) return 0; if (B[c0 + dir * k * st]) return B[c0 + dir * (k - 1) * st] ? 0 : k; } return 0; };
    if (B[c0]) return near(1) > 0 || near(-1) > 0;
    let u = 0, d = 0; for (u = 1; u <= capMax; u++) { if (pos + u >= lim) return false; if (B[c0 + u * st]) break; } if (u > capMax) return false; for (d = 1; d <= capMax; d++) { if (pos - d < 0) return false; if (B[c0 - d * st]) break; } return d <= capMax && u + d <= capMax + 1; };
  const hEnd = (x, y, s) => inWall(x + s * stepB, y, false) && inWall(x + 2 * s * stepB, y, false) && inWall(x + 3 * s * stepB, y, false);   // wall body lies along the row, behind x
  const vEnd = (x, y, s) => inWall(x, y + s * stepB, true) && inWall(x, y + 2 * s * stepB, true) && inWall(x, y + 3 * s * stepB, true);
  const fill = [];
  for (let y = 0; y < H; y++) { let last = -1; for (let x = 0; x < W; x++) if (B[y * W + x]) { if (last >= 0 && x - last > 1 && x - last - 1 <= maxG) { const a = vext(last, y), b = vext(x, y), ea = hEnd(last, y, -1), eb = hEnd(x, y, 1); if ((a <= T && b <= T) || (ea && (b > T || eb)) || (eb && a > T)) for (let k = last + 1; k < x; k++) fill.push(y * W + k); } last = x; } }
  for (let x = 0; x < W; x++) { let last = -1; for (let y = 0; y < H; y++) if (B[y * W + x]) { if (last >= 0 && y - last > 1 && y - last - 1 <= maxG) { const a = hext(x, last), b = hext(x, y), ea = vEnd(x, last, -1), eb = vEnd(x, y, 1); if ((a <= T && b <= T) || (ea && (b > T || eb)) || (eb && a > T)) for (let k = last + 1; k < y; k++) fill.push(k * W + x); } last = y; } }
  for (const k of fill) B[k] = 2;
  // seal the envelope: morphological closing of the outside
  const Rs = Math.round(opt.seal / opt.res), D1 = dtCheb(B, W, H);
  const extC = components(W, H, c => D1[c] > Rs), ext = new Uint8Array(N); const extIds = new Set(extC.comps.filter(c => c.border).map(c => c.id));
  for (let c = 0; c < N; c++) if (extIds.has(extC.lab[c])) ext[c] = 1;
  const D2 = dtCheb(ext, W, H);
  return { opt, res, ox, oy, W, H, N, B, fill, D2, Rs, xsSet, ysSet, stairBoxes, fixtures };
}
function detectZones(geo, roles, bbox, cmPerUnit, opt) {
  const R0 = rasterFloor(geo, roles, bbox, cmPerUnit, opt); if (R0.error) return { zones: [], error: R0.error };
  const { res, ox, oy, W, H, N, B, fill, D2, Rs, xsSet, ysSet, stairBoxes, fixtures } = R0; opt = R0.opt;
  const free = c => !B[c] && D2[c] > Rs;
  // base regions
  const base = components(W, H, free);
  const notFree = new Uint8Array(N); for (let c = 0; c < N; c++) notFree[c] = free(c) ? 0 : 1;
  const Dw = dtCheb(notFree, W, H);
  const cellA = (opt.res / 100) * (opt.res / 100), minHalf = Math.round(opt.minHalf / opt.res);
  const maxD = new Uint16Array(base.comps.length + 1); for (let c = 0; c < N; c++) if (base.lab[c] && Dw[c] > maxD[base.lab[c]]) maxD[base.lab[c]] = Dw[c];
  const keep = new Uint8Array(base.comps.length + 1); for (const cp of base.comps) if (!cp.border && cp.cnt * cellA >= opt.minArea && maxD[cp.id] >= minHalf) keep[cp.id] = 1;
  // passages: opening with half-width rp inside each kept region
  const rp = Math.round(opt.passHalf / opt.res);
  const wide = new Uint8Array(N); // 1 = wide part
  { const q = new Int32Array(N), dist = new Int16Array(N).fill(-1); let qh = 0, qt = 0;
    for (let c = 0; c < N; c++) if (keep[base.lab[c]] && Dw[c] > rp) { wide[c] = 1; dist[c] = 0; q[qt++] = c; }
    while (qh < qt) { const c = q[qh++], d = dist[c]; if (d >= rp) continue; const x = c % W, y = (c / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const n = ny * W + nx; if (dist[n] >= 0 || base.lab[n] !== base.lab[c]) continue; dist[n] = d + 1; wide[n] = 1; q[qt++] = n; } } }
  const wideC = components(W, H, c => wide[c] === 1);
  const narC = components(W, H, c => keep[base.lab[c]] && !wide[c]);
  // zone ids: start with wide parts; narrow pieces become passages, small rooms, or merge into a neighbour
  const zl = new Int32Array(N); let nz = 0; const zinfo = [null];
  const wideZone = new Int32Array(wideC.comps.length + 1);
  for (const cp of wideC.comps) { nz++; wideZone[cp.id] = nz; zinfo.push({ kind: "wide" }); }
  for (let c = 0; c < N; c++) if (wideC.lab[c]) zl[c] = wideZone[wideC.lab[c]];
  const contact = narC.comps.map(() => new Map());
  for (let c = 0; c < N; c++) { const id = narC.lab[c]; if (!id) continue; const x = c % W, y = (c / W) | 0; const m = contact[id - 1];
    if (x > 0 && wideC.lab[c - 1]) m.set(wideC.lab[c - 1], (m.get(wideC.lab[c - 1]) || 0) + 1); if (x < W - 1 && wideC.lab[c + 1]) m.set(wideC.lab[c + 1], (m.get(wideC.lab[c + 1]) || 0) + 1);
    if (y > 0 && wideC.lab[c - W]) m.set(wideC.lab[c - W], (m.get(wideC.lab[c - W]) || 0) + 1); if (y < H - 1 && wideC.lab[c + W]) m.set(wideC.lab[c + W], (m.get(wideC.lab[c + W]) || 0) + 1); }
  const narZone = new Int32Array(narC.comps.length + 1);
  for (const cp of narC.comps) {
    const m = contact[cp.id - 1], a = cp.cnt * cellA, w = (cp.mx1 - cp.mx0 + 1) * opt.res, h = (cp.my1 - cp.my0 + 1) * opt.res, lng = Math.max(w, h), sht = Math.min(w, h);
    const links = m.size;
    if (links === 0) { if (a >= opt.minArea) { nz++; narZone[cp.id] = nz; zinfo.push({ kind: lng >= 2.2 * sht && lng >= 200 ? "pass" : "small" }); } continue; }
    if (a >= 0.9 && lng >= 130 && (links >= 2 || lng >= 200) && lng >= 1.3 * sht) { nz++; narZone[cp.id] = nz; zinfo.push({ kind: "pass" }); continue; }
    let best = 0, bn = -1; for (const [k, v] of m) if (v > bn) { bn = v; best = k; } narZone[cp.id] = wideZone[best];
  }
  for (let c = 0; c < N; c++) if (narC.lab[c] && narZone[narC.lab[c]]) zl[c] = narZone[narC.lab[c]];
  // labels: plan texts + kitchen fixtures
  const cellOf = (x, y) => { const cx = Math.floor((x - ox) / res), cy = Math.floor((y - oy) / res); return cx < 0 || cy < 0 || cx >= W || cy >= H ? -1 : cy * W + cx; };
  const labels = [];
  const hints = [];
  for (const t of geo.texts) { if (!isRoomLabel(t.t)) continue; let c = cellOf(t.x, t.y); if (c < 0) continue;
    if (FIXTURE_WORDS.test(t.t.trim())) { if (zl[c]) hints.push({ c, t: t.t.trim() }); continue; } if (!zl[c]) { let found = -1; for (let r = 1; r <= 8 && found < 0; r++) for (let dy = -r; dy <= r && found < 0; dy++) for (let dx = -r; dx <= r; dx++) { const n = c + dy * W + dx; if (n >= 0 && n < N && zl[n]) { found = n; break; } } c = found; } if (c >= 0) labels.push({ c, t: t.t, z: zl[c] }); }
  for (const f of fixtures) { const c = cellOf((f.bb[0] + f.bb[2]) / 2, (f.bb[1] + f.bb[3]) / 2); if (c < 0 || !zl[c]) continue; if (/toilet|wc|אסלה/.test(f.name)) hints.push({ c, t: "אסלה" }); else if (/bath|tub|אמבט/.test(f.name)) hints.push({ c, t: "אמבטיה" }); else if (/shower|מקלח/.test(f.name)) hints.push({ c, t: "מקלחון" }); }
  const kb = fixtures.filter(f => /sink kitchen|kitchen|hob|cook|range|כיריים|מטבח/.test(f.name));
  if (kb.some(f => /hob|cook|range|כיריים/.test(f.name))) { let x = 0, y = 0; for (const f of kb) { x += (f.bb[0] + f.bb[2]) / 2; y += (f.bb[1] + f.bb[3]) / 2; } const c0 = cellOf(x / kb.length, y / kb.length); let c = c0; if (c >= 0 && !zl[c]) { c = -1; for (let r = 1; r <= 30 && c < 0; r++) for (let dy = -r; dy <= r && c < 0; dy++) for (let dx = -r; dx <= r; dx++) { const n = c0 + dy * W + dx; if (n >= 0 && n < N && zl[n]) { c = n; break; } } }
    if (c >= 0 && !labels.some(l => l.z === zl[c] && /מטבח/.test(l.t))) labels.push({ c, t: "מטבח", z: zl[c], virtual: true }); }
  // split open-plan zones that hold several labels
  const byZone = new Map(); for (const l of labels) { if (!byZone.has(l.z)) byZone.set(l.z, []); byZone.get(l.z).push(l); }
  for (const [z, ls] of byZone) {
    const uniq = []; for (const l of ls) if (!uniq.some(u => u.t === l.t && Math.hypot((u.c % W) - (l.c % W), ((u.c / W) | 0) - ((l.c / W) | 0)) < 60)) uniq.push(l);
    zinfo[z].labels = uniq; if (uniq.length < 2 || zinfo[z].kind !== "wide") continue;
    // geodesic Voronoi from labels
    const own = new Int16Array(N).fill(-1), q = new Int32Array(N); let qh = 0, qt = 0; uniq.forEach((l, i) => { own[l.c] = i; q[qt++] = l.c; });
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (qh < qt) { const c = q[qh++], x = c % W, y = (c / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && zl[c - 1] === z && own[c - 1] < 0) { own[c - 1] = own[c]; q[qt++] = c - 1; } if (x < W - 1 && zl[c + 1] === z && own[c + 1] < 0) { own[c + 1] = own[c]; q[qt++] = c + 1; }
      if (y > 0 && zl[c - W] === z && own[c - W] < 0) { own[c - W] = own[c]; q[qt++] = c - W; } if (y < H - 1 && zl[c + W] === z && own[c + W] < 0) { own[c + W] = own[c]; q[qt++] = c + W; } }
    // cut lines: long outline runs, plus midlines between neighbouring labels
    const colRun = new Int32Array(W + 1), rowRun = new Int32Array(H + 1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1 + 1; x++) { const a = x > 0 && zl[y * W + x - 1] === z, b = x < W && zl[y * W + x] === z; if (a !== b) colRun[x]++; }
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1 + 1; y++) { const a = y > 0 && zl[(y - 1) * W + x] === z, b = y < H && zl[y * W + x] === z; if (a !== b) rowRun[y]++; }
    const pick = (run, lo, hi) => { const out = []; for (let k = lo; k <= hi + 1; k++) if (run[k] >= 8) { const p = out[out.length - 1]; if (p != null && k - p < 5) { if (run[k] > run[p]) out[out.length - 1] = k; } else out.push(k); } return out; };
    const cx = pick(colRun, x0, x1), cy = pick(rowRun, y0, y1);
    const adj = new Set(); for (let c = 0; c < N; c++) { if (own[c] < 0) continue; const x = c % W; if (x < W - 1 && own[c + 1] >= 0 && own[c + 1] !== own[c]) adj.add(Math.min(own[c], own[c + 1]) * 100 + Math.max(own[c], own[c + 1])); if (c + W < N && own[c + W] >= 0 && own[c + W] !== own[c]) adj.add(Math.min(own[c], own[c + W]) * 100 + Math.max(own[c], own[c + W])); }
    const addCut = (arr, v) => { if (!arr.some(k => Math.abs(k - v) <= 16)) arr.push(v); };
    for (const k of adj) { const a = uniq[(k / 100) | 0], b = uniq[k % 100]; const ax = a.c % W, ay = (a.c / W) | 0, bx = b.c % W, by = (b.c / W) | 0; if (Math.abs(ax - bx) >= Math.abs(ay - by)) addCut(cx, Math.round((ax + bx) / 2)); else addCut(cy, Math.round((ay + by) / 2)); }
    cx.push(x0, x1 + 1); cy.push(y0, y1 + 1); const sx = [...new Set(cx)].sort((a, b) => a - b), sy = [...new Set(cy)].sort((a, b) => a - b);
    const sub = uniq.map((l, i) => { if (i === 0) return z; nz++; zinfo.push({ kind: "wide", labels: [l] }); return nz; }); zinfo[z].labels = [uniq[0]];
    for (let i = 0; i + 1 < sx.length; i++) for (let j = 0; j + 1 < sy.length; j++) { const cnt = new Int32Array(uniq.length); let any = 0;
      for (let y = sy[j]; y < sy[j + 1]; y++) for (let x = sx[i]; x < sx[i + 1]; x++) { const o = own[y * W + x]; if (o >= 0) { cnt[o]++; any++; } }
      if (!any) continue; let bi = 0; for (let k = 1; k < cnt.length; k++) if (cnt[k] > cnt[bi]) bi = k;
      for (let y = sy[j]; y < sy[j + 1]; y++) for (let x = sx[i]; x < sx[i + 1]; x++) { const c = y * W + x; if (own[c] >= 0) zl[c] = sub[bi]; } }
  }
  // final connected pieces → polygons
  const fin = components(W, H, c => zl[c] > 0), finZone = new Int32Array(fin.comps.length + 1), sameSplit = (a, b) => zl[a] === zl[b];
  // components() joins different zones that touch, so re-label per zone id
  const out = [], XS = [...xsSet].sort((a, b) => a - b), YS = [...ysSet].sort((a, b) => a - b);
  const snapTo = (v, arr) => { let lo = 0, hi = arr.length - 1; if (hi < 0) return v; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m; else hi = m; } const c = Math.abs(arr[lo] - v) < Math.abs(arr[hi] - v) ? arr[lo] : arr[hi]; return Math.abs(c - v) <= res * 1.6 ? c : v; };
  for (let z = 1; z <= nz; z++) {
    const pc = components(W, H, c => zl[c] === z); const info = zinfo[z];
    pc.comps.sort((a, b) => b.cnt - a.cnt);
    pc.comps.forEach((cp, idx) => {
      if (cp.cnt * cellA < (idx === 0 ? 0.5 : opt.minArea)) return;
      const poly = traceOutline(pc.lab, W, H, cp); if (!poly || poly.length < 4) return;
      let pts = simplify(poly.map(([gx, gy]) => [snapTo(ox + gx * res, XS), snapTo(oy + gy * res, YS)]), res * 0.6); if (pts.length < 3) return;
      const ls = (info.labels || []).filter(l => pc.lab[l.c] === cp.id); const lb = ls.find(l => !l.virtual) || ls[0];
      const c = centroid(pts); let name = lb ? lb.t : null, type = name ? typeFromName(name) : null;
      const inStairs = stairBoxes.length && (() => { let sx0 = 1e30, sy0 = 1e30, sx1 = -1e30, sy1 = -1e30; for (const b of stairBoxes) { sx0 = Math.min(sx0, b[0]); sy0 = Math.min(sy0, b[1]); sx1 = Math.max(sx1, b[2]); sy1 = Math.max(sy1, b[3]); } const bb = bboxOf(pts.flat()); const ix = Math.min(bb[2], sx1) - Math.max(bb[0], sx0), iy = Math.min(bb[3], sy1) - Math.max(bb[1], sy0); return ix > 0 && iy > 0 && ix * iy > 0.6 * (bb[2] - bb[0]) * (bb[3] - bb[1]); })();
      if (!name) { const hs = hints.filter(h => pc.lab[h.c] === cp.id).map(h => h.t);
        if (inStairs) { name = "מדרגות"; type = "מדרגות"; }
        else if (hs.some(h => /אמבט|מקלח/.test(h))) { name = "חדר רחצה"; type = "חדר רחצה"; }
        else if (hs.includes("אסלה")) { name = "שירותים"; type = "שירותים"; }
        else if (info.kind === "pass") { name = "מעבר"; type = "מעבר"; } }
      out.push({ pts, name, type: type || (info.kind === "pass" ? "מעבר" : "אחר"), kind: info.kind, area: polyArea(pts) * cmPerUnit * cmPerUnit / 1e4 });
    });
  }
  let n = 0; for (const o of out) { if (!o.name) o.name = "חדר " + (++n); o.heated = !UNHEATED_TYPES.includes(o.type); }
  return { zones: out, W, H };
}


/* union of two polygons via a raster of `res` drawing units; returns one outline or null if they do not touch */
function mergePolys(a, b, res) {
  const bb = bboxOf(a.flat().concat(b.flat())), ox = bb[0] - res, oy = bb[1] - res, W = Math.ceil((bb[2] - bb[0]) / res) + 2, H = Math.ceil((bb[3] - bb[1]) / res) + 2;
  if (W * H > 4e6) return null; const m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const wx = ox + (x + 0.5) * res, wy = oy + (y + 0.5) * res; if (pointInPoly(wx, wy, a) || pointInPoly(wx, wy, b)) m[y * W + x] = 1; }
  // close a one-cell seam between neighbours
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const c = y * W + x; if (!m[c] && ((m[c - 1] && m[c + 1]) || (m[c - W] && m[c + W]))) m[c] = 2; }
  const pc = components(W, H, c => m[c] > 0); if (pc.comps.length !== 1) return null;
  const poly = traceOutline(pc.lab, W, H, pc.comps[0]); if (!poly) return null;
  const XS = [...new Set(a.concat(b).map(p => p[0]))].sort((p, q) => p - q), YS = [...new Set(a.concat(b).map(p => p[1]))].sort((p, q) => p - q);
  const snapTo = (v, arr) => { let best = v, bd = res * 1.6; for (const k of arr) { const d = Math.abs(k - v); if (d <= bd) { bd = d; best = k; } } return best; };
  const pts = simplify(poly.map(([gx, gy]) => [snapTo(ox + gx * res, XS), snapTo(oy + gy * res, YS)]), res * 0.6);
  return pts.length >= 3 ? pts : null;
}

/* ===== stage 2: perimeter (Bypass), manifold ranking, loop lengths ===== */
const OUTDOOR_TYPES = ["מרפסת", "חניה"];
const HIDDEN_SCORE = { "מחסן": 1, "חדר שירות": 1, "מזווה": 0.9, "חדר ארונות": 0.8, "מעבר": 0.7, "כניסה": 0.6, "אחר": 0.5 };
const WET_TYPES = ["חדר רחצה", "שירותים"];
const DEF_SET = { target: 80, limit: 100, offset: 10, spacing: 15, wLen: 50, wHid: 25, wSrc: 25, anyRoom: false, maxPorts: 12, v: 5, cover: 0.02, screed: 45, pattern: "serp", transit: 15, lanes: "wall", crossWalls: false, edge: 10, bend: 8, pipe: 16, tf: 35, tr: 30, q: 60, tin: 21, tout: 5, rolls: "100, 200, 240" };
/* manifold body length in cm for a number of circuits (about 5 cm per circuit plus valves) */
function manifoldLen(ports) { return Math.ceil((13 + 5.05 * Math.max(2, ports)) / 5) * 5; }
/* the wall length the pipes need on the floor in front of the manifold: every loop leaves as two pipes 5 cm apart, so 10 cm a loop */
function combLen(ports) { return 10 * Math.max(2, ports) + 20; }

function planContext(geo, roles, floor, cm, set) {
  const R0 = rasterFloor(geo, roles, floor.bbox, cm, {}); if (R0.error) return { error: R0.error };
  const { res, ox, oy, W, H, N, B, D2, Rs } = R0, resCm = R0.opt.res, cellA = resCm * resCm / 1e4;
  const roomAt = new Int16Array(N), blocked = new Uint8Array(N);
  const raster = (pts, fn) => { const bb = bboxOf(pts.flat()); const x0 = Math.max(0, Math.floor((bb[0] - ox) / res)), x1 = Math.min(W - 1, Math.ceil((bb[2] - ox) / res)), y0 = Math.max(0, Math.floor((bb[1] - oy) / res)), y1 = Math.min(H - 1, Math.ceil((bb[3] - oy) / res));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (pointInPoly(ox + (x + 0.5) * res, oy + (y + 0.5) * res, pts)) fn(y * W + x); };
  floor.rooms.forEach((r, i) => raster(r.pts, c => { if (!roomAt[c]) roomAt[c] = i + 1; }));
  const passZ = new Uint8Array(N); floor.zones.forEach(z => { if (z.blocked) raster(z.pts, c => { blocked[c] = 1; }); else if (z.pass) raster(z.pts, c => { passZ[c] = 1; }); });
  const outdoor = floor.rooms.map(r => OUTDOOR_TYPES.includes(r.type));
  const walk = new Uint8Array(N), pipe = new Uint8Array(N);
  for (let c = 0; c < N; c++) { if (blocked[c] || B[c] === 1) continue; const ri = roomAt[c]; if (ri) { if (!outdoor[ri - 1]) { walk[c] = 1; if (floor.rooms[ri - 1].heated) pipe[c] = 1; } } else if (D2[c] > Rs) walk[c] = 1; }
  // A wall opening the designer marked is a tunnel for pipes: through the wall, and on through whatever stands against the wall on
  // either side (a wardrobe, a blocked strip), until heated floor is reached. Pipes may pass there and the Bypass goes straight through.
  const tun = new Uint8Array(N); floor.zones.forEach(z => { if (!z.pass || !z.pts || z.pts.length < 3) return; const b = bboxOf(z.pts.flat());
    const gx0 = Math.max(0, Math.floor((b[0] - ox) / res)), gx1 = Math.min(W - 1, Math.ceil((b[2] - ox) / res) - 1), gy0 = Math.max(0, Math.floor((b[1] - oy) / res)), gy1 = Math.min(H - 1, Math.ceil((b[3] - oy) / res) - 1); if (gx1 < gx0 || gy1 < gy0) return;
    const LIM = Math.round(130 / resCm), reach = (x, y, dx, dy) => { for (let s = 1; s <= LIM; s++) { const xx = x + dx * s, yy = y + dy * s; if (xx < 0 || yy < 0 || xx >= W || yy >= H) return -1; if (pipe[yy * W + xx]) return s - 1; } return -1; };
    const cx = (gx0 + gx1) >> 1, cy = (gy0 + gy1) >> 1, hl = reach(gx0, cy, -1, 0), hr = reach(gx1, cy, 1, 0), vd = reach(cx, gy0, 0, -1), vu = reach(cx, gy1, 0, 1), hOK = hl >= 0 && hr >= 0, vOK = vd >= 0 && vu >= 0;
    const across = hOK && vOK ? ((gx1 - gx0) <= (gy1 - gy0) ? "h" : "v") : hOK ? "h" : vOK ? "v" : null;   // the direction in which the pipes cross the wall
    for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) tun[y * W + x] = 1;
    if (across === "h") for (let y = gy0; y <= gy1; y++) { const l = reach(gx0, y, -1, 0), r = reach(gx1, y, 1, 0); if (l < 0 || r < 0) continue; for (let s = 1; s <= l; s++) tun[y * W + gx0 - s] = 1; for (let s = 1; s <= r; s++) tun[y * W + gx1 + s] = 1; }
    if (across === "v") for (let x = gx0; x <= gx1; x++) { const d = reach(x, gy0, 0, -1), u2 = reach(x, gy1, 0, 1); if (d < 0 || u2 < 0) continue; for (let s = 1; s <= d; s++) tun[(gy0 - s) * W + x] = 1; for (let s = 1; s <= u2; s++) tun[(gy1 + s) * W + x] = 1; } });
  for (let c = 0; c < N; c++) if (tun[c]) walk[c] = 1;
  const areaPipe = floor.rooms.map(() => 0); for (let c = 0; c < N; c++) if (pipe[c]) areaPipe[roomAt[c] - 1] += cellA;
  // fused heated footprint (closing over interior walls), then the ring at the Bypass offset
  const kc = Math.round(30 / resCm), kb = Math.max(1, Math.round(set.offset / resCm));
  const foot = new Uint8Array(N); for (let c = 0; c < N; c++) foot[c] = pipe[c] || tun[c] ? 1 : 0;   // heated floor plus the marked openings: the Bypass follows the edge of this
  const Da = dtCheb(foot, W, H), nd = new Uint8Array(N); for (let c = 0; c < N; c++) nd[c] = Da[c] <= kc ? 0 : 1;
  const Db = dtCheb(nd, W, H), outU = new Uint8Array(N); for (let c = 0; c < N; c++) outU[c] = Db[c] > kc ? 0 : 1;   // 1 = outside fused footprint
  const Dc = dtCheb(outU, W, H);
  const ring = components(W, H, c => Dc[c] > kb);
  const interiorRoom = c => walk[c] === 1 && roomAt[c] > 0;
  const isExterior = (gx, gy, nx, ny) => {     // march outward from a ring point (grid coords) along normal (nx,ny)
    let free = 0, left = false; for (let s = 1; s <= 140; s++) { const x = Math.floor(gx + nx * (s - 0.5)), y = Math.floor(gy + ny * (s - 0.5)); if (x < 0 || y < 0 || x >= W || y >= H) return true; const c = y * W + x;
      if (pipe[c]) { if (left) return false; if (s > kb + 6) return false; continue; } left = true;
      if (blocked[c] && roomAt[c]) continue; if (roomAt[c] && outdoor[roomAt[c] - 1]) return true; if (interiorRoom(c)) return false; if (D2[c] <= Rs) return true; if (++free > 16) return false; }
    return false; };
  const runs = [], excl = floor.excl || [], incl = floor.incl || [], mainCnt = ring.comps.reduce((m, q) => Math.max(m, q.cnt), 0);
  for (const cp of ring.comps) {
    if (cp.cnt * cellA < 4) continue; const minor = cp.cnt < mainCnt; const poly0 = traceOutline(ring.lab, W, H, cp); if (!poly0 || poly0.length < 4) continue;
    // which side of the traced outline is outside (checked once, on the raw outline), then the outline is cleaned of small jogs
    let rightOut = true; { const a = poly0[0], b = poly0[1], dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, tx = Math.floor(mx + dy * 0.5), ty = Math.floor(my - dx * 0.5); if (tx >= 0 && ty >= 0 && tx < W && ty < H && ring.lab[ty * W + tx] === cp.id) rightOut = false; }
    const poly = deburr(poly0, Math.round(40 / resCm), Math.round(300 / resCm), Math.round(25 / resCm)); if (poly.length < 4) continue;
    const n = poly.length, seq = [];
    for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n], dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]), len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
      // outward normal: the side of this edge where the ring region is absent
      const nx = rightOut ? dy : -dy, ny = rightOut ? -dx : dx;
      seq.push({ x: a[0], y: a[1], v: true });
      for (let t = 2.5; t < len; t += 5) { const px = a[0] + dx * t, py = a[1] + dy * t; seq.push({ x: px, y: py, ext: isExterior(px, py, nx, ny) }); } }
    const m = seq.length; for (let i = 0; i < m; i++) if (seq[i].v) { let p = i, q = i; do { p = (p + m - 1) % m; } while (seq[p].v && p !== i); do { q = (q + 1) % m; } while (seq[q].v && q !== i); seq[i].ext = !!(seq[p].ext && seq[q].ext); }
    if (!seq.some(p => p.ext)) continue;
    { // when a good part of the ring runs along outside walls, the Bypass goes all the way round: it surrounds the house
      let le = 0, lt = 0; for (let i = 0; i < seq.length; i++) { const p = seq[i], q = seq[(i + 1) % seq.length], d = Math.abs(q.x - p.x) + Math.abs(q.y - p.y); lt += d; if (p.ext && q.ext) le += d; } if (lt > 0 && le / lt >= 0.3) for (const p of seq) p.ext = true; }
    { // otherwise bridge gaps of up to 3 m between exterior stretches (the pipe keeps following the edge)
      const mm = seq.length, raw = seq.map(p => p.ext); if (!raw.every(v => v)) { let i0 = 0; while (raw[i0]) i0++; let k = 0; while (k < mm) { const i = (i0 + k) % mm; if (raw[i]) { k++; continue; } let j = k, glen = 0; while (j < mm && !raw[(i0 + j) % mm]) { const p = seq[(i0 + j) % mm], q = seq[(i0 + j + 1) % mm]; glen += Math.abs(q.x - p.x) + Math.abs(q.y - p.y); j++; }
          if (j < mm && glen * resCm <= 300 && k > 0) for (let t = k; t < j; t++) seq[(i0 + t) % mm].ext = true; k = j; } } }
    const whole = seq.every(p => p.ext); let start = 0; if (!whole) while (seq[start].ext) start++;
    let cur = null; const flush = () => { if (cur && cur.length >= 2) { if (whole) cur.push(cur[0]); let len = 0; const samples = []; cur.forEach((p, i) => { if (i) len += Math.hypot(p.x - cur[i - 1].x, p.y - cur[i - 1].y); samples.push({ x: ox + p.x * res, y: oy + p.y * res, s: len * resCm / 100, c: Math.min(H - 1, Math.max(0, Math.floor(p.y - 1e-6 * 0 + 0))) * W + Math.min(W - 1, Math.max(0, Math.floor(p.x))) }); });
        const lenM = len * resCm / 100; if (lenM >= 1) { const pts = simplify(samples.map(p => [p.x, p.y]), 1e-6); const nearM = list => list.some(e => samples.some(p => Math.hypot(p.x - e[0], p.y - e[1]) < 40 / cm)), off = nearM(excl) || (minor && !nearM(incl)); runs.push({ pts: samples.length > 2 && pts.length >= 2 ? openSimplify(samples.map(p => [p.x, p.y])) : samples.map(p => [p.x, p.y]), samples, len: lenM, off, closed: whole, minor, polyC: whole ? poly : null, comp: cp.id }); } } cur = null; };
    for (let k = 0; k <= m; k++) { const p = seq[(start + k) % m]; if (k < m && p.ext) { (cur = cur || []).push(p); } else flush(); if (k === m) break; }
  }
  // what lies inside the cleaned Bypass line (only where the Bypass runs all the way round and is switched on)
  const ringIn = new Uint8Array(N), ringClosed = new Set(); let anyRing = false;
  for (const r of runs) { if (!r.closed || r.off || !r.polyC) continue; ringClosed.add(r.comp); anyRing = true; const pg = r.polyC, m2 = pg.length; let y0 = H, y1 = 0; for (const q of pg) { if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) { const yc = y + 0.5, xs = []; for (let i = 0; i < m2; i++) { const a = pg[i], b = pg[(i + 1) % m2]; if (a[0] === b[0] && ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc))) xs.push(a[0]); } xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.round(xs[k])); x < Math.min(W, Math.round(xs[k + 1])); x++) ringIn[y * W + x] = 1; } }
  let Dr = null, Dn = null; if (anyRing) { const outR = new Uint8Array(N); for (let c = 0; c < N; c++) outR[c] = ringIn[c] ? 0 : 1; Dr = dtCheb(outR, W, H); Dn = dtCheb(ringIn, W, H); }   // Dr: cells from the cleaned line inward; Dn: cells from it outward
  // ring samples sit on cell corners: map each to a walkable cell nearby for distance look-ups
  const nearWalk = c0 => { if (walk[c0]) return c0; const x0 = c0 % W, y0 = (c0 / W) | 0; for (let r = 1; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = x0 + dx, y = y0 + dy; if (x >= 0 && y >= 0 && x < W && y < H && walk[y * W + x]) return y * W + x; } return -1; };
  for (const r of runs) for (const p of r.samples) p.c = nearWalk(p.c);
  // Bypass length inside each room (m)
  const band = floor.rooms.map(() => 0); for (const r of runs) { if (r.off) continue; for (let i = 1; i < r.samples.length; i++) { const p = r.samples[i]; const ri = p.c >= 0 ? roomAt[p.c] : 0; if (ri) band[ri - 1] += p.s - r.samples[i - 1].s; } }
  const adj = floor.rooms.map(() => new Map());   // adj[i].get(j) = cells of walking distance between room i and room j, when they meet at an opening
  { const dq = new Int32Array(N), seenAt = new Int32Array(N); floor.rooms.forEach((r, i) => { if (!r.heated) return; let qh = 0, qt = 0; const stamp = i + 1, dist = new Map();
      for (let c = 0; c < N; c++) if (roomAt[c] === i + 1 && walk[c]) { seenAt[c] = stamp; dq[qt++] = c; dist.set(c, 0); }
      while (qh < qt) { const c = dq[qh++], d = dist.get(c); if (d >= 14) continue; const x = c % W; for (const n of [c - 1, c + 1, c - W, c + W]) { if (n < 0 || n >= N || seenAt[n] === stamp || !walk[n]) continue; if ((n === c - 1 && x === 0) || (n === c + 1 && x === W - 1)) continue; seenAt[n] = stamp; const rj = roomAt[n] - 1;
          if (rj >= 0 && rj !== i) { if (floor.rooms[rj].heated && !(adj[i].get(rj) <= d + 1)) adj[i].set(rj, d + 1); continue; } dist.set(n, d + 1); dq[qt++] = n; } } }); }
  // manifold candidates: wall-adjacent walkable cells in suitable rooms, one per 50 cm block
  const cands = [], seen = new Set();
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const c = y * W + x; if (!walk[c] || !roomAt[c]) continue; const room = floor.rooms[roomAt[c] - 1]; let h = HIDDEN_SCORE[room.type]; if (h == null) { if (!set.anyRoom || WET_TYPES.includes(room.type)) continue; h = 0.2; }
    const off = B[c - 1] === 1 ? -1 : B[c + 1] === 1 ? 1 : B[c - W] === 1 ? -W : B[c + W] === 1 ? W : 0; if (!off) continue; const key = ((x / 10) | 0) + "," + ((y / 10) | 0) + "," + roomAt[c]; if (seen.has(key)) continue; seen.add(key);
    const dir = Math.abs(off) === 1 ? "v" : "h", st = dir === "v" ? W : 1, okc = k => k >= 0 && k < N && walk[k] && roomAt[k] === roomAt[c] && B[k + off] === 1; let a = c, b2 = c; while (okc(a - st)) a -= st; while (okc(b2 + st)) b2 += st;
    const along = k => dir === "v" ? oy + (((k / W) | 0)) * res : ox + (k % W) * res;
    cands.push({ c, x: ox + (x + 0.5) * res, y: oy + (y + 0.5) * res, room: roomAt[c] - 1, hidden: h, dir, lo: along(a), hi: along(b2) + res, free: ((b2 - a) / st + 1) * resCm }); }
  return { res, resCm, ox, oy, W, H, N, walk, roomAt, pipe, blocked, areaPipe, band, runs, cands, Dc, kb, adj, Dr, Dn, ringLab: ring.lab, ringClosed, cellOf: (wx, wy) => { const x = Math.floor((wx - ox) / res), y = Math.floor((wy - oy) / res); return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x; }, nearWalk };
}
function openSimplify(pts) { const out = [pts[0]]; for (let i = 1; i < pts.length - 1; i++) { const a = out[out.length - 1], b = pts[i], c = pts[i + 1]; const cr = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])); if (cr > 1e-6 * (Math.hypot(c[0] - a[0], c[1] - a[1]) + 1)) out.push(b); } out.push(pts[pts.length - 1]); return out; }
function distField(ctx, c0) { return distField2(ctx, [c0]).d; }
/* multi-source distance field; own[c] = index of the nearest source */
function distField2(ctx, cells) {
  const { W, N, walk } = ctx, d = new Int32Array(N).fill(-1), own = new Int8Array(N).fill(-1), q = new Int32Array(N); let qh = 0, qt = 0;
  cells.forEach((c0, i) => { if (c0 >= 0 && d[c0] < 0) { d[c0] = 0; own[c0] = i; q[qt++] = c0; } });
  while (qh < qt) { const c = q[qh++], v = d[c] + 1, x = c % W, o = own[c]; if (x > 0 && walk[c - 1] && d[c - 1] < 0) { d[c - 1] = v; own[c - 1] = o; q[qt++] = c - 1; } if (x < W - 1 && walk[c + 1] && d[c + 1] < 0) { d[c + 1] = v; own[c + 1] = o; q[qt++] = c + 1; } if (c >= W && walk[c - W] && d[c - W] < 0) { d[c - W] = v; own[c - W] = o; q[qt++] = c - W; } if (c + W < N && walk[c + W] && d[c + W] < 0) { d[c + W] = v; own[c + W] = o; q[qt++] = c + W; } }
  return { d, own };
}
/* loops from lead look-ups: roomLead(i) -> {lead (m), m, reach, entry}; sampD(run, i) -> {d (m) | null, m, reach} */
const MINOR_TYPES = ["מעבר", "כניסה", "שירותים", "חדר רחצה", "חדר ארונות", "מזווה", "מחסן", "חדר שירות", "אחר"];
/* loops from lead look-ups: roomLead(i) -> {lead (m), m, reach, entry}; sampD(run, i) -> {d (m) | null, m, reach}.
   The manifold has a fixed number of ports. The Bypass takes its ports first (normally two loops that surround the house),
   and the rooms share what is left: a large room is cut into loops under the target length, short loops of small neighbouring
   rooms are joined into one loop, and when the ports still do not suffice, more neighbours are joined up to the length limit. */
function evalCore(ctx, floor, set, roomLead, sampD, opt) {
  opt = opt || {}; const loops = [], bandW = (set.offset + 12.5) / 100, cmU = ctx.resCm / ctx.res; let viol = 0, warn = 0, transit = 0;
  ctx.runs.forEach((run, ri) => {
    if (run.off) return; const S = run.samples, n = S.length, D = i => sampD(ri, i), dd = i => { const v = D(i).d; return v == null ? 50 : v; }; let reach = false; for (let i = 0; i < n && !reach; i++) reach = D(i).reach;
    let i0 = 0, best = Infinity; for (let i = 0; i < n; i++) { const v = dd(i); if (v < best) { best = v; i0 = i; } }
    const step = (a, b) => Math.hypot(S[a].x - S[b].x, S[a].y - S[b].y) * cmU / 100, plen = p => { let L = 0; for (let j = 1; j < p.length; j++) L += step(p[j], p[j - 1]); return L; }; let parts = [];
    if (run.closed) {   // once around the house, starting and ending beside the manifold: the loops leave it in both directions and meet on the far side
      const ord = []; for (let i = i0; i < n; i++) ord.push(i); for (let i = 1; i <= i0; i++) ord.push(i); const cum = [0]; for (let j = 1; j < ord.length; j++) cum.push(cum[j - 1] + step(ord[j], ord[j - 1])); const L = cum[cum.length - 1];
      let k = L >= 30 ? Math.max(2, set.bypassN || 2) : 1; while (k < 12 && 2 * (dd(i0) + L / k) > set.limit) k++;
      let p0 = 0; for (let j = 1; j <= k; j++) { let p1 = j === k ? ord.length - 1 : cum.findIndex(v => v >= L * j / k); if (p1 <= p0) p1 = Math.min(ord.length - 1, p0 + 1); parts.push(ord.slice(p0, p1 + 1)); p0 = p1; }
    } else {   // an open stretch of wall: loops leave from the point nearest the manifold, in both directions
      if (S[i0].s < 2) i0 = 0; else if (run.len - S[i0].s < 2) i0 = n - 1;
      const arc = (i, j) => Math.abs(S[j].s - S[i].s), cost = (i, j) => 2 * (Math.min(dd(i), dd(j)) + arc(i, j));
      const side = idx => { const m = idx.length; if (m < 2) return []; let ps = [], pa = 0; while (pa < m - 1) { let pb = pa + 1; while (pb + 1 < m && cost(idx[pa], idx[pb + 1]) <= set.limit) pb++; ps.push([pa, pb]); pa = pb; }
        if (ps.length > 1) { const k = ps.length, tot = arc(idx[0], idx[m - 1]), even = []; let p0 = 0; for (let j = 1; j <= k; j++) { let p1 = j === k ? m - 1 : idx.findIndex(q => arc(idx[0], q) >= tot * j / k); if (p1 <= p0) p1 = Math.min(m - 1, p0 + 1); even.push([p0, p1]); p0 = p1; }
          const worst = q => Math.max.apply(null, q.map(p => cost(idx[p[0]], idx[p[1]]))); if (even.every(p => p[1] > p[0]) && worst(even) <= Math.max(set.limit, worst(ps))) ps = even; }
        return ps.map(p => idx.slice(p[0], p[1] + 1)); };
      const up = [], down = []; for (let i = i0; i < n; i++) up.push(i); for (let i = i0; i >= 0; i--) down.push(i); parts = side(up).concat(side(down));
    }
    parts.forEach((p, k) => { if (dd(p[0]) > dd(p[p.length - 1])) p = p.slice().reverse(); const lead = dd(p[0]), seg = plen(p), len = 2 * (lead + seg), De = D(p[0]);
      loops.push({ kind: "bypass", run: ri, part: k + 1, path: p, n: 1, len, lead, seg, entry: S[p[0]].c, m: De.m < 0 ? 0 : De.m, unreachable: !reach });
      if (len > set.limit) viol++; else if (len > set.target) warn++; transit += 2 * lead; });
  });
  const nByp = loops.length, info = [];
  floor.rooms.forEach((r, i) => { if (!r.heated || ctx.areaPipe[i] <= 0.05 || (opt.skip && opt.skip.includes(i))) return; const L = roomLead(i); if (opt.leadM && opt.leadM[i] != null) L.lead = opt.leadM[i]; info.push({ i, sp: (r.sp || set.spacing) / 100, area: Math.max(0, ctx.areaPipe[i] - ctx.band[i] * bandW - (opt.through ? opt.through[i] * 2 * (set.transit || set.spacing) / 100 : 0)), L, minor: MINOR_TYPES.includes(r.type) }); });
  const mk = lim => info.map(o => { const field = o.area / o.sp, fix = floor.rooms[o.i].nfix, n = fix ? Math.max(1, fix) : Math.max(1, Math.ceil(field / Math.max(5, lim - 2 * o.L.lead)) + ((opt.bump && opt.bump[o.i]) || 0)); return { rooms: [o.i], field, lead: o.L.lead, n, L: o.L, minor: o.minor, link: 0 }; });
  const glen = g => g.field / g.n + 2 * g.lead + 2 * g.link, ports = gs => nByp + gs.reduce((s, g) => s + g.n, 0), budget = (set.maxPorts || 12) * Math.max(1, opt.manifolds || 1);
  const gap = (a, b) => { let best = Infinity; for (const i of a.rooms) for (const j of b.rooms) { const d = ctx.adj && ctx.adj[i] ? ctx.adj[i].get(j) : null; if (d != null && d < best) best = d; } return best; };
  const solo = new Set(opt.noMerge || []); floor.rooms.forEach((r, i) => { if (r.solo || r.nfix) solo.add(i); }); const free = g => g.n === 1 && !g.rooms.some(i => solo.has(i));
  const mergeOnce = (gs, lim, ok) => { let best = null; for (let a = 0; a < gs.length; a++) { if (!free(gs[a])) continue; for (let b = a + 1; b < gs.length; b++) { if (!free(gs[b]) || gs[a].L.m !== gs[b].L.m || !ok(gs[a], gs[b])) continue; const d = gap(gs[a], gs[b]); if (!isFinite(d)) continue;
        const link = d * ctx.resCm / 100 + 1.5, len = gs[a].field + gs[b].field + 2 * Math.max(gs[a].lead, gs[b].lead) + 2 * (gs[a].link + gs[b].link + link); if (len <= lim && (!best || len < best.len)) best = { a, b, len, link }; } }
    if (!best) return false; const A = gs[best.a], B = gs[best.b], first = A.lead <= B.lead ? A : B, second = first === A ? B : A; first.rooms = first.rooms.concat(second.rooms); first.field += second.field; first.link += second.link + best.link; first.lead = Math.max(first.lead, second.lead); first.minor = first.minor && second.minor; gs.splice(gs.indexOf(second), 1); return true; };
  const tidy = gs => { if (opt.merge !== false) while (mergeOnce(gs, set.target, (a, b) => a.minor && b.minor)) { } };
  let gs = mk(set.target); tidy(gs);
  // More loops than ports: the loops are let grow past the target, five metres at a time and no further than the limit, until they fit
  // the manifold. If they do not fit even at the limit, the fewest loops are kept; the shortage is reported and a second manifold solves it.
  let stretched = 0;
  if (ports(gs) > budget) { for (let t = set.target + 5; ; t += 5) { const lim = Math.min(t, set.limit), g2 = mk(lim); tidy(g2); if (opt.merge !== false) while (ports(g2) > budget && mergeOnce(g2, lim, () => true)) { } gs = g2; stretched = lim; if (ports(g2) <= budget || lim >= set.limit) break; } }
  for (const g of gs) { const len = glen(g), l2 = 2 * g.lead; loops.push({ kind: "room", room: g.rooms[0], rooms: g.rooms, name: g.rooms.map(i => floor.rooms[i].name).join(" + "), n: g.n, len, lead: g.lead, field: g.field, entry: g.L.entry, m: g.L.m, unreachable: !g.L.reach });
    if (len > set.limit) viol += g.n; else if (len > set.target) warn += g.n; transit += g.n * l2; }
  const stretchedTo = stretched;
  const lens = loops.map(l => l.len), portsBy = []; let nPorts = 0; loops.forEach(l => { portsBy[l.m] = (portsBy[l.m] || 0) + l.n; nPorts += l.n; });
  return { loops, viol, warn, ports: nPorts, portsBy, nByp, budget, stretchedTo, over: Math.max(0, nPorts - budget), transit, max: lens.length ? Math.max.apply(null, lens) : 0, min: lens.length ? Math.min.apply(null, lens) : 0, total: loops.reduce((s, l) => s + l.n * l.len, 0) };
}
/* per-source look-up tables from one distance field */
function leadTable(ctx, floor, d, own, cells) {
  const R = floor.rooms.length, m = ctx.resCm / 100, W = ctx.W, dmin = new Int32Array(R).fill(-1), entry = new Int32Array(R).fill(-1), emin = new Int32Array(R).fill(-1), eown = new Int8Array(R);
  const est = c => { let best = Infinity, bi = 0; cells.forEach((c0, i) => { if (c0 < 0) return; const e = 1.3 * (Math.abs((c % W) - (c0 % W)) + Math.abs(((c / W) | 0) - ((c0 / W) | 0))); if (e < best) { best = e; bi = i; } }); return [Math.round(best), bi]; };
  for (let c = 0; c < ctx.N; c++) { if (!ctx.pipe[c]) continue; const ri = ctx.roomAt[c] - 1; if (d[c] >= 0) { if (dmin[ri] < 0 || d[c] < dmin[ri]) { dmin[ri] = d[c]; entry[ri] = c; } } else if (dmin[ri] < 0) { const e = est(c); if (emin[ri] < 0 || e[0] < emin[ri]) { emin[ri] = e[0]; eown[ri] = e[1]; } } }
  const room = i => dmin[i] >= 0 ? { lead: dmin[i] * m, m: Math.max(0, own[entry[i]]), reach: true, entry: entry[i] } : { lead: Math.max(0, emin[i]) * m, m: eown[i], reach: false, entry: -1 };
  const samp = (ri, i) => { const c = ctx.runs[ri].samples[i].c; if (c < 0) return { d: null, m: 0, reach: false }; if (d[c] >= 0) return { d: d[c] * m, m: Math.max(0, own[c]), reach: true }; const e = est(c); return { d: e[0] * m, m: e[1], reach: false }; };
  return { room, samp };
}
/* loops for one or more manifolds at the given cells */
function evalManifold(ctx, floor, set, cells, keepDist, adj) {
  if (!Array.isArray(cells)) cells = [cells];
  const f = distField2(ctx, cells), t = leadTable(ctx, floor, f.d, f.own, cells), nm = cells.filter(c => c >= 0).length, W = ctx.W, N = ctx.N, m = ctx.resCm / 100;
  const o = Object.assign({ manifolds: nm }, adj || {}); let res = evalCore(ctx, floor, set, t.room, t.samp, o);
  // pipes on their way to other rooms take floor area from the rooms they cross, so those rooms need less pipe of their own
  const through = new Float64Array(floor.rooms.length); for (const l of res.loops) { if (l.kind !== "room" || l.entry < 0) continue; const own = new Set(l.rooms); let c = l.entry, guard = 0;
    while (f.d[c] > 0 && guard++ < N) { const v = f.d[c] - 1, x = c % W; let nx = -1; if (x > 0 && f.d[c - 1] === v) nx = c - 1; else if (x < W - 1 && f.d[c + 1] === v) nx = c + 1; else if (c >= W && f.d[c - W] === v) nx = c - W; else if (c + W < N && f.d[c + W] === v) nx = c + W; if (nx < 0) break; c = nx; const ri = ctx.roomAt[c] - 1; if (ri >= 0 && !own.has(ri)) through[ri] += l.n * m; } }
  res = evalCore(ctx, floor, set, t.room, t.samp, Object.assign({}, o, { through: o.throughM || through }));
  if (keepDist) res.dist = f.d; return res;
}
/* rank manifold positions; when one manifold needs more circuits than allowed, also rank pairs */
function rankManifolds(ctx, floor, set, cm, srcPt, forcePairs, nAlt) {
  if (!ctx.cands.length) return { singles: [], pairs: [], need: 0 };
  let srcCell = -1, srcOff = 0;
  if (srcPt) { const gx = (srcPt[0] - ctx.ox) / ctx.res, gy = (srcPt[1] - ctx.oy) / ctx.res; let bd = Infinity; for (let c = 0; c < ctx.N; c++) { if (!ctx.walk[c] || !ctx.roomAt[c]) continue; const dd = Math.abs((c % ctx.W) + 0.5 - gx) + Math.abs(((c / ctx.W) | 0) + 0.5 - gy); if (dd < bd) { bd = dd; srcCell = c; } } srcOff = isFinite(bd) ? bd : 0; }
  const dsrc = srcCell >= 0 ? distField(ctx, srcCell) : null, R = floor.rooms.length, nS = ctx.runs.map(r => r.samples.length);
  // cache leads per candidate so that pairs can be scored without another flood
  const tab = ctx.cands.map(cd => { const f = distField2(ctx, [cd.c]), t = leadTable(ctx, floor, f.d, f.own, [cd.c]); const rooms = []; for (let i = 0; i < R; i++) rooms.push(t.room(i)); const samp = ctx.runs.map((r, ri) => r.samples.map((p, i) => t.samp(ri, i)));
    return { cd, rooms, samp, src: dsrc ? (dsrc[cd.c] >= 0 ? (dsrc[cd.c] + srcOff) * ctx.resCm / 100 : 1e3) : null }; });
  const norm = arr => { const lo = Math.min.apply(null, arr), hi = Math.max.apply(null, arr); return arr.map(v => hi > lo ? (v - lo) / (hi - lo) : 0); };
  const wL = set.wLen, wH = set.wHid, wS = dsrc ? set.wSrc : 0, ws = (wL + wH + wS) || 1, maxP = set.maxPorts || 12;
  const score = list => { const nT = norm(list.map(v => v.e.transit)), nP = norm(list.map(v => v.e.ports)), nSp = norm(list.map(v => v.e.max - v.e.min)), nSrc = dsrc ? norm(list.map(v => v.src)) : null;
    list.forEach((v, i) => { v.over = v.e.portsBy.reduce((s, p) => s + Math.max(0, (p || 0) - maxP), 0); v.tight = v.mans.some((m, k) => m.free < combLen(Math.min(maxP, v.e.portsBy[k] || 2)));
      v.lenScore = 1 - (0.5 * nT[i] + 0.3 * nP[i] + 0.2 * nSp[i]); v.score = (wL * v.lenScore + wH * v.hidden + wS * (nSrc ? 1 - nSrc[i] : 0)) / ws - 10 * v.e.viol - 0.05 * v.e.warn - 0.6 * v.over - (v.tight ? 6 : 0) - 0.4 * v.e.loops.reduce((s, l) => s + (l.unreachable ? l.n : 0), 0); }); list.sort((a, b) => b.score - a.score); };
  const fit = (cd, ports) => { const L = combLen(Math.min(maxP, ports || 2)) / cm; let t = cd.dir === "v" ? cd.y : cd.x; if (cd.hi - cd.lo >= L) t = Math.min(cd.hi - L / 2, Math.max(cd.lo + L / 2, t)); return cd.dir === "v" ? [cd.x, t] : [t, cd.y]; };
  const pack = v => ({ mans: v.mans.map((cd, k) => { const p = fit(cd, v.e.portsBy[k]); return { x: p[0], y: p[1], room: cd.room, hidden: cd.hidden, dir: cd.dir }; }), hidden: v.hidden, src: v.src, score: v.score, ports: v.e.ports, portsBy: v.e.portsBy.map(p => p || 0), max: v.e.max, transit: v.e.transit, viol: v.e.viol, warn: v.e.warn, over: v.over, tight: v.tight });
  const minD = 250 / cm, far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) >= minD;
  const singles = tab.map(t => ({ mans: [t.cd], hidden: t.cd.hidden, src: t.src, e: evalCore(ctx, floor, set, i => Object.assign({}, t.rooms[i], { m: 0 }), (ri, i) => Object.assign({}, t.samp[ri][i], { m: 0 }), { manifolds: 1 }) }));
  score(singles); const outS = []; for (const v of singles) { if (outS.every(o => far(o.mans[0], v.mans[0]))) outS.push(v); if (outS.length === (nAlt || 3)) break; }
  const need = singles.length ? Math.min.apply(null, singles.map(v => v.e.ports)) : 0; let outP = [];
  if (forcePairs) {
    let idx = tab.map((t, i) => i); if (idx.length > 70) { const st = Math.ceil(idx.length / 70); idx = idx.filter((v, i) => i % st === 0); }
    const pairs = [];
    for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) { const A = tab[idx[a]], B2 = tab[idx[b]]; if (Math.hypot(A.cd.x - B2.cd.x, A.cd.y - B2.cd.y) < 300 / cm) continue;
      const rl = i => { const p = A.rooms[i], q = B2.rooms[i], useA = (p.reach === q.reach) ? p.lead <= q.lead : p.reach; return Object.assign({}, useA ? p : q, { m: useA ? 0 : 1 }); };
      const sd = (ri, i) => { const p = A.samp[ri][i], q = B2.samp[ri][i]; if (p.d == null) return Object.assign({}, q, { m: 1 }); if (q.d == null) return Object.assign({}, p, { m: 0 }); const useA = (p.reach === q.reach) ? p.d <= q.d : p.reach; return Object.assign({}, useA ? p : q, { m: useA ? 0 : 1 }); };
      const e = evalCore(ctx, floor, set, rl, sd, { manifolds: 2 }); if (!(e.portsBy[0] > 0) || !(e.portsBy[1] > 0)) continue;
      pairs.push({ mans: [A.cd, B2.cd], hidden: (A.cd.hidden + B2.cd.hidden) / 2, src: dsrc ? A.src + B2.src : null, e }); }
    if (pairs.length) { score(pairs); for (const v of pairs) { if (outP.every(o => !((!far(o.mans[0], v.mans[0]) && !far(o.mans[1], v.mans[1])) || (!far(o.mans[0], v.mans[1]) && !far(o.mans[1], v.mans[0]))))) outP.push(v); if (outP.length === 3) break; } }
  }
  return { singles: outS.map(pack), pairs: outP.map(pack), need };
}
/* walk back along a distance field from a cell to the manifold → world polyline */
function pathTo(ctx, d, c) {
  const { W, N, ox, oy, res } = ctx, pts = []; if (c < 0 || d[c] < 0) return pts; let guard = 0, dir = 0;
  const P = k => [ox + ((k % W) + 0.5) * res, oy + (((k / W) | 0) + 0.5) * res]; pts.push(P(c));
  while (d[c] > 0 && guard++ < N) { const v = d[c] - 1; let n = -1, nd = 0; const tryN = (k, dd) => { if (n < 0 && k >= 0 && k < N && d[k] === v) { n = k; nd = dd; } };
    if (dir === 1) tryN(c - 1, 1); else if (dir === 2) tryN(c + 1, 2); else if (dir === 3) tryN(c - W, 3); else if (dir === 4) tryN(c + W, 4);
    if ((c % W) > 0) tryN(c - 1, 1); if ((c % W) < W - 1) tryN(c + 1, 2); tryN(c - W, 3); tryN(c + W, 4); if (n < 0) break; if (nd !== dir) { if (dir) pts.push(P(c)); dir = nd; } c = n; }
  pts.push(P(c)); return pts;
}


/* ===== stage 3 (first version): a counter-flow spiral for every room loop ===== */
/* follow nested rings inward from one corner of the outermost ring; returns the open path and how many rings it used */
function cornerChain(rings, i0, p2) {
  const path = []; let used = 0, bi = i0;
  for (let j = 0; j < rings.length; j++) { const R = rings[j], m = R.length;
    if (j > 0) { const tgt = path.tgt; let bd = Infinity; bi = -1; for (let i = 0; i < m; i++) { const a = R[(i + m - 1) % m], b = R[i], c = R[(i + 1) % m]; if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) continue; const d = Math.hypot(b[0] - tgt[0], b[1] - tgt[1]); if (d < bd) { bd = d; bi = i; } } if (bi < 0 || bd > p2 * 0.75) break; }
    const v0 = R[bi], last = R[(bi + m - 1) % m], Ll = Math.hypot(v0[0] - last[0], v0[1] - last[1]); for (let i = 0; i < m; i++) path.push(R[(bi + i) % m]); used = j + 1;
    if (Ll <= p2 * 1.01) break;
    const ux = (v0[0] - last[0]) / Ll, uy = (v0[1] - last[1]) / Ll, Lp = [v0[0] - p2 * ux, v0[1] - p2 * uy]; path.push(Lp);
    const nx = R[(bi + 1) % m], L1 = Math.hypot(nx[0] - v0[0], nx[1] - v0[1]) || 1; path.tgt = [Lp[0] + p2 * (nx[0] - v0[0]) / L1, Lp[1] + p2 * (nx[1] - v0[1]) / L1]; }
  path.used = used; return path;
}
/* outward corners of the outermost ring, each with the depth a spiral started there would reach */
function ringCorners(rings, p2) {
  const R = rings[0], m = R.length, out = [];
  for (let i = 0; i < m; i++) { const a = R[(i + m - 1) % m], b = R[i], c = R[(i + 1) % m]; if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) continue; out.push({ i, pt: b, used: cornerChain(rings, i, p2).used }); }
  return out;
}
function spiralFrom(rings, E, p2, follow) {   // start at the corner nearest to where the pipes arrive, unless a corner a little further lets the spiral reach clearly deeper. follow: simply the corner nearest E
  if (!rings.length) { const e = []; e.used = 0; return e; } const cs = ringCorners(rings, p2); if (!cs.length) { const e = []; e.used = 0; return e; }
  const best = Math.max.apply(null, cs.map(c => c.used)); let pick = cs[0], bs = Infinity;
  for (const c of cs) { const s = Math.hypot(c.pt[0] - E[0], c.pt[1] - E[1]) + (follow ? 0 : (best - c.used) * 4 * p2); if (s < bs) { bs = s; pick = c; } }
  return cornerChain(rings, pick.i, p2);
}
function polyLen(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
/* what each room loop has to cover: one or more areas in a chain. A room with n loops is cut into n parts of equal area along its
   long side; a loop shared by small rooms gets the rooms one after another, nearest first */
function roomStrips(ctx, floor, set, ev) {
  const { W, H, N, resCm } = ctx, out = [], bandC = ctx.runs.some(r => !r.off) ? ctx.kb + 2 : 0, pitch = ri => Math.max(2, Math.round((floor.rooms[ri].sp || set.spacing) / resCm));
  const inLine = c => !ctx.Dr || !ctx.ringClosed.has(ctx.ringLab[c]) || ctx.Dr[c] > 2;   // 10 cm inside the cleaned Bypass line, where there is one
  const cellsOf = ri => { const cells = []; for (let c = 0; c < N; c++) if (ctx.pipe[c] && ctx.roomAt[c] === ri + 1 && ctx.Dc[c] > bandC && inLine(c)) cells.push(c); return cells; };
  const nearest = cells => { let b = Infinity; if (ev.dist) for (const c of cells) if (ev.dist[c] >= 0 && ev.dist[c] < b) b = ev.dist[c]; return b; };
  ev.loops.forEach((l, li) => { if (l.kind !== "room") return; const rooms = l.rooms || [l.room];
    if (rooms.length > 1 || l.n === 1) { const segs = rooms.map(ri => ({ room: ri, p: pitch(ri), cells: cellsOf(ri) })).filter(s => s.cells.length); segs.sort((a, b) => nearest(a.cells) - nearest(b.cells)); if (segs.length) out.push({ loop: li, room: segs[0].room, part: 1, m: l.m, p: segs[0].p, cells: segs[0].cells, segs }); return; }
    const ri = rooms[0], cells = cellsOf(ri); if (!cells.length) return; let x0 = W, y0 = H, x1 = -1, y1 = -1; for (const c of cells) { const x = c % W, y = (c / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const horiz = (x1 - x0) >= (y1 - y0), span = horiz ? x1 - x0 + 1 : y1 - y0 + 1, cnt = new Int32Array(span); for (const c of cells) cnt[horiz ? (c % W) - x0 : ((c / W) | 0) - y0]++;
    const cuts = [0]; let acc = 0, k = 1; for (let i = 0; i < span; i++) { acc += cnt[i]; if (k < l.n && acc >= cells.length * k / l.n) { cuts.push(i + 1); k++; } } while (cuts.length < l.n) cuts.push(span); cuts.push(span);
    for (let s = 0; s < l.n; s++) { const lo = cuts[s], hi = cuts[s + 1]; if (hi <= lo) continue; const part = cells.filter(c => { const v = horiz ? (c % W) - x0 : ((c / W) | 0) - y0; return v >= lo && v < hi; }); if (part.length) out.push({ loop: li, room: ri, part: s + 1, m: l.m, p: pitch(ri), cells: part, segs: [{ room: ri, p: pitch(ri), cells: part }] }); }
  });
  return out;
}
/* nested pipe lanes of a set of cells: the outline of the area shrunk by 10 cm, then by one spacing more each time */
function ringsOfCells(ctx, cells, p, near) {
  const { W, ox, oy, res } = ctx, h0 = ctx.edgeC || 2; if (!cells.length) return null; let bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1;
  for (const c of cells) { const x = c % W, y = (c / W) | 0; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  const w = bx1 - bx0 + 3, h = by1 - by0 + 3, M = new Uint8Array(w * h); for (const c of cells) M[(((c / W) | 0) - by0 + 1) * w + ((c % W) - bx0 + 1)] = 1;
  const cc = components(w, h, c => M[c] === 1); if (!cc.comps.length) return null; cc.comps.sort((a, b) => b.cnt - a.cnt); let keep = cc.comps[0].id, kept = cc.comps[0].cnt;
  if (near && cc.comps.length > 1) { const gx = (near[0] - ox) / res - bx0 + 1, gy = (near[1] - oy) / res - by0 + 1, dmin = {}; for (let c = 0; c < w * h; c++) { const id = cc.lab[c]; if (!id) continue; const d = Math.abs((c % w) + 0.5 - gx) + Math.abs(((c / w) | 0) + 0.5 - gy); if (dmin[id] == null || d < dmin[id]) dmin[id] = d; }
    let best = null; for (const q of cc.comps) if (q.cnt >= 0.35 * cc.comps[0].cnt && (best == null || dmin[q.id] < dmin[best.id])) best = q; if (best) { keep = best.id; kept = best.cnt; } }   // of the larger free pieces, the one nearest to where the pipes arrive
  const outM = new Uint8Array(w * h); for (let c = 0; c < w * h; c++) outM[c] = cc.lab[c] === keep ? 0 : 1;
  const D = dtCheb(outM, w, h), toW = g => [ox + (g[0] + bx0 - 1) * res, oy + (g[1] + by0 - 1) * res], rings = []; let pl = null, pid = 0;
  for (let q = 0; q < 300; q++) { const t = h0 + q * p, rc = components(w, h, c => D[c] > t); if (!rc.comps.length) break; const cand = pl ? rc.comps.filter(c0 => { for (let c = 0; c < w * h; c++) if (rc.lab[c] === c0.id) return pl[c] === pid; return false; }) : rc.comps; if (!cand.length) break; cand.sort((a, b) => b.cnt - a.cnt);
    const polyR = traceOutline(rc.lab, w, h, cand[0]); if (!polyR || polyR.length < 4) break; const poly = deburr(polyR, 6, 50, 3); if (poly.length < 4) break; let pts = poly.map(toW), ar = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; ar += a[0] * b[1] - b[0] * a[1]; } if (ar < 0) pts.reverse(); rings.push(pts); pl = rc.lab; pid = cand[0].id; }
  return rings.length ? { rings, covered: kept } : null;
}
/* a counter-flow spiral inside a set of cells; E is where the pipes arrive */
function spiralInCells(ctx, cells, p, E) {
  const rr = ringsOfCells(ctx, cells, p, E); if (!rr) return null; const rings = rr.rings, p2 = 2 * p * ctx.res, ev = rings.filter((v, i) => i % 2 === 0), od = rings.filter((v, i) => i % 2 === 1);
  let sup = spiralFrom(ev, E || rings[0][0], p2); if (!sup.length) return null; let ret = od.length ? spiralFrom(od, sup[0], p2, true) : [];
  if (od.length) { const K = Math.min(sup.used, (ret.used || 0) + 1); if (K < sup.used) sup = spiralFrom(ev.slice(0, K), E || rings[0][0], p2); if ((ret.used || 0) > K) ret = spiralFrom(od.slice(0, K), sup[0], p2, true); }   // both pipes stop at neighbouring lanes, so the turn in the middle is short
  return { sup, ret: ret.slice().reverse(), covered: rr.covered, total: cells.length };
}
/* a serpentine (back-and-forth) loop inside a set of cells, as one pipe: it enters at the corner nearest to where the pipes arrive, runs along
   one edge to the far side, comes back in parallel lanes one spacing apart, and ends beside the point where it entered.
   Lanes run along the short side of the area, and their number is even, so that the pipe finishes where it began. */
function serpInCells(ctx, cells, p, E, lanesVert) {   // lanesVert: true or false forces the direction of the lanes (for a pocket: along the pipe it hangs on)
  const { W, ox, oy, res } = ctx; if (!cells.length) return null; let bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1;
  for (const c of cells) { const x = c % W, y = (c / W) | 0; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  const w = bx1 - bx0 + 3, h = by1 - by0 + 3, M = new Uint8Array(w * h); for (const c of cells) M[(((c / W) | 0) - by0 + 1) * w + ((c % W) - bx0 + 1)] = 1;
  const cc = components(w, h, c => M[c] === 1); if (!cc.comps.length) return null; cc.comps.sort((a, b) => b.cnt - a.cnt); let keep = cc.comps[0];
  if (E && cc.comps.length > 1) { const gx = (E[0] - ox) / res - bx0 + 1, gy = (E[1] - oy) / res - by0 + 1, dmin = {}; for (let c = 0; c < w * h; c++) { const id = cc.lab[c]; if (!id) continue; const d = Math.abs((c % w) + 0.5 - gx) + Math.abs(((c / w) | 0) + 0.5 - gy); if (dmin[id] == null || d < dmin[id]) dmin[id] = d; } for (const q of cc.comps) if (q.cnt >= 0.35 * cc.comps[0].cnt && dmin[q.id] < dmin[keep.id]) keep = q; }
  let kx0 = w, ky0 = h, kx1 = -1, ky1 = -1; for (let c = 0; c < w * h; c++) if (cc.lab[c] === keep.id) { const x = c % w, y = (c / w) | 0; if (x < kx0) kx0 = x; if (x > kx1) kx1 = x; if (y < ky0) ky0 = y; if (y > ky1) ky1 = y; }
  const kw = kx1 - kx0 + 1, kh = ky1 - ky0 + 1, vert = lanesVert == null ? kw >= kh : !!lanesVert, NU = vert ? kw : kh, NV = vert ? kh : kw, inset = ctx.edgeC || 2;
  const ex = E ? (E[0] - ox) / res - bx0 + 1 - kx0 : 0, ey = E ? (E[1] - oy) / res - by0 + 1 - ky0 : 0, flipU = (vert ? ex : ey) > NU / 2, flipV = (vert ? ey : ex) > NV / 2;
  const xy = (u, v) => { const uu = flipU ? NU - 1 - u : u, vv = flipV ? NV - 1 - v : v; return vert ? [uu + kx0, vv + ky0] : [vv + kx0, uu + ky0]; }, inn = (u, v) => { if (u < 0 || v < 0 || u >= NU || v >= NV) return false; const q = xy(u, v); return cc.lab[q[1] * w + q[0]] === keep.id; };
  let us = []; for (let u = inset; u <= NU - 1 - inset; u += p) us.push(u); if (us.length < 2) return null;
  const pickRuns = list => { const L = []; let ref = null; for (const u of list) { const rs = []; let s = -1; for (let v = 0; v <= NV; v++) { const on = v < NV && inn(u, v); if (on && s < 0) s = v; if (!on && s >= 0) { rs.push([s, v - 1]); s = -1; } }
      let best = null; for (const r of rs) { const sc = ref ? Math.min(r[1], ref[1]) - Math.max(r[0], ref[0]) : r[1] - r[0]; if (!best || sc > best.sc) best = { r, sc }; } if (!best || best.r[1] - best.r[0] - 2 * inset < 2 * p) { L.push(null); continue; } ref = best.r; L.push({ u, a: best.r[0] + inset, b: best.r[1] - inset }); } return L; };
  let L = pickRuns(us); let bs = 0, bl = 0, cs = 0; for (let k = 0; k <= L.length; k++) { if (k < L.length && L[k]) continue; if (k - cs > bl) { bl = k - cs; bs = cs; } cs = k + 1; } L = L.slice(bs, bs + bl); if (L.length < 2) return null;
  if (L.length % 2 === 1) { const spare = p + ((NU - 1 - inset) - us[us.length - 1]), sh = Math.floor(spare / 2); if (L.length >= 3 && bl === us.length && sh > 0) { L = pickRuns(us.slice(0, -1).map(u => u + sh)); if (L.some(q => !q)) L = L.filter(q => q); } if (L.length % 2 === 1) L.pop(); if (L.length < 2) return null; }
  { // lane ends in one clean line: a few lanes that reach a little further than their neighbours (into a door or window recess) are cut level with them
    const m3 = Math.max(2, Math.ceil(50 / p)), DD3 = 8; for (let k = 0; k < L.length; k++) { const lb = L[Math.max(0, k - m3)], rb = L[Math.min(L.length - 1, k + m3)], top = Math.max(lb.b, rb.b), bot = Math.min(lb.a, rb.a); if (L[k].b > top && L[k].b - top <= DD3) L[k].nb = top; if (L[k].a < bot && bot - L[k].a <= DD3) L[k].na = bot; }
    for (const q of L) { if (q.nb != null) q.b = q.nb; if (q.na != null) q.a = q.na; } }
  const n = L.length, pts = [], push = (u, v) => { const q = xy(u, v), wq = [ox + (q[0] + bx0 - 1 + 0.5) * res, oy + (q[1] + by0 - 1 + 0.5) * res], l = pts[pts.length - 1]; if (!l || Math.hypot(wq[0] - l[0], wq[1] - l[1]) > 1e-9) pts.push(wq); };
  for (let k = 0; k < n; k++) { push(L[k].u, L[k].a); if (k + 1 < n) { if (L[k + 1].a > L[k].a) push(L[k].u, L[k + 1].a); else push(L[k + 1].u, L[k].a); } }   // along the edge to the far lane
  let up = true; for (let k = n - 1; k >= 0; k--) { const lo = L[k].a + p, hi = L[k].b; if (up) { const t = k > 0 ? Math.min(hi, L[k - 1].b) : hi; push(L[k].u, t); if (k > 0) push(L[k - 1].u, t); } else { const t = k > 0 ? Math.max(lo, L[k - 1].a + p) : lo; push(L[k].u, t); if (k > 0) push(L[k - 1].u, t); } up = !up; }
  return { pts, covered: keep.cnt, total: cells.length };
}
/* corners where the spiral of a set of cells would best start (world coordinates) */
function startCorners(ctx, cells, p) {
  const rr = ringsOfCells(ctx, cells, p); if (!rr) return []; const ev = rr.rings.filter((v, i) => i % 2 === 0), cs = ringCorners(ev, 2 * p * ctx.res); if (!cs.length) return [];
  const best = Math.max.apply(null, cs.map(c => c.used)); return cs.filter(c => c.used >= best).map(c => c.pt);
}
/* cheapest path on the cell grid with a preference for running a fixed distance from walls and from pipes already laid, and a price on every turn */
function routePath(ctx, starts, isTarget, stepCost) {
  const { W, H, N } = ctx, R = 1024, TURN = 60, dlt = [-1, 1, -W, W]; let wk = ctx._rp; if (!wk || wk.n !== N) { wk = ctx._rp = { n: N, dist: new Int32Array(N * 4), prev: new Int32Array(N * 4), done: new Uint8Array(N * 4), buckets: [] }; for (let i = 0; i < R; i++) wk.buckets.push([]); }
  const dist = wk.dist, prev = wk.prev, done = wk.done, buckets = wk.buckets; dist.fill(-1); prev.fill(-1); done.fill(0); for (let i = 0; i < R; i++) buckets[i].length = 0; let count = 0, cur = 0;
  for (const c of starts) if (c >= 0) for (let d = 0; d < 4; d++) { dist[c * 4 + d] = 0; buckets[0].push(c * 4 + d); count++; }
  let goal = -1;
  while (count > 0 && goal < 0) { const bk = buckets[cur % R]; if (!bk.length) { cur++; continue; } const s = bk.pop(); count--; if (done[s] || dist[s] !== cur) continue; done[s] = 1; const c = (s / 4) | 0, d = s & 3;
    if (isTarget[c]) { goal = s; break; } const x = c % W;
    for (let nd = 0; nd < 4; nd++) { if ((nd === 0 && x === 0) || (nd === 1 && x === W - 1)) continue; const n = c + dlt[nd]; if (n < 0 || n >= N) continue; const sc = stepCost[n]; if (!sc) continue;
      const v = cur + sc + (nd !== d && dist[s] > 0 ? TURN : 0), ns = n * 4 + nd; if (dist[ns] < 0 || v < dist[ns]) { dist[ns] = v; prev[ns] = s; buckets[v % R].push(ns); count++; } } }
  if (goal < 0) return null; const cells = []; for (let s = goal; s >= 0; s = prev[s]) { const c = (s / 4) | 0; if (!cells.length || cells[cells.length - 1] !== c) cells.push(c); } return cells.reverse();
}
/* all cheapest paths from one start, with a price on turns: returns the cost and the predecessor of every (cell, heading) state */
function routeTree(ctx, starts, stepCost, stopAt) {   // starts: [cell, heading, cost to begin with], or { n, cells, costs, extra } for many cells with every heading; stopAt: cells to stop at (the first one reached is the cheapest)
  const { W, N } = ctx, R = 1024, TURN = 100, dlt = [-1, 1, -W, W]; let wk = ctx._rt; if (!wk || wk.n !== N) { wk = ctx._rt = { n: N, dist: new Int32Array(N * 4), prev: new Int32Array(N * 4), done: new Uint8Array(N * 4), buckets: [] }; for (let i = 0; i < R; i++) wk.buckets.push([]); }   // a turn costs as much as two metres of pipe: routes run straight past small steps in a wall
  const dist = wk.dist, prev = wk.prev, done = wk.done, buckets = wk.buckets; dist.fill(-1); prev.fill(-1); done.fill(0); for (let i = 0; i < R; i++) buckets[i].length = 0;
  // the start states, cheapest first: sC cell, sH heading (-1: all four), sV cost
  let sC, sH, sV, sn = 0;
  if (Array.isArray(starts)) { const s2 = starts.slice().sort((p, q) => (p[2] || 0) - (q[2] || 0)); sn = s2.length; sC = new Int32Array(sn); sH = new Int8Array(sn); sV = new Int32Array(sn); s2.forEach((s, i) => { sC[i] = s[0]; sH[i] = s[1]; sV[i] = s[2] || 0; }); }
  else { const n = starts.n, cs = starts.costs, cl = starts.cells, ex = starts.extra || []; let mx = 0; for (let i = 0; i < n; i++) if (cs[i] > mx) mx = cs[i]; for (const s of ex) if ((s[2] || 0) > mx) mx = s[2] || 0; const cnt = new Int32Array(mx + 2); for (let i = 0; i < n; i++) cnt[cs[i] + 1]++; for (const s of ex) cnt[(s[2] || 0) + 1]++; for (let i = 1; i <= mx + 1; i++) cnt[i] += cnt[i - 1];
    sn = n + ex.length; sC = new Int32Array(sn); sH = new Int8Array(sn); sV = new Int32Array(sn); for (let i = 0; i < n; i++) { const k = cnt[cs[i]]++; sC[k] = cl[i]; sH[k] = -1; sV[k] = cs[i]; } for (const s of ex) { const k = cnt[s[2] || 0]++; sC[k] = s[0]; sH[k] = s[1]; sV[k] = s[2] || 0; } }
  let count = 0, cur = 0, pi = 0;
  const put = (k, v) => { if (dist[k] >= 0 && dist[k] <= v) return; dist[k] = v; prev[k] = -1; buckets[v % R].push(k); count++; };
  const feed = () => { while (pi < sn && sV[pi] < cur + R - 520) { const v = Math.max(sV[pi], cur), c = sC[pi], h = sH[pi]; pi++; if (h >= 0) put(c * 4 + h, v); else { put(c * 4, v); put(c * 4 + 1, v); put(c * 4 + 2, v); put(c * 4 + 3, v); } } };   // start states come in when the search reaches their cost
  feed(); let goal = -1;
  while (count > 0 || pi < sn) { if (!count) { cur = Math.max(cur, sV[pi]); feed(); continue; } const bk = buckets[cur % R]; if (!bk.length) { cur++; feed(); continue; } const s = bk.pop(); count--; if (done[s] || dist[s] !== cur) continue; done[s] = 1; const c = (s / 4) | 0, d = s & 3, x = c % W; if (stopAt && stopAt[c]) { goal = s; break; }
    for (let nd = 0; nd < 4; nd++) { if ((nd ^ 1) === d) continue; if ((nd === 0 && x === 0) || (nd === 1 && x === W - 1)) continue; const n = c + dlt[nd]; if (n < 0 || n >= N) continue; const sc = stepCost[n]; if (!sc) continue;
      const v = cur + sc + (nd !== d ? TURN : 0), ns = n * 4 + nd; if (dist[ns] < 0 || v < dist[ns]) { dist[ns] = v; prev[ns] = s; buckets[v % R].push(ns); count++; } } }
  return { dist, prev, goal };
}
/* a line parallel to a path, at its own signed distance at every point (left of the direction of travel is positive).
   Where the line would fold back on itself on the inside of a corner, the points that overshoot are dropped. */
function offsetPath(P, D) {
  const n = P.length; if (n < 2) return P.map(q => [q[0], q[1]]); const dir = []; for (let i = 0; i < n - 1; i++) { const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]) || 1; dir.push([(P[i + 1][0] - P[i][0]) / L, (P[i + 1][1] - P[i][1]) / L]); }
  const pts = [], corner = [];
  for (let i = 0; i < n; i++) { const u1 = dir[Math.max(0, i - 1)], u2 = dir[Math.min(n - 2, i)], n1 = [-u1[1], u1[0]], n2 = [-u2[1], u2[0]], den = 1 + n1[0] * n2[0] + n1[1] * n2[1], k = 1 / Math.max(0.3, den);
    pts.push([P[i][0] + D[i] * (n1[0] + n2[0]) * k, P[i][1] + D[i] * (n1[1] + n2[1]) * k]); corner.push(i === 0 || i === n - 1 || Math.abs(u1[0] * u2[1] - u1[1] * u2[0]) > 1e-6); }
  const out = [], oc = [];
  for (let i = 0; i < n; i++) { const q = pts[i];
    if (corner[i] && i > 0) { const u = dir[i - 1]; while (out.length > 1 && !oc[oc.length - 1] && (out[out.length - 1][0] - q[0]) * u[0] + (out[out.length - 1][1] - q[1]) * u[1] > -1e-9) { out.pop(); oc.pop(); } }
    if (!corner[i] && out.length) { const u = dir[i - 1], l = out[out.length - 1]; if ((q[0] - l[0]) * u[0] + (q[1] - l[1]) * u[1] <= 1e-9) continue; }
    out.push(q); oc.push(corner[i]); }
  return out;
}
/* a line parallel to a path of straight stretches, with its own signed distance on every stretch (left of travel is positive).
   Each corner of the result is where the two shifted stretches meet, so straight stays straight and corners stay square.
   A stretch that would run backwards (an inside corner tighter than the distance) is dropped. */
function offsetStretches(V, O) {
  const n = V.length; if (n < 2) return V.map(q => [q[0], q[1]]); const dir = [], nr = []; for (let k = 0; k < n - 1; k++) { const dx = V[k + 1][0] - V[k][0], dy = V[k + 1][1] - V[k][1], L = Math.hypot(dx, dy) || 1; dir.push([dx / L, dy / L]); nr.push([-dy / L, dx / L]); }
  const line = k => ({ p: [V[k][0] + nr[k][0] * O[k], V[k][1] + nr[k][1] * O[k]], d: dir[k] }), meet = (A, B) => { const cr = A.d[0] * B.d[1] - A.d[1] * B.d[0]; if (Math.abs(cr) < 1e-9) return null; const t = ((B.p[0] - A.p[0]) * B.d[1] - (B.p[1] - A.p[1]) * B.d[0]) / cr; return [A.p[0] + A.d[0] * t, A.p[1] + A.d[1] * t]; };
  let segs = []; for (let k = 0; k < n - 1; k++) segs.push(line(k));
  for (let guard = 0; guard < 2 * n; guard++) {   // drop stretches that come out reversed
    const pts = [segs[0].p]; for (let k = 1; k < segs.length; k++) pts.push(meet(segs[k - 1], segs[k]) || [segs[k].p[0], segs[k].p[1]]); const L = segs[segs.length - 1], e = V[n - 1], ne = nr[n - 2]; pts.push([e[0] + ne[0] * O[n - 2], e[1] + ne[1] * O[n - 2]]);
    let bad = -1; for (let k = 1; k < segs.length - 1 && bad < 0; k++) { const a = pts[k], b = pts[k + 1]; if ((b[0] - a[0]) * segs[k].d[0] + (b[1] - a[1]) * segs[k].d[1] < -1e-9 && meet(segs[k - 1], segs[k + 1])) bad = k; }
    if (bad < 0) return pts; segs.splice(bad, 1); }
  const pts = [segs[0].p]; for (let k = 1; k < segs.length; k++) pts.push(meet(segs[k - 1], segs[k]) || [segs[k].p[0], segs[k].p[1]]); const e = V[n - 1], ne = nr[n - 2]; pts.push([e[0] + ne[0] * O[n - 2], e[1] + ne[1] * O[n - 2]]); return pts;
}
/* Take the small jogs out of a closed outline made of straight stretches, so that pipes laid along it run in one clean line:
   a shallow bay that sticks outward (the recess of a window or a door) is cut off, and a small step is levelled.
   The line only ever moves toward the inside, never outward into a wall. D: deepest bay removed, Wmax: widest, STEP: largest step. */
function deburr(poly, D, Wmax, STEP) {
  let P = poly.map(q => [q[0], q[1]]); if (P.length < 6) return P; let ar = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; ar += a[0] * b[1] - b[0] * a[1]; } const flip = ar < 0; if (flip) P.reverse();   // inside on the left from here on
  const tidy = () => { for (let i = 0; i < P.length && P.length > 4;) { const n = P.length, a = P[(i + n - 1) % n], b = P[i], q = P[(i + 1) % n]; if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 1e-9 || Math.abs((b[0] - a[0]) * (q[1] - b[1]) - (b[1] - a[1]) * (q[0] - b[0])) < 1e-9) P.splice(i, 1); else i++; } };
  tidy();
  for (let guard = 0; guard < 600; guard++) { const n = P.length; if (n < 6) break; const ix = k => ((k % n) + n) % n, V = k => P[ix(k)], len = (a, b) => Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]), turn = k => { const a = V(k - 1), b = V(k), q = V(k + 1); return Math.sign((b[0] - a[0]) * (q[1] - b[1]) - (b[1] - a[1]) * (q[0] - b[0])); };   // +1 left, -1 right
    let done = false;
    for (let i = 0; i < n && !done; i++) {
      if (turn(i) < 0 && turn(i + 1) > 0 && turn(i + 2) > 0 && turn(i + 3) < 0) {   // a bay: out, along, back
        const v1 = V(i), v2 = V(i + 1), v3 = V(i + 2), v4 = V(i + 3), d1 = len(v1, v2), w = len(v2, v3), d3 = len(v3, v4);
        if (Math.min(d1, d3) <= D && w <= Wmax) { if (d1 >= d3) P[ix(i + 1)] = P[ix(i + 2)] = [v1[0] + (v3[0] - v2[0]), v1[1] + (v3[1] - v2[1])]; else P[ix(i + 1)] = P[ix(i + 2)] = [v4[0] - (v3[0] - v2[0]), v4[1] - (v3[1] - v2[1])]; done = true; } }
      if (!done && turn(i) * turn(i + 1) < 0) { const a = V(i), b = V(i + 1), s = len(a, b);   // a step: two opposite turns close together
        if (s <= STEP) { const dx = b[0] - a[0], dy = b[1] - a[1];
          if (turn(i) < 0) { const q = V(i + 2), r = V(i + 3), along = (r[0] - q[0]) * dx + (r[1] - q[1]) * dy; if (along >= 0 || len(q, r) > s + 1e-9) { P[ix(i + 2)] = [q[0] - dx, q[1] - dy]; P[ix(i + 1)] = [a[0], a[1]]; done = true; } }   // the stretch after the step lies further out: bring it in
          else { const q = V(i - 1), r = V(i - 2), along = (r[0] - q[0]) * dx + (r[1] - q[1]) * dy; if (along <= 0 || len(q, r) > s + 1e-9) { P[ix(i - 1)] = [q[0] + dx, q[1] + dy]; P[ix(i)] = [b[0], b[1]]; done = true; } } } } }
    if (!done) break; tidy(); }
  if (flip) P.reverse(); return P;
}
/* no slanted pieces: a piece that runs at an angle becomes two straight pieces with a square corner (it goes on in the direction it had, then turns) */
function squareUp(pl) {
  if (!pl || pl.length < 2) return pl || []; const out = [pl[0]], eps = 1e-6;
  for (let i = 1; i < pl.length; i++) { const a = out[out.length - 1], b = pl[i], dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]); if (dx > eps && dy > eps) { const p = out.length > 1 ? out[out.length - 2] : null, hz = p ? Math.abs(a[0] - p[0]) >= Math.abs(a[1] - p[1]) : dx >= dy; out.push(hz ? [b[0], a[1]] : [a[0], b[1]]); } out.push(b); }
  return out;
}
/* a path that stays in the 10 cm margin between the edge of a loop's area and its outermost lane */
function edgePath(ctx, free, from, to) {
  const { W, H, N, ox, oy, res } = ctx, inR = new Uint8Array(N), out = new Uint8Array(N).fill(1); for (const c of free) { inR[c] = 1; out[c] = 0; } const D = dtCheb(out, W, H), band = c => inR[c] && D[c] <= 2;
  const near = pt => { const gx = (pt[0] - ox) / res - 0.5, gy = (pt[1] - oy) / res - 0.5; let b = -1, bd = Infinity; for (const c of free) { if (D[c] > 2) continue; const d = Math.abs((c % W) - gx) + Math.abs(((c / W) | 0) - gy); if (d < bd) { bd = d; b = c; } } return b; };
  const s = near(from), t = near(to); if (s < 0 || t < 0) return null; if (s === t) return [];
  const prev = new Int32Array(N).fill(-2), q = [s]; prev[s] = -1; for (let h = 0; h < q.length; h++) { const c = q[h]; if (c === t) break; const x = c % W; for (const n of [c - 1, c + 1, c - W, c + W]) { if (n < 0 || n >= N || prev[n] !== -2 || !band(n)) continue; if ((n === c - 1 && x === 0) || (n === c + 1 && x === W - 1)) continue; prev[n] = c; q.push(n); } }
  if (prev[t] === -2) return null; const cells = []; for (let c = t; c >= 0; c = prev[c]) cells.push(c); cells.reverse();
  return openSimplify(cells.map(k => [ox + ((k % W) + 0.5) * res, oy + (((k / W) | 0) + 0.5) * res]));
}
/* Heated rooms that cannot be reached through an opening: for each, the thinnest place in a wall it shares with a room that can be
   reached, as a rectangle 90 cm long across that wall. The designer reviews these and keeps, moves or deletes them.
   start: the manifold's cell, or -1 to start from the largest group of connected rooms. Returns [{ room, to, pts }]. */
function suggestOpenings(ctx, floor, start) {
  const { W, H, N, walk, ox, oy, res, resCm } = ctx, grp = new Int32Array(N), sizes = [0]; let g = 0;
  for (let c0 = 0; c0 < N; c0++) { if (!walk[c0] || grp[c0]) continue; g++; let n = 0; const st = [c0]; grp[c0] = g; while (st.length) { const c = st.pop(), x = c % W; if (ctx.roomAt[c] > 0) n++; for (const k of [c - 1, c + 1, c - W, c + W]) { if (k < 0 || k >= N || grp[k] || !walk[k]) continue; if ((k === c - 1 && x === 0) || (k === c + 1 && x === W - 1)) continue; grp[k] = g; st.push(k); } } sizes.push(n); }
  let home = start >= 0 && grp[start] ? grp[start] : 0; if (!home) { for (let i = 1; i <= g; i++) if (!home || sizes[i] > sizes[home]) home = i; } if (!home) return [];
  const ok = new Uint8Array(g + 1); ok[home] = 1; const out = [], LIM = Math.round(60 / resCm), D = new Int16Array(N), from = new Int32Array(N), LEN = Math.round(90 / resCm);
  for (let round = 0; round < 40; round++) { let best = null;
    floor.rooms.forEach((r, ri) => { if (!r.heated) return; let gi = 0; for (let c = 0; c < N && !gi; c++) if (ctx.roomAt[c] === ri + 1 && walk[c]) gi = grp[c]; if (!gi || ok[gi]) return;
      // from this room's floor, through wall cells only, to the floor of a room that can be reached
      D.fill(-1); const q = []; for (let c = 0; c < N; c++) if (ctx.roomAt[c] === ri + 1 && walk[c]) { D[c] = 0; from[c] = -1; q.push(c); }
      for (let h = 0; h < q.length; h++) { const c = q[h], d = D[c]; if (d > LIM) break; const x = c % W; for (const k of [c - 1, c + 1, c - W, c + W]) { if (k < 0 || k >= N || D[k] >= 0) continue; if ((k === c - 1 && x === 0) || (k === c + 1 && x === W - 1)) continue;
          if (walk[k]) { if (ok[grp[k]] && ctx.roomAt[k] > 0 && d > 0 && (!best || d < best.d)) { let p = c; while (p >= 0 && D[p] > 0) p = from[p]; if (p >= 0) best = { d, ri, gi, to: ctx.roomAt[k] - 1, r0: p, n0: k }; } continue; }
          if (ctx.blocked[k]) continue; D[k] = d + 1; from[k] = c; q.push(k); } } });
    if (!best) break; const rx = best.r0 % W, ry = (best.r0 / W) | 0, nx = best.n0 % W, ny = (best.n0 / W) | 0, alongY = Math.abs(nx - rx) >= Math.abs(ny - ry);   // the pipes cross along x: the opening runs along y
    // how far along the wall this room and that room really face each other
    const inRoom = (x, y, room) => x >= 0 && y >= 0 && x < W && y < H && walk[y * W + x] && ctx.roomAt[y * W + x] === room + 1, faces = s => alongY ? inRoom(rx, ry + s, best.ri) && inRoom(nx, ny + s, best.to) : inRoom(rx + s, ry, best.ri) && inRoom(nx + s, ny, best.to);
    let lo = 0, hi = 0; while (lo > -LEN && faces(lo - 1)) lo--; while (hi < LEN && faces(hi + 1)) hi++;
    let s0 = -(LEN >> 1), s1 = s0 + LEN - 1; if (s0 < lo) { s1 += lo - s0; s0 = lo; } if (s1 > hi) { s0 -= s1 - hi; s1 = hi; } s0 = Math.max(s0, lo); s1 = Math.min(s1, hi); if (s1 - s0 < 5) { s0 = Math.min(s0, -3); s1 = Math.max(s1, 3); }   // 90 cm where the wall allows, never beyond the stretch the two rooms share
    const gx0 = alongY ? Math.min(rx, nx) : rx + s0, gx1 = alongY ? Math.max(rx, nx) : rx + s1, gy0 = alongY ? ry + s0 : Math.min(ry, ny), gy1 = alongY ? ry + s1 : Math.max(ry, ny);
    const x0 = ox + gx0 * res, x1 = ox + (gx1 + 1) * res, y0 = oy + gy0 * res, y1 = oy + (gy1 + 1) * res; out.push({ room: best.ri, to: best.to, cm: best.d * resCm, pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] }); ok[best.gi] = 1; }
  return out;
}
/* stage 3: lay every loop as one pipe run, without pipes crossing.
   From each manifold one tree of routes reaches all its loops. Loops that share a stretch of the tree run side by side as lanes,
   one spacing apart, in the order in which they later turn off: a loop that turns left sits left of one that goes on. So the lanes
   nest inside each other at every corner and never cross. At the manifold every loop has its own pair of ports. Room spirals fill
   what the lanes leave free. */
function routeAll(ctx, floor, set, ev, mans, cm) {
  set = Object.assign({}, set, { crossWalls: false });   // pipes pass walls only through openings and marked wall openings
  ctx.edgeC = Math.max(1, Math.round((set.edge || 10) / ctx.resCm));
  const { W, H, N, walk, ox, oy, res } = ctx, occ = new Uint8Array(N), strips = roomStrips(ctx, floor, set, ev), byp = {}, bypPath = {}, tags = {}, P = k => [ox + ((k % W) + 0.5) * res, oy + (((k / W) | 0) + 0.5) * res];
  const TP = Math.max(1, Math.round((set.transit || set.spacing) / ctx.resCm)), PPw = 2 * TP * res, NEAR = 1 / TP, dlt = [-1, 1, -W, W], serp = set.pattern !== "spiral";   // TP: cells between neighbouring transit pipes
  const markAt = (wx, wy, r) => { const x = Math.floor((wx - ox) / res), y = Math.floor((wy - oy) / res); for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && walk[yy * W + xx]) occ[yy * W + xx] = 1; } };
  const markLine = (pts, r) => { for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), st = Math.max(1, Math.ceil(L / (res * 0.5))); for (let s = 0; s <= st; s++) markAt(a[0] + (b[0] - a[0]) * s / st, a[1] + (b[1] - a[1]) * s / st, r); } };
  const obst = new Uint8Array(N); for (let c = 0; c < N; c++) obst[c] = walk[c] ? 0 : 1; const Dw = dtCheb(obst, W, H);
  const items = []; ev.loops.forEach((l, li) => { if (l.kind === "bypass") items.push({ kind: "bypass", loop: li, m: l.m }); });
  strips.forEach((s, si) => items.push({ kind: "room", strip: si, m: s.m }));
  const manInfo = [], through = new Float64Array(floor.rooms.length), leadOf = {}, mU = ctx.resCm / 100, who = new Int32Array(N);   // who: which loop's lane a marked cell belongs to (strip + 1; -1: Bypass)
  ev.loops.forEach(l => { if (l.kind !== "bypass") return; const sm = ctx.runs[l.run].samples; for (const k of l.path) if (sm[k].c >= 0) { const q = sm[k].c; markAt(ox + ((q % W) + 0.5) * res, oy + (((q / W) | 0) + 0.5) * res, 1); } });   // the Bypass lines along the walls are there first
  if (ctx.Dr) { const lim = ctx.kb + Math.round(40 / ctx.resCm) + 2; for (let c = 0; c < N; c++) if (walk[c] && ctx.Dr[c] === 0 && ctx.Dn[c] <= lim) occ[c] = 1; }   // the strip between the cleaned Bypass line and the wall, recesses included
  const obB = new Uint8Array(N); for (let c = 0; c < N; c++) obB[c] = (!walk[c] || occ[c]) ? 1 : 0; const Dwb = dtCheb(obB, W, H);   // distance to a wall or to the Bypass line beside it
  mans.forEach((mm, mi) => { const c0 = mm.c; if (c0 == null || c0 < 0) { manInfo.push(null); return; } const x = c0 % W, y = (c0 / W) | 0, horiz = mm.dir !== "v";
    const probe = s => { let n = 0; for (let k = 1; k <= 8; k++) { const xx = horiz ? x : x + s * k, yy = horiz ? y + s * k : y; if (xx < 0 || yy < 0 || xx >= W || yy >= H) break; if (walk[yy * W + xx]) n++; } return n; }, out = probe(1) >= probe(-1) ? 1 : -1;
    const DEPTH = 5;
    const sd = horiz ? (out > 0 ? 3 : 2) : (out > 0 ? 1 : 0), launch = [c0]; for (let j = 1; j <= DEPTH; j++) { const k = c0 + dlt[sd] * j; if (k < 0 || k >= N || !walk[k]) break; launch.push(k); } const s0 = launch[launch.length - 1];
    const mine = items.filter(it => it.m === mi || mans[it.m] == null || mans[it.m].c < 0); if (!mine.length) { manInfo.push(null); return; } for (const it of mine) it.m = mi; const mineAll = mine.slice();
    // the Bypass does not run across the front of its own manifold: the other loops leave through that gap
    const inFront = c => { if (c < 0) return false; const cx = c % W, cy = (c / W) | 0, lat = Math.abs(horiz ? cx - x : cy - y), fw = (horiz ? cy - y : cx - x) * out; return fw >= -1 && fw <= DEPTH + 1 && lat <= mine.length + 1; };
    { const firstAt = new Map();   // two Bypass loops that begin at the same point of the wall line: each starts a little further along its own way, so each has its own place to arrive
      for (const it of mine) { if (it.kind !== "bypass") continue; const l = ev.loops[it.loop], sm = ctx.runs[l.run].samples; let p = l.path.slice(); while (p.length > 2 && inFront(sm[p[0]].c)) p.shift(); while (p.length > 2 && inFront(sm[p[p.length - 1]].c)) p.pop(); const key = l.run + ":" + p[0]; firstAt.set(key, (firstAt.get(key) || 0) + 1); it.bp = p; it.bkey = key; }
      for (const it of mine) { if (it.kind !== "bypass") continue; const l = ev.loops[it.loop], sm = ctx.runs[l.run].samples; let p = it.bp; const okAt = k => sm[p[k]].c >= 0 && (!ev.dist || ev.dist[sm[p[k]].c] >= 0); if (firstAt.get(it.bkey) > 1 && p.length > 4 && okAt(1)) p = p.slice(1);   // only if the next point of the line can be reached from the manifold
        bypPath[it.loop] = p; it.targets = [sm[p[0]].c]; it.bsm = sm; } }
    for (const it of mine) if (it.kind === "room") it.targets = strips[it.strip].segs[0].cells;
    // rooms behind the manifold's own wall are fed straight through that wall, as a second bundle
    const back = [c0]; let b0 = -1; if (set.crossWalls === true) { let seenWall = false; for (let j = 1; j <= 14; j++) { const k = c0 - dlt[sd] * j; if (k < 0 || k >= N) break; back.push(k); if (!walk[k]) { if (ctx.blocked[k]) break; seenWall = true; continue; } if (seenWall) { b0 = k; break; } back.length = 1; break; } }
    // the routes form a tree that grows loop by loop, farthest first: a new route follows the tree for as long as it can (that is cheap),
    // then leaves it squarely (running beside the tree is dear). So loops share one trunk and branch off like the teeth of a comb.
    const HUG = Math.max(2, Math.round(TP / 2) + 2);   // cells between a wall (or the Bypass beside it) and the first pair of transit pipes
    const along = set.lanes !== "mid";   // true: the designer's way, loops stacked inward from the Bypass along the walls; false: bundles down the middle of the space
    const base = wc => { const cost = new Uint16Array(N); for (let c = 0; c < N; c++) { const d = Dwb[c]; cost[c] = walk[c] ? 10 + (along ? (d < HUG ? (HUG - d) * 10 : Math.round(Math.min(d - HUG, 6) * 1.5)) : Math.max(0, 6 - Dw[c]) * 6) : (ctx.blocked[c] || !(ctx.Dr && ctx.Dr[c] > 0 ? true : ctx.Dc[c] > ctx.kb) ? 0 : wc); } return cost; };
    const b90 = base(set.crossWalls === true ? 90 : 0), b250 = base(250), onT = new Uint8Array(N), notT = new Uint8Array(N).fill(1), cost = new Uint16Array(N), BAND = 10; let Dt = null;
    const starts = [[s0, sd, 0]]; if (b0 >= 0) starts.push([b0, sd ^ 1, 60]);
    const far = it => { let b = 0; for (const c of it.targets) if (c >= 0) { const d = Math.abs((c % W) - x) + Math.abs(((c / W) | 0) - y); if (d > b) b = d; break; } return b; };
    const stopM = new Uint8Array(N), bestPath = (tr, targets) => { let bs = -1, bd = Infinity; if (tr.goal >= 0) bs = tr.goal; else for (const c of targets) { if (c < 0) continue; for (let d = 0; d < 4; d++) { const v = tr.dist[c * 4 + d]; if (v >= 0 && v < bd) { bd = v; bs = c * 4 + d; } } } if (bs < 0) return null; const cells = []; for (let s = bs; s >= 0; s = tr.prev[s]) { const c = (s / 4) | 0; if (!cells.length || cells[cells.length - 1] !== c) cells.push(c); } return cells.reverse(); };
    const par = new Int32Array(N).fill(-2), tcost = new Int32Array(N), treeCells = [], nearT = new Uint8Array(N), tCells = new Int32Array(N), tCosts = new Int32Array(N); let treeN = 0;   // par: the cell before this one on the way from the manifold (-1 at a root)
    for (const it of mine.slice().sort((a, b) => far(b) - far(a))) { let p = null;
      for (const bc of [b90]) { let src; if (!treeN) src = starts.slice(); else src = { n: treeN, cells: tCells, costs: tCosts, extra: starts.filter(s => par[s[0]] === -2) };
        for (let c = 0; c < N; c++) { const v = bc[c]; cost[c] = !v ? 0 : onT[c] ? 0 : (nearT[c] ? v + 25 : v); }   // the tree itself is closed: a route may start from any point of it, but may not cross it or come back to it
        for (const q of it.targets) if (q >= 0) stopM[q] = 1; const off = bestPath(routeTree(ctx, src, cost, stopM), it.targets); for (const q of it.targets) if (q >= 0) stopM[q] = 0; if (off) { const pre = []; for (let q = par[off[0]]; q >= 0; q = par[q]) pre.push(q); p = pre.reverse().concat(off); if (bc === b250 && it.kind === "room") strips[it.strip].wall = true; break; } }
      const isBack = !!p && b0 >= 0 && p[0] === b0; it.back = isBack; it.cells = p ? (isBack ? back.slice(0, -1) : launch.slice(0, -1)).concat(p) : launch.slice(); it.ok = !!p;
      if (p) { for (let j = 0; j < p.length; j++) { const q = p[j]; if (par[q] === -2) { par[q] = j ? p[j - 1] : -1; tcost[q] = j ? tcost[p[j - 1]] + 7 : (isBack ? 60 : 0); treeCells.push(q); tCells[treeN] = q; tCosts[treeN] = tcost[q]; treeN++; onT[q] = 1; notT[q] = 0; const qx = q % W, qy = (q / W) | 0; for (let dy = -BAND; dy <= BAND; dy++) { const yy = qy + dy; if (yy < 0 || yy >= H) continue; for (let dx = -BAND; dx <= BAND; dx++) { const xx = qx + dx; if (xx >= 0 && xx < W) nearT[yy * W + xx] = 1; } } } } } }
    // a loop whose room cannot be reached without breaking through a wall gets no pipes from the manifold: it is reported, not drawn through the wall
    const dead = mine.filter(it => !it.ok); for (const it of dead) { mine.splice(mine.indexOf(it), 1); if (it.kind === "room") { const s = strips[it.strip]; s.noRoute = true; s.noWay = true; s.leads = [[]]; s.pipes = [null]; } else { byp[it.loop] = { lead: [], pa: [], pb: [] }; } }
    // left-to-right order of the lanes, by walking the tree of routes: at every fork the routes that turn left come first, then loops
    // that end there with their area on the left, then the route that goes straight on, loops ending there with their area on the
    // right, and last the routes that turn right. In this order no lane has to cross another.
    const vec = s => s === 1 ? [1, 0] : s === -1 ? [-1, 0] : s === W ? [0, 1] : [0, -1], turn = (u, v) => u[0] * v[1] - u[1] * v[0];
    for (const it of mine) if (it.kind === "room") { const cs = strips[it.strip].segs[0].cells; let sx = 0, sy = 0; for (const c of cs) { sx += c % W; sy += (c / W) | 0; } it.aim = [ox + (sx / cs.length + 0.5) * res, oy + (sy / cs.length + 0.5) * res]; }
    const walkTree = (list, i, inc, out2) => {   // list: loops whose routes are identical up to index i - 1
      const ends = list.filter(it => it.cells.length <= i), kids = new Map(); for (const it of list) if (it.cells.length > i) { const k = it.cells[i]; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(it); }
      const here = list[0].cells[i - 1], e = P(here), side = it => { const tg = it.aim || e; return turn(inc, [tg[0] - e[0], tg[1] - e[1]]) >= 0 ? 1 : -1; };
      const groups = [...kids.entries()].map(([k, g]) => ({ g, k, t: turn(inc, vec(k - here)), d: vec(k - here) })).sort((p, q) => q.t - p.t);
      for (const gr of groups) if (gr.t > 0) walkTree(gr.g, i + 1, gr.d, out2);
      for (const it of ends) if (side(it) > 0) out2.push(it);
      for (const gr of groups) if (gr.t === 0) walkTree(gr.g, i + 1, gr.d, out2);
      for (const it of ends) if (side(it) <= 0) out2.push(it);
      for (const gr of groups) if (gr.t < 0) walkTree(gr.g, i + 1, gr.d, out2); };
    const ordF = [], ordB = [], fw = mine.filter(q => !q.back), bw = mine.filter(q => q.back); if (fw.length) walkTree(fw, 1, vec(dlt[sd]), ordF); if (bw.length) walkTree(bw, 1, vec(-dlt[sd]), ordB);
    const nF = ordF.length, nB = ordB.length, n = Math.max(nF, nB); mine.length = 0; ordF.forEach((it, k) => { it.rank = k; it.d = ((nF - 1) / 2 - k) * PPw; mine.push(it); }); ordB.forEach((it, k) => { it.rank = nF + k; it.d = ((nB - 1) / 2 - k) * PPw; mine.push(it); });
    // every stretch of the tree carries its own bundle. The lanes of a bundle sit around the middle of that stretch: when loops turn off,
    // the rest slide over gently, and a loop that is left alone ends up on its own route. Where the way is narrow the lanes move closer
    // together, down to a third of their pitch; at the manifold they start at port pitch.
    const lo = new Float32Array(N).fill(1e9), hi = new Float32Array(N).fill(-1e9); for (const it of mine) for (const c of it.cells) { if (it.d < lo[c]) lo[c] = it.d; if (it.d > hi[c]) hi[c] = it.d; }
    const sc = new Float32Array(N).fill(1), onTree = []; for (let c = 0; c < N; c++) if (hi[c] >= lo[c]) { onTree.push(c); const half = (hi[c] - lo[c]) / 2 + 0.5 * TP * res; sc[c] = Math.max(NEAR, Math.min(1, (Dwb[c] * res - 0.5 * TP * res) / half)); }
    const sm2 = new Float32Array(N).fill(1); for (const c of onTree) { let v = sc[c]; const cx = c % W, cy = (c / W) | 0; for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const xx = cx + dx, yy = cy + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { const k = yy * W + xx; if (hi[k] >= lo[k] && sc[k] < v) v = sc[k]; } } sm2[c] = v; }
    const ramp0 = L0 => a => a <= L0 ? NEAR : a >= L0 + 14 * res ? 1 : NEAR + (1 - NEAR) * (a - L0) / (14 * res), rampF = ramp0((launch.length - 1) * res), rampB = ramp0((back.length - 1) * res), SLIDE = 0.07 * PPw;
    // Each loop now has a guide: its place in the bundle. The pipes are laid along the guides one loop after another, on the 5 cm grid,
    // and a cell that a loop has taken is closed to all later loops. So two loops cannot cross: where a guide would cross a pipe
    // that is already there, the later loop goes round it.
    let nf = 0, nb = 0; const pre = mans.filter(q => q && q.c >= 0).length > 1 ? String.fromCharCode(65 + mi) + "-" : "", lat = sd === 2 || sd === 3 ? (sd === 3 ? -1 : 1) : (sd === 1 ? W : -W);   // one step to the left of the way out
    const LANE = 2, launchOf = new Int32Array(N), gdt = new Uint8Array(N), isT = new Uint8Array(N), portOf = it => { const m = it.back ? nB : nF, r = it.back ? it.rank - nF : it.rank, off = Math.round(((m - 1) / 2 - r) * LANE) * (it.back ? -1 : 1); return off; };
    const colOf = (it, off) => { const cells = [], line = it.back ? back : launch; for (const k of line) { const q = k + lat * off; cells.push(q >= 0 && q < N ? q : -1); } return cells; };
    for (const it of mine) { it.lz = mine.indexOf(it) + 1; it.col = colOf(it, portOf(it)); if (it.col.some(q => q < 0 || (!it.back && !walk[q]))) it.col = (it.back ? back : launch).slice(); }
    { const span = Math.round((n - 1) / 2 * LANE) + 1; for (const line of [launch, back]) { if (line === back && b0 < 0) continue; for (const k of line) for (let s = -span; s <= span; s++) { const q = k + lat * s; if (q >= 0 && q < N && !launchOf[q]) launchOf[q] = -1; } } for (const it of mine) for (const q of it.col) launchOf[q] = it.lz; }
    const order = mine.slice().sort((p, q) => (p.back ? 1 : 0) - (q.back ? 1 : 0) || p.rank - q.rank);
    if (set.laneMode !== "grid") {   // as on the pin panels: only straight runs and square corners
      // The designer's way of laying loops: the Bypass runs along the outside walls; the loop that goes farthest lies next to it, one
      // spacing in; the next loop lies next to that one, and so on. So on every stretch the bundle is stacked inward from the wall it
      // runs along, and a loop keeps its place until it turns off into its room. At the manifold the pipes leave 5 cm apart.
      const PORT = 2 * res, side = (q, nx, ny) => { for (let s = 1; s <= HUG + 3; s++) { const x = (q % W) + nx * s, y = ((q / W) | 0) + ny * s; if (x < 0 || y < 0 || x >= W || y >= H) return s; const k = y * W + x; if (!walk[k] || occ[k]) return s; } return 0; };
      for (const it of order) { const cl0 = it.cells, ci = [0]; for (let j = 1; j < cl0.length - 1; j++) if ((cl0[j] - cl0[j - 1]) !== (cl0[j + 1] - cl0[j])) ci.push(j); if (cl0.length > 1) ci.push(cl0.length - 1);
        const m = it.back ? nB : nF, r = it.back ? it.rank - nF : it.rank; it.ci = ci; it.V0 = ci.map(j => P(cl0[j])); it.O0 = []; it.G0 = [];
        for (let k = 0; k < ci.length - 1; k++) { if (!k) { it.O0.push(((m - 1) / 2 - r) * PORT); it.G0.push(res); continue; }
          const q0 = cl0[ci[k]], q = cl0[Math.min(cl0.length - 1, ci[k] + 1)], st = q - q0, ux = st === 1 ? 1 : st === -1 ? -1 : 0, uy = st === W ? 1 : st === -W ? -1 : 0, wl = side(q, -uy, ux), wr = side(q, uy, -ux);   // wall on the left / on the right of this stretch, in cells (0: none near)
          const anchor = !along ? (lo[q] + hi[q]) / 2 : wr && (!wl || wr <= wl - 2) ? lo[q] : wl && (!wr || wl <= wr - 2) ? hi[q] : (lo[q] + hi[q]) / 2; it.O0.push(it.d - anchor); it.G0.push(it.kind === "bypass" ? res : TP * res); } }
      // Loops that leave one straight run by turning the same way must turn one after another: the one nearest the turn side first,
      // each of the others at least one pair spacing further along. Otherwise a later loop would cut across one that has not turned yet.
      const maxK = order.reduce((m2, it) => Math.max(m2, it.O0.length), 0);
      for (let k = 1; k < maxK; k++) { const lines = new Map();
        for (const it of order) { if (it.O0.length <= k) continue; const a = it.V0[k - 1], b = it.V0[k], c2 = it.V0[k + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, Lw = Math.hypot(c2[0] - b[0], c2[1] - b[1]) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, s = -((c2[1] - b[1]) / Lw) * ux + ((c2[0] - b[0]) / Lw) * uy;   // -1: turns left, +1: right
          if (Math.abs(s) < 0.5) continue; const sp = s < 0 ? -1 : 1; it.rev = it.rev || [];
          // A sideways step (two opposite turns) can come out the other way round for a loop whose new place lies on the other side of where it
          // runs now: then the stretch between the two turns is travelled backwards, and both turns are mirrored for that loop.
          if (it.O0.length > k + 1) { const d3 = it.V0[k + 2], Lv = Math.hypot(d3[0] - c2[0], d3[1] - c2[1]) || 1, wx = (c2[0] - b[0]) / Lw, wy = (c2[1] - b[1]) / Lw, t2 = wx * ((d3[1] - c2[1]) / Lv) - wy * ((d3[0] - c2[0]) / Lv); it.rev[k] = Math.abs(t2) > 0.5 && Lw - t2 * it.O0[k + 1] + sp * it.O0[k - 1] < 0; }
          const back1 = !!it.rev[k - 1], dirS = back1 ? -1 : 1, se = sp * (it.rev[k] ? -1 : 1) * dirS;   // dirS: -1 when the run it turns off is itself travelled backwards
          const key = (it.back ? "b" : "f") + it.cells[it.ci[k - 1]] + ":" + Math.round(ux) + "," + Math.round(uy) + ":" + (se < 0 ? "L" : "R") + dirS; if (!lines.has(key)) lines.set(key, []); lines.get(key).push({ it, s: sp, se, dirS, L, nat: dirS * (L + sp * it.O0[k]), lat: dirS * it.O0[k - 1] }); }
        for (const evs of lines.values()) { evs.sort((p, q) => evs[0].se < 0 ? q.lat - p.lat : p.lat - q.lat); let prev = -Infinity;
          for (const ev of evs) { let st = Math.max(ev.nat, prev + PPw); if (k === 1 && ev.dirS > 0) st = Math.max(st, 1.5 * res + ev.it.G0[1] / 2); ev.it.O0[k] = ev.s * (ev.dirS * st - ev.L); prev = st; } } }
      // ---- Lay the lanes on the 5 cm pin grid, one loop after another, the way they are laid on the panels. A cell that a loop has taken,
      // and the cells touching it, are closed to every other loop: so two loops can never cross or lie on top of each other.
      // Each loop follows its guide (its place in the bundle); where that place is not free, it runs beside what is already there.
      for (const it of order) it.guide = it.V0.length > 1 ? offsetStretches(it.V0, it.O0) : it.V0;
      const cellOfP = q => { const gx = Math.floor((q[0] - ox) / res), gy = Math.floor((q[1] - oy) / res); return gx < 0 || gy < 0 || gx >= W || gy >= H ? -1 : gy * W + gx; };
      const rasterLine = (pts, fn) => { for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b2 = pts[i], L = Math.hypot(b2[0] - a[0], b2[1] - a[1]), st = Math.max(1, Math.ceil(L / (res * 0.5))); for (let s = 0; s <= st; s++) { const q = cellOfP([a[0] + (b2[0] - a[0]) * s / st, a[1] + (b2[1] - a[1]) * s / st]); if (q >= 0) fn(q); } } };
      const openFront = new Uint8Array(N); for (const it of order) if (it.guide.length > 1) rasterLine(it.guide.slice(0, 2), q => { const qx = q % W, qy = (q / W) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = qx + dx, yy = qy + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) openFront[yy * W + xx] = 1; } });   // the way out of the manifold stays open through the Bypass strip
      const laid = new Int16Array(N), shut = new Int16Array(N), gm = new Uint8Array(N), cst = new Uint16Array(N), tg = new Uint8Array(N), RC = 12, keep = new Int16Array(N);
      // Straight out of the manifold: every loop has its own column for the first 15 cm, and nothing else may pass in front of the ports.
      for (const grpB of [false, true]) { let x0 = W, y0 = H, x1 = -1, y1 = -1; const cols = [];
        for (const it of order) { if (!!it.back !== grpB || it.guide.length < 2) continue; const col = []; rasterLine(it.guide.slice(0, 2), q => { if (col[col.length - 1] !== q) col.push(q); }); col.length = Math.min(col.length, 4); cols.push([order.indexOf(it) + 1, col]); for (const q of col) { const qx = q % W, qy = (q / W) | 0; if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy; } }
        if (x1 < 0) continue; const lx = (x1 - x0) >= (y1 - y0) ? 1 : 0, ly = 1 - lx;   // the comb itself: the columns and the cells between and just beside them, no further out than the columns go
        for (let yy = Math.max(0, y0 - ly); yy <= Math.min(H - 1, y1 + ly); yy++) for (let xx = Math.max(0, x0 - lx); xx <= Math.min(W - 1, x1 + lx); xx++) keep[yy * W + xx] = -1;
        for (const [id, col] of cols) for (const q of col) keep[q] = id; }
      for (const it of order) if (it.guide.length > 1) { const id = order.indexOf(it) + 1; it.fs = []; rasterLine(it.guide.slice(0, 2), q => { if (it.fs.length >= 16 || it.fs[it.fs.length - 1] === q) return; if (keep[q] <= 0) keep[q] = id; if (keep[q] === id) it.fs.push(q); }); rasterLine(it.guide, q => { if (keep[q] === -1) keep[q] = id; }); }   // its first straight run, up to 80 cm, is its own
      const keep0 = keep.slice();   // the whole first straight run of every loop is its own: no other loop may cut across it
      const wallOK = new Int16Array(N), ringW = new Uint8Array(N); ev.loops.forEach((l, li) => { if (l.kind !== "bypass") return; const sm = ctx.runs[l.run].samples, pp = (bypPath[li] || l.path).map(k => [sm[k].x, sm[k].y]); rasterLine(pp, q => { if (!walk[q]) ringW[q] = 1; }); });   // the Bypass line where it passes over wall cells: not to be crossed there either
      const inHouse = q => ctx.Dr && ctx.Dr[q] > 0 ? true : ctx.Dc[q] > ctx.kb;   // inside the Bypass line (or, where there is none, inside the heated outline)
      const wkM = new Uint8Array(N); for (let q = 0; q < N; q++) wkM[q] = walk[q] ? 1 : 0; const Dwk = dtCheb(wkM, W, H);
      const layOne = (it, id, wide, gl) => { gl = gl || it.guide; if (gl.length < 2) return false; gm.fill(0); rasterLine(gl, q => { gm[q] = 1; if (!walk[q]) { const qx = q % W, qy = (q / W) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = qx + dx, yy = qy + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) wallOK[yy * W + xx] = id; } } }); const Dg = dtCheb(gm, W, H), start = cellOfP(it.guide[0]), end = cellOfP(gl[gl.length - 1]); if (start < 0 || end < 0) return false;
        const freeC = q => q >= 0 && (!shut[q] || shut[q] === id); tg.fill(0); let any = false;
        if (it.kind === "bypass") { const bp0 = bypPath[it.loop] || [], cand = wide ? bp0.slice(0, Math.min(6, Math.max(1, bp0.length - 3))).map(k => it.bsm[k].c) : it.targets; for (const q0 of cand) { if (q0 < 0) continue; const qx = q0 % W, qy = (q0 / W) | 0; for (const rad of [2, 4, 6]) { for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) { const xx = qx + dx, yy = qy + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const q = yy * W + xx; if (walk[q] && !occ[q] && freeC(q)) { tg[q] = 1; any = true; } } if (any) break; } } }   // the Bypass lane ends on free floor right beside the start of its line along the wall
        else { const ex = end % W, ey = (end / W) | 0, reg = strips[it.strip].segs[0].cells; for (const rad of [1, 4, 10, 1e9]) { for (const q of reg) if (freeC(q) && !occ[q] && Math.abs((q % W) - ex) <= rad && Math.abs(((q / W) | 0) - ey) <= rad) { tg[q] = 1; any = true; } if (any) break; } }
        if (!any) { if (it.kind === "room" && !strips[it.strip].segs[0].cells.some(q => !occ[q] && !shut[q])) it.covered = true; return false; }
        for (let q = 0; q < N; q++) { if ((shut[q] && shut[q] !== id) || (keep[q] && keep[q] !== id) || (keepD[q] && keepD[q] !== id && keep[q] !== id)) { cst[q] = 0; continue; } const dg = Dg[q]; if (!walk[q]) { cst[q] = ctx.blocked[q] || ringW[q] || !inHouse(q) ? 0 : wallOK[q] === id ? 12 : (set.crossWalls === true && Dwk[q] <= 6 ? 60 + Math.min(dg, 40) * 20 : 0); continue; }   // a wall is crossed where the guide crosses it; anywhere near the guide only if the designer allows every inner wall
          if (occ[q] && !openFront[q] && !tg[q]) { cst[q] = 0; continue; } if (!wide && dg > RC) { cst[q] = 0; continue; } cst[q] = 10 + (wide ? Math.min(dg, 50) * 6 : Math.min(dg, 40) * 20); }   // leaving the guide is dear: a loop does not take a short cut across the place of loops laid after it
        const path = routePath(ctx, [start], tg, cst); if (!path) return false; it.path = path;
        for (const q of path) { laid[q] = id; const qx = q % W, qy = (q / W) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = qx + dx, yy = qy + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && !shut[yy * W + xx]) shut[yy * W + xx] = id; } } return true; };
      const keepD = new Int16Array(N), buildKeepD = () => { keepD.fill(0); for (let q = 0; q < N; q++) { const kq = keep[q]; if (kq <= 0) continue; const qx = q % W, qy = (q / W) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = qx + dx, yy = qy + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const k2 = yy * W + xx; keepD[k2] = keepD[k2] && keepD[k2] !== kq ? -1 : kq; } } };
      // once a loop is laid (or has finally failed), the part of its reserved first run that it does not use is free for the others
      const release = (it, id) => { const used = new Set(it.path || []); let ch = false; (it.fs || []).forEach((q, j) => { if (j >= 4 && keep[q] === id && !used.has(q)) { keep[q] = 0; ch = true; } }); if (ch) buildKeepD(); };
      let ord2 = order.slice(), failed = [], lastF = null;
      for (let round = 0; round < 5; round++) { laid.fill(0); shut.fill(0); failed = []; for (const it of order) it.path = null; keep.set(keep0); buildKeepD();
        for (const it of ord2) { const id = order.indexOf(it) + 1; it.covered = false; if (layOne(it, id, false) || layOne(it, id, true)) { release(it, id); continue; } if (it.covered) { release(it, id); continue; }
          // the place in the bundle did not work out: follow the route of the tree itself, beside whatever is already laid there
          const g0 = it.guide[0], g1 = it.guide[1], L = Math.hypot(g1[0] - g0[0], g1[1] - g0[1]) || 1, stub = [g0[0] + (g1[0] - g0[0]) / L * Math.min(L, 3 * res), g0[1] + (g1[1] - g0[1]) / L * Math.min(L, 3 * res)];
          if (!layOne(it, id, true, squareUp([g0, stub].concat(it.V0.slice(1))))) failed.push(it); release(it, id); }
        const sigF = failed.map(q => order.indexOf(q)).sort().join(","); if (!failed.length || round === 4 || sigF === lastF) break; lastF = sigF; ord2 = failed.concat(ord2.filter(q => !failed.includes(q))); }   // a loop that found no free way is laid earlier in the next round
      // the two pipes of every loop: one transit spacing apart where there is room, closer where lanes are packed (at the manifold 5 cm)
      const oth = new Uint8Array(N);
      for (const it of order) { const id = order.indexOf(it) + 1, cl = it.path; it.gcells = cl || it.cells;
        if (!cl || !cl.length) { it.guide = []; it.gpa = []; it.gpb = []; it.failed = !it.covered; continue; }
        if (cl.length < 2) { it.guide = [P(cl[0])]; it.gpa = []; it.gpb = []; continue; }   // the loop's own area starts right at its port
        const Dn = q => { const qx = q % W, qy = (q / W) | 0; let best = 9; for (let dy = -5; dy <= 5; dy++) { const yy = qy + dy; if (yy < 0 || yy >= H) continue; for (let dx = -5; dx <= 5; dx++) { const xx = qx + dx; if (xx < 0 || xx >= W) continue; const o = laid[yy * W + xx]; if (o && o !== id) { const d = Math.max(Math.abs(dx), Math.abs(dy)); if (d < best) best = d; } } } return best; }, ci = [0];   /* Dn: cells to the nearest pipe of another loop */ for (let j = 1; j < cl.length - 1; j++) if ((cl[j] - cl[j - 1]) !== (cl[j + 1] - cl[j])) ci.push(j); ci.push(cl.length - 1);
        const V = ci.map(j => P(cl[j])), gmax = (it.kind === "bypass" ? 1 : TP) / 2, Hs = [];
        for (let k = 0; k < ci.length - 1; k++) { let h = gmax; for (let j = ci[k]; j <= ci[k + 1]; j++) { const q = cl[j]; h = Math.min(h, (Dn(q) - 1) / 2, walk[q] ? Math.max(0.5, Dw[q] - 1.5) : 0.5); } Hs.push(Math.max(0.5, h) * res); }
        it.guide = V; it.gpa = offsetStretches(V, Hs); it.gpb = offsetStretches(V, Hs.map(v => -v));
        if (it.kind === "bypass") { const bp0 = bypPath[it.loop] || [], e2 = V[V.length - 1]; let bk = 0, bd = Infinity; for (let k = 0; k < Math.min(6, Math.max(1, bp0.length - 3)); k++) { const sp = it.bsm[bp0[k]], d = Math.hypot(sp.x - e2[0], sp.y - e2[1]); if (d < bd) { bd = d; bk = k; } } if (bk) bypPath[it.loop] = bp0.slice(bk); }   // the line along the wall starts where the lane arrived
        const rad = Math.max(1, Math.round(TP / 2)); for (const q of cl) { const qx = q % W, qy = (q / W) | 0; for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) { const xx = qx + dx, yy = qy + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && walk[yy * W + xx]) { occ[yy * W + xx] = 1; if (!who[yy * W + xx]) who[yy * W + xx] = it.kind === "room" ? it.strip + 1 : -1; } } } } }
    for (const it of order.concat(mineAll.filter(q => !order.includes(q)))) { it.tag = pre + (it.kind === "bypass" ? "B" + (++nb) : "F" + (++nf)); if (!order.includes(it)) { if (it.kind === "room") strips[it.strip].tag = it.tag; else tags[it.loop] = it.tag; }
      if (set.laneMode !== "grid") continue;
      // guide: this loop's lane in the bundle, drawn on the grid
      const cl = it.cells, V = [], S = [], O = []; let arc = 0, e = 0;
      for (let j = 0; j < cl.length; j++) { if (j) arc += res; const mid0 = (lo[cl[j]] + hi[cl[j]]) / 2; e += Math.max(-SLIDE, Math.min(SLIDE, mid0 - e)); const corner = j === 0 || j === cl.length - 1 || (cl[j] - cl[j - 1]) !== (cl[j + 1] - cl[j]); if (corner || j % 3 === 0) { V.push(P(cl[j])); S.push(Math.min(sm2[cl[j]], (it.back ? rampB : rampF)(arc))); O.push(it.d - e); } }
      const gg = it.kind === "bypass" ? res : TP * res, guide = offsetPath(V, S.map((s, k) => O[k] * s)); it.guide = guide; it.gpa = offsetPath(V, S.map((s, k) => (O[k] + gg / 2) * s)); it.gpb = offsetPath(V, S.map((s, k) => (O[k] - gg / 2) * s)); it.gcells = cl;
      if (set.laneMode !== "grid") { for (let i = 1; i < guide.length; i++) { const a = guide[i - 1], b2 = guide[i], L = Math.hypot(b2[0] - a[0], b2[1] - a[1]), st = Math.max(1, Math.ceil(L / (res * 0.5))); for (let s = 0; s <= st; s++) markAt(a[0] + (b2[0] - a[0]) * s / st, a[1] + (b2[1] - a[1]) * s / st, 1); } continue; }
      gdt.fill(1); for (let i = 1; i < guide.length; i++) { const a = guide[i - 1], b2 = guide[i], L = Math.hypot(b2[0] - a[0], b2[1] - a[1]), st = Math.max(1, Math.ceil(L / (res * 0.5))); for (let s = 0; s <= st; s++) { const gx = Math.floor((a[0] + (b2[0] - a[0]) * s / st - ox) / res), gy = Math.floor((a[1] + (b2[1] - a[1]) * s / st - oy) / res); if (gx >= 0 && gy >= 0 && gx < W && gy < H) gdt[gy * W + gx] = 0; } }
      const Dg = dtCheb(gdt, W, H), Do = dtCheb(occ, W, H);
      // where to: the start corner of the area this loop will fill, or the Bypass line on the wall
      isT.fill(0); let any = false;
      if (it.kind === "room") { const s = strips[it.strip], free = s.segs[0].cells.filter(c => Do[c] > 2 && !launchOf[c]), ge = guide[guide.length - 1], gx = (ge[0] - ox) / res, gy = (ge[1] - oy) / res;   // arrive where the guide ends: at the near edge of the area this loop fills
        for (const rad of [6, 14, 1e9]) { for (const q of free) if (Math.abs((q % W) + 0.5 - gx) <= rad && Math.abs(((q / W) | 0) + 0.5 - gy) <= rad) { isT[q] = 1; any = true; } if (any) break; }
        if (!any) for (const q of s.segs[0].cells) if (!occ[q]) { isT[q] = 1; any = true; } }
      else for (const q of it.targets) if (q >= 0) { isT[q] = 1; any = true; }
      let cells = null; const start = it.col[0];
      for (const pass of [0, 1, 2]) {   // 0: through openings and allowed walls, never across a pipe; 1: through any wall; 2: across a pipe if there is no other way
        const wc = pass === 0 ? (set.crossWalls === true ? 90 : 0) : 250;
        for (let c2 = 0; c2 < N; c2++) { const lz = launchOf[c2]; if (lz) { cost[c2] = lz === it.lz ? 10 : 0; continue; } if (!walk[c2]) { cost[c2] = ctx.blocked[c2] ? 0 : wc; continue; } if (occ[c2]) { cost[c2] = pass === 2 ? 600 : 0; continue; }
          const dn = Do[c2], dw = Dw[c2]; cost[c2] = 10 + 2 * Math.min(Dg[c2], 25) + (dw < 2 ? 20 : 0) + (dn === 1 ? 45 : dn === 2 ? 10 : 0); }
        cells = any ? routePath(ctx, [start], isT, cost) : null; if (cells) { if (pass === 1 && it.kind === "room") strips[it.strip].wall = true; if (pass === 2) it.crossed = true; break; } }
      it.path = cells || it.col.slice(); for (const q of it.path) if (walk[q]) occ[q] = 1; }
    // the two pipes of each loop: one spacing apart where there is room, closer where the lanes are packed (at the manifold: 5 cm)
    for (const it of order) { if (set.laneMode !== "grid") { const lead = it.guide, pa = it.gpa, pb = it.gpb, cl = it.gcells;
        if (it.kind === "bypass") { byp[it.loop] = { lead, pa, pb }; tags[it.loop] = it.tag; }
        else { const s = strips[it.strip], ownR = new Set(s.segs.map(q => q.room)); s.tag = it.tag; s.leads = [lead]; s.pipes = [[pa, pb]]; s.noRoute = !!it.failed; s.covered = !!it.covered; for (const q of cl) { const ri = ctx.roomAt[q] - 1; if (ri >= 0 && !ownR.has(ri) && walk[q]) through[ri] += mU; } const first = cl.length * mU; for (const q of s.segs) if (leadOf[q.room] == null || first < leadOf[q.room]) leadOf[q.room] = first; }
        continue; }
      let own = new Uint8Array(N); for (let c2 = 0; c2 < N; c2++) own[c2] = occ[c2]; for (const q of it.path) own[q] = 0; const Dn = dtCheb(own, W, H), cl = it.path, V = [], Hh = [], gmax = (it.kind === "bypass" ? res : TP * res) / 2;
      for (let j = 0; j < cl.length; j++) { const corner = j === 0 || j === cl.length - 1 || (cl[j] - cl[j - 1]) !== (cl[j + 1] - cl[j]); if (corner || j % 2 === 0) { V.push(P(cl[j])); const lim = Math.min(Dn[cl[j]] * res / 4, Math.max(0.5, Dw[cl[j]] - 1) * res); Hh.push(Math.max(res / 4, Math.min(gmax, lim))); } }
      for (let k = 1; k < Hh.length; k++) Hh[k] = Math.min(Hh[k], Hh[k - 1] + res * 0.5); for (let k = Hh.length - 2; k >= 0; k--) Hh[k] = Math.min(Hh[k], Hh[k + 1] + res * 0.5);   // the gap changes gently
      const lead = openSimplify(V), pa = offsetPath(V, Hh), pb = offsetPath(V, Hh.map(v => -v));
      if (it.kind === "bypass") { byp[it.loop] = { lead, pa, pb }; tags[it.loop] = it.tag; }
      else { const s = strips[it.strip], ownR = new Set(s.segs.map(q => q.room)); s.tag = it.tag; s.leads = [lead]; s.pipes = [[pa, pb]]; s.crossed = !!it.crossed; for (const q of cl) { const ri = ctx.roomAt[q] - 1; if (ri >= 0 && !ownR.has(ri) && walk[q]) through[ri] += mU; } const first = cl.length * mU; for (const q of s.segs) if (leadOf[q.room] == null || first < leadOf[q.room]) leadOf[q.room] = first; } }
    for (const it of order) { if (it.kind !== "room" || !it.failed) continue; const s = strips[it.strip], reg = s.segs[0].cells; let fr = 0; for (const q of reg) if (!occ[q]) fr++; const freeM2 = fr * ctx.resCm * ctx.resCm / 1e4;
      if (s.segs.length === 1 && (freeM2 < 2 || fr < 0.4 * reg.length)) { s.noRoute = false; s.covered = true; it.failed = false; } }   // what is left of the room is small: the pipes of the other loops heat it
    const hb = (n + 0.5) * 2 * res / 2, bx = ox + (x + 0.5) * res, by = oy + (y + 0.5) * res, bk = res * 0.9 * out;
    manInfo.push({ horiz, out, n, a: horiz ? [bx - hb, by - bk] : [bx - bk, by - hb], b: horiz ? [bx + hb, by - bk] : [bx - bk, by + hb] }); });
  // a loop shared by several rooms goes on from one room to the next: a short pair laid around what is already there
  const cost = new Uint16Array(N), isT = new Uint8Array(N);
  for (const s of strips) { if (!s.leads) { s.leads = [[]]; s.pipes = [null]; } for (let k = 1; k < s.segs.length; k++) { const prevLead = s.leads[k - 1], from = prevLead && prevLead.length ? ctx.nearWalk(ctx.cellOf(prevLead[prevLead.length - 1][0], prevLead[prevLead.length - 1][1])) : -1; let cells = null;
      if (from >= 0) { const Do = dtCheb(occ, W, H), me = strips.indexOf(s) + 1; for (let c = 0; c < N; c++) cost[c] = !walk[c] ? 0 : (occ[c] && who[c] !== me ? 0 : 10 + (Do[c] < TP ? (TP - Do[c]) * 4 : 0)); cost[from] = 10;
        isT.fill(0); let any = false; for (const c of s.segs[k].cells) if (walk[c] && Do[c] > 2) { isT[c] = 1; any = true; } if (any) cells = routePath(ctx, [from], isT, cost); }
      const pts = cells ? openSimplify(cells.map(P)) : []; if (pts.length > 1) { const me = strips.indexOf(s) + 1; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), st = Math.max(1, Math.ceil(L / (res * 0.5))); for (let t = 0; t <= st; t++) { const x = Math.floor((a[0] + (b[0] - a[0]) * t / st - ox) / res), y = Math.floor((a[1] + (b[1] - a[1]) * t / st - oy) / res); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && walk[yy * W + xx]) { occ[yy * W + xx] = 1; if (!who[yy * W + xx]) who[yy * W + xx] = me; } } } } } else if (k) { s.noLink = true; (s.unlinked = s.unlinked || []).push(s.segs[k].room); }
      s.leads.push(pts); s.pipes.push(null); } }
  // Patterns in the cells that no transit pipe has taken. A loop fills the main part of its area first. A part that this leaves out
  // (behind a kitchen island, round a corner, cut off by a wardrobe) is reached by a short pair of pipes along the edge and filled too.
  const Docc = dtCheb(occ, W, H), spir = [], cellA2 = ctx.resCm * ctx.resCm / 1e4, st1 = new Int32Array(N), st2 = new Int32Array(N); let sn = 0;
  const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), cellW = q => { const gx = Math.floor((q[0] - ox) / res), gy = Math.floor((q[1] - oy) / res); return gx < 0 || gy < 0 || gx >= W || gy >= H ? -1 : gy * W + gx; };
  const stampLine = (pl, r, id) => { for (let i = 1; i < (pl || []).length; i++) { const a = pl[i - 1], b = pl[i], L = dist2(a, b), n = Math.max(1, Math.ceil(L / (res * 0.5))); for (let s = 0; s <= n; s++) { const q = cellW([a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n]); if (q < 0) continue; const qx = q % W, qy = (q / W) | 0; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = qx + dx, yy = qy + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) st1[yy * W + xx] = id; } } } };
  const patternIn = (free, p, E) => { let tail = [], E2 = E; const sv = serp ? serpInCells(ctx, free, p, E) : null;
    if (sv && sv.pts.length > 3) { const a0 = sv.pts[0], aL = sv.pts[sv.pts.length - 1]; if (E && dist2(a0, E) > 3 * p * res) { const ep = edgePath(ctx, free, E, a0); if (ep && ep.length > 1) { tail = ep; E2 = ep[ep.length - 1]; } }
      return { tail: squareUp(tail), pat: squareUp(sv.pts), sup: [], ret: [], lines: [sv.pts], covered: sv.covered, len: 2 * polyLen(tail) + polyLen(sv.pts) + (E2 ? dist2(E2, a0) + dist2(E2, aL) : 0) }; }
    const sp = spiralInCells(ctx, free, p, E); if (!sp) return null;
    if (E && dist2(sp.sup[0], E) > 3 * p * res) { const ep = edgePath(ctx, free, E, sp.sup[0]); if (ep && ep.length > 1) { tail = ep; E2 = ep[ep.length - 1]; } }
    return { tail: squareUp(tail), sup: squareUp(sp.sup), ret: squareUp(sp.ret), lines: [sp.sup, sp.ret], covered: sp.covered, len: 2 * polyLen(tail) + polyLen(sp.sup) + polyLen(sp.ret) + (sp.ret.length ? dist2(sp.sup[sp.sup.length - 1], sp.ret[0]) : 0) + (E2 ? dist2(E2, sp.sup[0]) * 2 : 0) }; };
  const leftOut = (free, lines, p) => {   // the parts of the area farther than one spacing from the pattern, when they are big enough to need pipe of their own
    const id = ++sn; for (const pl of lines) stampLine(pl, p, id); const left = free.filter(q => st1[q] !== id); if (left.length * cellA2 < 0.6) return [];
    const id2 = ++sn; for (const q of left) st2[q] = id2; const out = [];
    for (const q0 of left) { if (st2[q0] !== id2) continue; const comp = [q0], stack = [q0]; st2[q0] = -id2; while (stack.length) { const q = stack.pop(), x = q % W; for (const k of [q - 1, q + 1, q - W, q + W]) { if (k < 0 || k >= N || st2[k] !== id2) continue; if ((k === q - 1 && x === 0) || (k === q + 1 && x === W - 1)) continue; st2[k] = -id2; comp.push(k); stack.push(k); } } if (comp.length * cellA2 >= 0.6) out.push(comp); }
    return out.sort((p1, p2) => p2.length - p1.length).slice(0, 3); };
  const lcost = new Uint16Array(N), lT = new Uint8Array(N), outM = new Uint8Array(N);
  strips.forEach((s, si) => { let drawn = 0, cov = 1; const segs = [], me = si + 1;
    s.segs.forEach((sg, k) => { let free = sg.cells.filter(c => Docc[c] > 2); const lead = (s.leads && s.leads[k]) || [], E = lead.length ? lead[lead.length - 1] : null, pipes = s.pipes && s.pipes[k];
      if (s.segs.length === 1 && !s.noWay && free.length * cellA2 < 2 && free.length < 0.4 * sg.cells.length) { s.covered = true; segs.push({ lead, tail: [], pa: pipes ? pipes[0] : null, pb: pipes ? pipes[1] : null, sup: [], ret: [] }); drawn += 2 * polyLen(lead); return; }   // most of this area is under the pipes of other loops
      let P0 = patternIn(free, sg.p, E); const extra = [];
      if (P0) { const lf = leftOut(free, P0.lines, sg.p);
        if (lf.length && E) { outM.fill(1); for (const q of free) outM[q] = 0; const De = dtCheb(outM, W, H); let from = cellW(E); const taken = ++sn;
          for (const X of lf) { if (from < 0) break; lcost.fill(0); for (const q of free) lcost[q] = st1[q] === taken ? 0 : 10 + Math.min(Math.max(De[q] - 1, 0), 8) * 5; for (const q of sg.cells) if (!lcost[q] && who[q] === me) lcost[q] = 12; lcost[from] = 10;   // through this loop's own area, keeping to its edge
            lT.fill(0); for (const q of X) lT[q] = 1; const path = routePath(ctx, [from], lT, lcost); if (!path || path.length < 2) continue;
            const pts = openSimplify(path.map(P)); stampLine(pts, 2, taken); extra.push({ link: pts, cells: X }); from = path[path.length - 1]; }
          if (extra.length) { const inX = ++sn; for (const ex of extra) for (const q of ex.cells) st2[q] = inX;
            const main = free.filter(q => st1[q] !== taken && st2[q] !== inX), P1 = patternIn(main, sg.p, E); if (P1) P0 = P1;
            for (const ex of extra) ex.pat = patternIn(ex.cells.filter(q => st1[q] !== taken), sg.p, ex.link[ex.link.length - 1]); } } }
      drawn += 2 * polyLen(lead); if (!P0) { segs.push({ lead, tail: [], pa: pipes ? pipes[0] : null, pb: pipes ? pipes[1] : null, sup: [], ret: [] }); cov = 0; return; }
      drawn += P0.len; let served = P0.covered; segs.push({ lead, tail: P0.tail, pa: pipes ? pipes[0] : null, pb: pipes ? pipes[1] : null, pat: P0.pat, sup: P0.sup, ret: P0.ret });
      for (const ex of extra) { if (!ex.pat) continue; drawn += 2 * polyLen(ex.link) + ex.pat.len; served += ex.pat.covered; segs.push({ lead: ex.link, tail: ex.pat.tail, pa: null, pb: null, pat: ex.pat.pat, sup: ex.pat.sup, ret: ex.pat.ret, extra: true }); }
      cov = Math.min(cov, served / Math.max(1, sg.cells.length)); });
    spir.push({ loop: s.loop, room: s.room, part: s.part, m: s.m, tag: s.tag, wall: !!s.wall, noRoute: !!s.noRoute || !!s.noLink, noWay: !!s.noWay, byTransit: !!s.covered, parts: (ev.loops[s.loop] || {}).n || 1, unlinked: s.unlinked || [], segs, lead: segs[0] ? segs[0].lead : [], sup: segs[0] ? segs[0].sup : [], ret: segs[0] ? segs[0].ret : [], drawn: drawn * cm / 100, covered: cov }); });
  const coldLeft = [];
  // Pockets: floor that passing pipes cut off from every loop's own area. The pipe that runs beside such a pocket turns into it,
  // fills it back and forth, and comes out again one spacing further along, so no warm floor is left without pipe.
  { const idS = ++sn; for (const q of spir) for (const sg of q.segs) { const pr = Math.max(2, Math.round(((floor.rooms[q.room] && floor.rooms[q.room].sp) || set.spacing) / ctx.resCm)); for (const pl of [sg.pat, sg.sup, sg.ret]) if (pl && pl.length > 1) stampLine(pl, pr, idS); }
    const inLine = q => !ctx.Dr || !ctx.ringClosed.has(ctx.ringLab[q]) || ctx.Dr[q] > 2, idC = ++sn, cold = []; for (let q = 0; q < N; q++) if (ctx.pipe[q] && Docc[q] > 2 && st1[q] !== idS && inLine(q)) { st2[q] = idC; cold.push(q); }
    const pockets = []; for (const q0 of cold) { if (st2[q0] !== idC) continue; const comp = [q0], stack = [q0]; st2[q0] = -idC; while (stack.length) { const q = stack.pop(), x = q % W; for (const k of [q - 1, q + 1, q - W, q + W]) { if (k < 0 || k >= N || st2[k] !== idC) continue; if ((k === q - 1 && x === 0) || (k === q + 1 && x === W - 1)) continue; st2[k] = -idC; comp.push(k); stack.push(k); } } if (comp.length * cellA2 >= 0.6) pockets.push(comp); }
    pockets.sort((a, b) => b.length - a.length);
    for (const comp of pockets.slice(0, 16)) { const near = new Map(), tally = {}; for (let j = 0; j < comp.length; j += 5) { const r2 = ctx.roomAt[comp[j]] - 1; tally[r2] = (tally[r2] || 0) + 1; } const homeRoom = +Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];   // lanes whose own strip of floor touches this pocket
      for (const q of comp) { const qx = q % W, qy = (q / W) | 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const xx = qx + dx, yy = qy + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const w = who[yy * W + xx]; if (w > 0) near.set(w - 1, (near.get(w - 1) || 0) + 1); } }
      const ri = ctx.roomAt[comp[0]] - 1, p = Math.max(2, Math.round(((floor.rooms[ri] && floor.rooms[ri].sp) || set.spacing) / ctx.resCm)), estLen = comp.length * cellA2 / (p * ctx.resCm / 100);
      const cands = [...near.keys()].map(si => ({ si, q: spir[si] })).filter(o => o.q && !o.q.noRoute && o.q.segs[0] && o.q.segs[0].pa && o.q.segs[0].pa.length > 1 && o.q.drawn + estLen <= set.limit).sort((a, b) => a.q.drawn - b.q.drawn);   // the loop with the most length to spare first
      let done = false;
      for (const cd of cands) { if (done) break; const sg0 = cd.q.segs[0]; let best = null;   // the nearest point of one of its two pipes
        for (const key of ["pa", "pb"]) { const pl = sg0[key]; for (let i = 1; i < pl.length; i++) { const a = pl[i - 1], b = pl[i], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2; if (L2 < (2 * p * res) ** 2) continue; for (let j = 0; j < comp.length; j += 7) { const cq = P(comp[j]), t = Math.max(0, Math.min(1, ((cq[0] - a[0]) * (b[0] - a[0]) + (cq[1] - a[1]) * (b[1] - a[1])) / L2)), d = Math.hypot(a[0] + (b[0] - a[0]) * t - cq[0], a[1] + (b[1] - a[1]) * t - cq[1]); if (!best || d < best.d) best = { d, key, i, pt: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }; } } }
        if (!best || best.d > 8 * res) continue; const pl = sg0[best.key], a = pl[best.i - 1], b = pl[best.i];
        const sv = serpInCells(ctx, comp, p, best.pt, Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0])); if (!sv || sv.pts.length < 4) continue;   // lanes along the pipe, so the pattern begins and ends side by side on it
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, along = q => (q[0] - a[0]) * ux + (q[1] - a[1]) * uy; let pts = sv.pts.map(q => [q[0], q[1]]), t0 = along(pts[0]), t1 = along(pts[pts.length - 1]);
        if (t1 < t0) { pts.reverse(); const tt = t0; t0 = t1; t1 = tt; } const m = 0.5 * res; if (t0 < m || t1 > L - m || t1 - t0 < 0.5 * res) continue;   // both ends of the pocket pattern must meet this straight run of the pipe, one after the other
        const A0 = [a[0] + ux * t0, a[1] + uy * t0], A1 = [a[0] + ux * t1, a[1] + uy * t1], add = (polyLen(pts) + Math.hypot(A0[0] - pts[0][0], A0[1] - pts[0][1]) + Math.hypot(A1[0] - pts[pts.length - 1][0], A1[1] - pts[pts.length - 1][1]) - (t1 - t0)) * cm / 100;
        if (cd.q.drawn + add > set.limit) continue;
        sg0[best.key] = squareUp(pl.slice(0, best.i).concat([A0], pts, [A1], pl.slice(best.i))); cd.q.drawn += add; cd.q.pockets = (cd.q.pockets || 0) + 1; done = true; }
      if (!done && comp.length * cellA2 >= 2) coldLeft.push({ room: homeRoom, m2: comp.length * cellA2 }); } }
  const rt = { coldLeft, byp, bypPath, tags, spir, man: manInfo, tp: TP * res, launch: 5 * res, through, leadOf }; rt.cross = findCrossings(ctx, ev, rt); rt.share = pipeShare(ctx, ev, rt, floor.rooms.length); rt.cold = coldFloor(ctx, ev, rt, floor.rooms.length); return rt;
}
/* EN 1264-2, pipes laid in the screed (type A): the floor's heat output in W per m2 for every kelvin between the mean water temperature
   and the room: K = B * aB * aT^mT * aU^mU * aD^mD, with B = 6.7 for a pipe wall of 2 mm and 0.35 W/mK.
   T spacing (m), R resistance of the floor finish (m2K/W), su screed above the pipe (m), D outer pipe diameter (m), lamE screed conductivity. */
function floorKH(T, R, su, D, lamE) {
  const Rs = [0, 0.05, 0.10, 0.15], Ts = [0.05, 0.075, 0.1, 0.15, 0.2, 0.225, 0.3, 0.375], aT = [1.23, 1.188, 1.156, 1.134];
  const aU = [[1.069, 1.056, 1.043, 1.037], [1.066, 1.053, 1.041, 1.035], [1.063, 1.05, 1.039, 1.0335], [1.057, 1.046, 1.035, 1.0305], [1.051, 1.041, 1.0315, 1.0275], [1.048, 1.038, 1.0295, 1.026], [1.0395, 1.031, 1.024, 1.021], [1.03, 1.0221, 1.0181, 1.015]];
  const aD = [[1.013, 1.013, 1.012, 1.011], [1.021, 1.019, 1.016, 1.014], [1.029, 1.025, 1.022, 1.018], [1.04, 1.034, 1.029, 1.024], [1.046, 1.04, 1.035, 1.03], [1.049, 1.043, 1.038, 1.033], [1.053, 1.049, 1.044, 1.039], [1.056, 1.051, 1.046, 1.042]];
  T = Math.max(0.05, Math.min(0.375, T)); R = Math.max(0, Math.min(0.15, R)); su = Math.max(0.01, su); D = Math.max(0.008, Math.min(0.03, D)); lamE = lamE || 1.2;
  const pos = (v, xs) => { let i = 0; while (i < xs.length - 2 && v > xs[i + 1]) i++; return [i, (v - xs[i]) / (xs[i + 1] - xs[i])]; }, [ri, rf] = pos(R, Rs), [ti, tf] = pos(T, Ts);
  const tab = M => { const a = M[ti][ri] + (M[ti][ri + 1] - M[ti][ri]) * rf, b = M[ti + 1][ri] + (M[ti + 1][ri + 1] - M[ti + 1][ri]) * rf; return a + (b - a) * tf; };
  const aB = (1 / 10.8 + 0.045 / 1.0) / (1 / 10.8 + 0.045 / lamE + R), aTv = aT[ri] + (aT[ri + 1] - aT[ri]) * rf;
  return 6.7 * aB * Math.pow(aTv, 1 - T / 0.075) * Math.pow(tab(aU), 100 * (0.045 - su)) * Math.pow(tab(aD), 250 * (D - 0.02));
}
/* the logarithmic mean difference between the water and the room, for flow tv, return tr and room ti */
function meanDiff(tv, tr, ti) { if (tv <= ti) return 0; if (tr <= ti + 0.1 || tv <= tr + 0.01) return Math.max(0, (tv + tr) / 2 - ti); return (tv - tr) / Math.log((tv - ti) / (tr - ti)); }
/* every pipe of the layout as [loop key, line, weight]: "F<n>" for room loop n, "B<n>" for a Bypass loop; weight 2 where one line stands for a pair */
function pipeLines(ctx, ev, rt) {
  const out = []; rt.spir.forEach((q, i) => q.segs.forEach(sg => { if (sg.pa && sg.pa.length > 1) { out.push(["F" + i, sg.pa, 1]); out.push(["F" + i, sg.pb, 1]); } else if (sg.lead && sg.lead.length > 1) out.push(["F" + i, sg.lead, 2]); if (sg.tail && sg.tail.length > 1) out.push(["F" + i, sg.tail, 2]); for (const pl of [sg.pat, sg.sup, sg.ret]) if (pl && pl.length > 1) out.push(["F" + i, pl, 1]); }));
  ev.loops.forEach((l, i) => { if (l.kind !== "bypass") return; const b = rt.byp[i]; if (b) for (const pl of [b.pa, b.pb]) if (pl && pl.length > 1) out.push(["B" + i, pl, 1]); const sm = ctx.runs[l.run].samples, run = ((rt.bypPath || {})[i] || l.path).map(k => [sm[k].x, sm[k].y]); if (run.length > 1) out.push(["B" + i, run, 2]); });
  return out;
}
/* how many metres of each loop's pipe lie in each room: the heat of a room comes from every pipe in it, also from pipes on their way elsewhere */
function pipeShare(ctx, ev, rt, nRooms) {
  const { W, H, ox, oy, res } = ctx, m = ctx.resCm / 100, out = {};
  for (const [key, pl, w] of pipeLines(ctx, ev, rt)) { const a = out[key] || (out[key] = new Float64Array(nRooms)); for (let i = 1; i < pl.length; i++) { const p = pl[i - 1], q = pl[i], L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(L / (res * 0.5))), part = L / res * m / n * w;
      for (let s = 0; s < n; s++) { const t = (s + 0.5) / n, x = Math.floor((p[0] + (q[0] - p[0]) * t - ox) / res), y = Math.floor((p[1] + (q[1] - p[1]) * t - oy) / res); if (x < 0 || y < 0 || x >= W || y >= H) continue; const ri = ctx.roomAt[y * W + x] - 1; if (ri >= 0) a[ri] += part; } } }
  return out;
}
/* heated floor farther than 20 cm from every pipe: the total, by room, and the patches of half a square metre and more */
function coldFloor(ctx, ev, rt, nRooms) {
  const { W, H, N, ox, oy, res } = ctx, mk = new Uint8Array(N), cellA = ctx.resCm * ctx.resCm / 1e4, FAR = Math.round(20 / ctx.resCm);
  for (const [, pl] of pipeLines(ctx, ev, rt)) for (let i = 1; i < pl.length; i++) { const p = pl[i - 1], q = pl[i], L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(L / (res * 0.5))); for (let s = 0; s <= n; s++) { const x = Math.floor((p[0] + (q[0] - p[0]) * s / n - ox) / res), y = Math.floor((p[1] + (q[1] - p[1]) * s / n - oy) / res); if (x >= 0 && y >= 0 && x < W && y < H) mk[y * W + x] = 1; } }
  const D = dtCheb(mk, W, H), skip = new Uint8Array(nRooms), cold = new Uint8Array(N), byRoom = new Float64Array(nRooms); rt.spir.forEach(q => { if (!q.noWay) return; const l = ev.loops[q.loop]; for (const ri of (l.rooms || [l.room])) skip[ri] = 1; });   // a room with no way in is reported separately
  let heated = 0, total = 0; for (let c = 0; c < N; c++) { if (!ctx.pipe[c]) continue; const ri = ctx.roomAt[c] - 1; if (ri < 0 || skip[ri]) continue; heated += cellA; if (D[c] > FAR) { cold[c] = 1; total += cellA; byRoom[ri] += cellA; } }
  const patches = [], seen = new Uint8Array(N); for (let c0 = 0; c0 < N; c0++) { if (!cold[c0] || seen[c0]) continue; let n = 0, sx = 0, sy = 0; const st = [c0]; seen[c0] = 1; while (st.length) { const c = st.pop(), x = c % W; n++; sx += x; sy += (c / W) | 0; for (const k of [c - 1, c + 1, c - W, c + W]) { if (k < 0 || k >= N || seen[k] || !cold[k]) continue; if ((k === c - 1 && x === 0) || (k === c + 1 && x === W - 1)) continue; seen[k] = 1; st.push(k); } }
    if (n * cellA >= 0.5) patches.push({ x: ox + (sx / n + 0.5) * res, y: oy + (sy / n + 0.5) * res, m2: n * cellA, room: ctx.roomAt[c0] - 1 }); }
  return { heated, total, byRoom, patches };
}
/* self-check: the places where the centre-lines of two different loops cross each other */
function findCrossings(ctx, ev, rt) {
  const lines = []; rt.spir.forEach((q, i) => q.segs.forEach(sg => { for (const pl of [sg.pa ? null : sg.lead, sg.pa, sg.pb, sg.tail, sg.sup, sg.ret, sg.pat]) if (pl && pl.length > 1) lines.push([i, pl]); }));
  ev.loops.forEach((l, i) => { if (l.kind !== "bypass") return; const b = rt.byp[i]; if (b) for (const pl of [b.pa, b.pb]) if (pl && pl.length > 1) lines.push([-1 - i, pl]); const sm = ctx.runs[l.run].samples, run = (rt.bypPath[i] || l.path).map(k => [sm[k].x, sm[k].y]); if (run.length > 1) lines.push([-1 - i, run]); });
  const bb = lines.map(l => bboxOf(l[1].flat())), out = [], tol = 4 * ctx.res;
  for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) { if (lines[a][0] === lines[b][0]) continue; const A = bb[a], B = bb[b]; if (A[0] > B[2] || B[0] > A[2] || A[1] > B[3] || B[1] > A[3]) continue; const p = lines[a][1], q = lines[b][1];
    for (let i = 1; i < p.length; i++) for (let j = 1; j < q.length; j++) { const p0 = p[i - 1], p1 = p[i], q0 = q[j - 1], q1 = q[j], d = (p1[0] - p0[0]) * (q1[1] - q0[1]) - (p1[1] - p0[1]) * (q1[0] - q0[0]); if (Math.abs(d) < 1e-12) continue;
      const t = ((q0[0] - p0[0]) * (q1[1] - q0[1]) - (q0[1] - p0[1]) * (q1[0] - q0[0])) / d, u = ((q0[0] - p0[0]) * (p1[1] - p0[1]) - (q0[1] - p0[1]) * (p1[0] - p0[0])) / d; if (t <= 0.001 || t >= 0.999 || u <= 0.001 || u >= 0.999) continue;
      const x = p0[0] + (p1[0] - p0[0]) * t, y = p0[1] + (p1[1] - p0[1]) * t; if (!out.some(o => Math.abs(o[0] - x) < tol && Math.abs(o[1] - y) < tol)) out.push([x, y]); } }
  return out;
}

if (typeof module !== "undefined") module.exports = { parseDXF, kbDecode, bboxOf, polyArea, pointInPoly, centroid, guessRole, clusterPlans, suggestUnit, detectRooms, suggestZones, UNITS, insunitsToCm, simplify, packGeo, unpackGeo, nearestEdge, splitPoly, blockedArea, detectZones, ROOM_TYPES, UNHEATED_TYPES, typeFromName, mergePolys, planContext, evalManifold, rankManifolds, distField, pathTo, DEF_SET, rasterFloor, manifoldLen, routeAll, suggestOpenings, floorKH, meanDiff };
