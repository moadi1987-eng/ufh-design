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
const DEF_SET = { target: 90, limit: 100, offset: 10, spacing: 15, wLen: 50, wHid: 25, wSrc: 25, anyRoom: false, maxPorts: 12, v: 2 };
/* manifold body length in cm for a number of circuits (about 5 cm per circuit plus valves) */
function manifoldLen(ports) { return Math.ceil((13 + 5.05 * Math.max(2, ports)) / 5) * 5; }

function planContext(geo, roles, floor, cm, set) {
  const R0 = rasterFloor(geo, roles, floor.bbox, cm, {}); if (R0.error) return { error: R0.error };
  const { res, ox, oy, W, H, N, B, D2, Rs } = R0, resCm = R0.opt.res, cellA = resCm * resCm / 1e4;
  const roomAt = new Int16Array(N), blocked = new Uint8Array(N);
  const raster = (pts, fn) => { const bb = bboxOf(pts.flat()); const x0 = Math.max(0, Math.floor((bb[0] - ox) / res)), x1 = Math.min(W - 1, Math.ceil((bb[2] - ox) / res)), y0 = Math.max(0, Math.floor((bb[1] - oy) / res)), y1 = Math.min(H - 1, Math.ceil((bb[3] - oy) / res));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (pointInPoly(ox + (x + 0.5) * res, oy + (y + 0.5) * res, pts)) fn(y * W + x); };
  floor.rooms.forEach((r, i) => raster(r.pts, c => { if (!roomAt[c]) roomAt[c] = i + 1; }));
  floor.zones.forEach(z => { if (z.blocked) raster(z.pts, c => { blocked[c] = 1; }); });
  const outdoor = floor.rooms.map(r => OUTDOOR_TYPES.includes(r.type));
  const walk = new Uint8Array(N), pipe = new Uint8Array(N);
  for (let c = 0; c < N; c++) { if (blocked[c] || B[c] === 1) continue; const ri = roomAt[c]; if (ri) { if (!outdoor[ri - 1]) { walk[c] = 1; if (floor.rooms[ri - 1].heated) pipe[c] = 1; } } else if (D2[c] > Rs) walk[c] = 1; }
  const areaPipe = floor.rooms.map(() => 0); for (let c = 0; c < N; c++) if (pipe[c]) areaPipe[roomAt[c] - 1] += cellA;
  // fused heated footprint (closing over interior walls), then the ring at the Bypass offset
  const kc = Math.round(30 / resCm), kb = Math.max(1, Math.round(set.offset / resCm));
  const Da = dtCheb(pipe, W, H), nd = new Uint8Array(N); for (let c = 0; c < N; c++) nd[c] = Da[c] <= kc ? 0 : 1;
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
    if (cp.cnt * cellA < 4) continue; const minor = cp.cnt < mainCnt; const poly = traceOutline(ring.lab, W, H, cp); if (!poly || poly.length < 4) continue;
    const n = poly.length, seq = [];
    for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n], dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]), len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
      // outward normal: the side of this edge where the ring region is absent
      let nx = dy, ny = -dx; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; const tx = Math.floor(mx + nx * 0.5), ty = Math.floor(my + ny * 0.5); if (tx >= 0 && ty >= 0 && tx < W && ty < H && ring.lab[ty * W + tx] === cp.id) { nx = -nx; ny = -ny; }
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
        const lenM = len * resCm / 100; if (lenM >= 1) { const pts = simplify(samples.map(p => [p.x, p.y]), 1e-6); const nearM = list => list.some(e => samples.some(p => Math.hypot(p.x - e[0], p.y - e[1]) < 40 / cm)), off = nearM(excl) || (minor && !nearM(incl)); runs.push({ pts: samples.length > 2 && pts.length >= 2 ? openSimplify(samples.map(p => [p.x, p.y])) : samples.map(p => [p.x, p.y]), samples, len: lenM, off, closed: whole, minor }); } } cur = null; };
    for (let k = 0; k <= m; k++) { const p = seq[(start + k) % m]; if (k < m && p.ext) { (cur = cur || []).push(p); } else flush(); if (k === m) break; }
  }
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
  return { res, resCm, ox, oy, W, H, N, walk, roomAt, pipe, blocked, areaPipe, band, runs, cands, Dc, kb, adj, cellOf: (wx, wy) => { const x = Math.floor((wx - ox) / res), y = Math.floor((wy - oy) / res); return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x; }, nearWalk };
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
  floor.rooms.forEach((r, i) => { if (!r.heated || ctx.areaPipe[i] <= 0.05) return; const L = roomLead(i); if (opt.leadM && opt.leadM[i] != null) L.lead = opt.leadM[i]; info.push({ i, sp: (r.sp || set.spacing) / 100, area: Math.max(0, ctx.areaPipe[i] - ctx.band[i] * bandW - (opt.through ? opt.through[i] * 2 * (r.sp || set.spacing) / 100 : 0)), L, minor: MINOR_TYPES.includes(r.type) }); });
  const mk = lim => info.map(o => { const field = o.area / o.sp, n = Math.max(1, Math.ceil(field / Math.max(5, lim - 2 * o.L.lead)) + ((opt.bump && opt.bump[o.i]) || 0)); return { rooms: [o.i], field, lead: o.L.lead, n, L: o.L, minor: o.minor, link: 0 }; });
  const glen = g => g.field / g.n + 2 * g.lead + 2 * g.link, ports = gs => nByp + gs.reduce((s, g) => s + g.n, 0), budget = (set.maxPorts || 12) * Math.max(1, opt.manifolds || 1);
  const gap = (a, b) => { let best = Infinity; for (const i of a.rooms) for (const j of b.rooms) { const d = ctx.adj && ctx.adj[i] ? ctx.adj[i].get(j) : null; if (d != null && d < best) best = d; } return best; };
  const solo = new Set(opt.noMerge || []), free = g => g.n === 1 && !g.rooms.some(i => solo.has(i));
  const mergeOnce = (gs, lim, ok) => { let best = null; for (let a = 0; a < gs.length; a++) { if (!free(gs[a])) continue; for (let b = a + 1; b < gs.length; b++) { if (!free(gs[b]) || gs[a].L.m !== gs[b].L.m || !ok(gs[a], gs[b])) continue; const d = gap(gs[a], gs[b]); if (!isFinite(d)) continue;
        const link = d * ctx.resCm / 100 + 1.5, len = gs[a].field + gs[b].field + 2 * Math.max(gs[a].lead, gs[b].lead) + 2 * (gs[a].link + gs[b].link + link); if (len <= lim && (!best || len < best.len)) best = { a, b, len, link }; } }
    if (!best) return false; const A = gs[best.a], B = gs[best.b], first = A.lead <= B.lead ? A : B, second = first === A ? B : A; first.rooms = first.rooms.concat(second.rooms); first.field += second.field; first.link += second.link + best.link; first.lead = Math.max(first.lead, second.lead); first.minor = first.minor && second.minor; gs.splice(gs.indexOf(second), 1); return true; };
  const tidy = gs => { if (opt.merge !== false) while (mergeOnce(gs, set.target, (a, b) => a.minor && b.minor)) { } };
  let gs = mk(set.target); tidy(gs);
  if (ports(gs) > budget) { gs = mk(set.limit); tidy(gs); if (opt.merge !== false) while (ports(gs) > budget && mergeOnce(gs, set.limit, () => true)) { } }
  for (const g of gs) { const len = glen(g), l2 = 2 * g.lead; loops.push({ kind: "room", room: g.rooms[0], rooms: g.rooms, name: g.rooms.map(i => floor.rooms[i].name).join(" + "), n: g.n, len, lead: g.lead, field: g.field, entry: g.L.entry, m: g.L.m, unreachable: !g.L.reach });
    if (len > set.limit) viol += g.n; else if (len > set.target) warn += g.n; transit += g.n * l2; }
  const lens = loops.map(l => l.len), portsBy = []; let nPorts = 0; loops.forEach(l => { portsBy[l.m] = (portsBy[l.m] || 0) + l.n; nPorts += l.n; });
  return { loops, viol, warn, ports: nPorts, portsBy, nByp, budget, over: Math.max(0, nPorts - budget), transit, max: lens.length ? Math.max.apply(null, lens) : 0, min: lens.length ? Math.min.apply(null, lens) : 0, total: loops.reduce((s, l) => s + l.n * l.len, 0) };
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
function rankManifolds(ctx, floor, set, cm, srcPt, forcePairs) {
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
    list.forEach((v, i) => { v.over = v.e.portsBy.reduce((s, p) => s + Math.max(0, (p || 0) - maxP), 0); v.tight = v.mans.some((m, k) => m.free < manifoldLen(Math.min(maxP, v.e.portsBy[k] || 2)));
      v.lenScore = 1 - (0.5 * nT[i] + 0.3 * nP[i] + 0.2 * nSp[i]); v.score = (wL * v.lenScore + wH * v.hidden + wS * (nSrc ? 1 - nSrc[i] : 0)) / ws - 10 * v.e.viol - 0.05 * v.e.warn - 0.6 * v.over - (v.tight ? 2 : 0) - 0.4 * v.e.loops.reduce((s, l) => s + (l.unreachable ? l.n : 0), 0); }); list.sort((a, b) => b.score - a.score); };
  const fit = (cd, ports) => { const L = manifoldLen(Math.min(maxP, ports || 2)) / cm; let t = cd.dir === "v" ? cd.y : cd.x; if (cd.hi - cd.lo >= L) t = Math.min(cd.hi - L / 2, Math.max(cd.lo + L / 2, t)); return cd.dir === "v" ? [cd.x, t] : [t, cd.y]; };
  const pack = v => ({ mans: v.mans.map((cd, k) => { const p = fit(cd, v.e.portsBy[k]); return { x: p[0], y: p[1], room: cd.room, hidden: cd.hidden, dir: cd.dir }; }), hidden: v.hidden, src: v.src, score: v.score, ports: v.e.ports, portsBy: v.e.portsBy.map(p => p || 0), max: v.e.max, transit: v.e.transit, viol: v.e.viol, warn: v.e.warn, over: v.over, tight: v.tight });
  const minD = 250 / cm, far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) >= minD;
  const singles = tab.map(t => ({ mans: [t.cd], hidden: t.cd.hidden, src: t.src, e: evalCore(ctx, floor, set, i => Object.assign({}, t.rooms[i], { m: 0 }), (ri, i) => Object.assign({}, t.samp[ri][i], { m: 0 }), { manifolds: 1 }) }));
  score(singles); const outS = []; for (const v of singles) { if (outS.every(o => far(o.mans[0], v.mans[0]))) outS.push(v); if (outS.length === 3) break; }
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
  const cellsOf = ri => { const cells = []; for (let c = 0; c < N; c++) if (ctx.pipe[c] && ctx.roomAt[c] === ri + 1 && ctx.Dc[c] > bandC) cells.push(c); return cells; };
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
function ringsOfCells(ctx, cells, p) {
  const { W, ox, oy, res } = ctx, h0 = 2; if (!cells.length) return null; let bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1;
  for (const c of cells) { const x = c % W, y = (c / W) | 0; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  const w = bx1 - bx0 + 3, h = by1 - by0 + 3, M = new Uint8Array(w * h); for (const c of cells) M[(((c / W) | 0) - by0 + 1) * w + ((c % W) - bx0 + 1)] = 1;
  const cc = components(w, h, c => M[c] === 1); if (!cc.comps.length) return null; cc.comps.sort((a, b) => b.cnt - a.cnt); const keep = cc.comps[0].id, outM = new Uint8Array(w * h); for (let c = 0; c < w * h; c++) outM[c] = cc.lab[c] === keep ? 0 : 1;
  const D = dtCheb(outM, w, h), toW = g => [ox + (g[0] + bx0 - 1) * res, oy + (g[1] + by0 - 1) * res], rings = []; let pl = null, pid = 0;
  for (let q = 0; q < 300; q++) { const t = h0 + q * p, rc = components(w, h, c => D[c] > t); if (!rc.comps.length) break; const cand = pl ? rc.comps.filter(c0 => { for (let c = 0; c < w * h; c++) if (rc.lab[c] === c0.id) return pl[c] === pid; return false; }) : rc.comps; if (!cand.length) break; cand.sort((a, b) => b.cnt - a.cnt);
    const poly = traceOutline(rc.lab, w, h, cand[0]); if (!poly || poly.length < 4) break; let pts = poly.map(toW), ar = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; ar += a[0] * b[1] - b[0] * a[1]; } if (ar < 0) pts.reverse(); rings.push(pts); pl = rc.lab; pid = cand[0].id; }
  return rings.length ? { rings, covered: cc.comps[0].cnt } : null;
}
/* a counter-flow spiral inside a set of cells; E is where the pipes arrive */
function spiralInCells(ctx, cells, p, E) {
  const rr = ringsOfCells(ctx, cells, p); if (!rr) return null; const rings = rr.rings, p2 = 2 * p * ctx.res, ev = rings.filter((v, i) => i % 2 === 0), od = rings.filter((v, i) => i % 2 === 1);
  let sup = spiralFrom(ev, E || rings[0][0], p2); if (!sup.length) return null; let ret = od.length ? spiralFrom(od, sup[0], p2, true) : [];
  if (od.length) { const K = Math.min(sup.used, (ret.used || 0) + 1); if (K < sup.used) sup = spiralFrom(ev.slice(0, K), E || rings[0][0], p2); if ((ret.used || 0) > K) ret = spiralFrom(od.slice(0, K), sup[0], p2, true); }   // both pipes stop at neighbouring lanes, so the turn in the middle is short
  return { sup, ret: ret.slice().reverse(), covered: rr.covered, total: cells.length };
}
/* corners where the spiral of a set of cells would best start (world coordinates) */
function startCorners(ctx, cells, p) {
  const rr = ringsOfCells(ctx, cells, p); if (!rr) return []; const ev = rr.rings.filter((v, i) => i % 2 === 0), cs = ringCorners(ev, 2 * p * ctx.res); if (!cs.length) return [];
  const best = Math.max.apply(null, cs.map(c => c.used)); return cs.filter(c => c.used >= best).map(c => c.pt);
}
/* cheapest path on the cell grid with a preference for running a fixed distance from walls and from pipes already laid, and a price on every turn */
function routePath(ctx, starts, isTarget, stepCost) {
  const { W, H, N } = ctx, R = 1024, dist = new Int32Array(N * 4).fill(-1), prev = new Int32Array(N * 4).fill(-1), done = new Uint8Array(N * 4), buckets = [], TURN = 15, dlt = [-1, 1, -W, W];
  for (let i = 0; i < R; i++) buckets.push([]); let count = 0, cur = 0;
  for (const c of starts) if (c >= 0) for (let d = 0; d < 4; d++) { dist[c * 4 + d] = 0; buckets[0].push(c * 4 + d); count++; }
  let goal = -1;
  while (count > 0 && goal < 0) { const bk = buckets[cur % R]; if (!bk.length) { cur++; continue; } const s = bk.pop(); count--; if (done[s] || dist[s] !== cur) continue; done[s] = 1; const c = (s / 4) | 0, d = s & 3;
    if (isTarget[c]) { goal = s; break; } const x = c % W;
    for (let nd = 0; nd < 4; nd++) { if ((nd === 0 && x === 0) || (nd === 1 && x === W - 1)) continue; const n = c + dlt[nd]; if (n < 0 || n >= N) continue; const sc = stepCost[n]; if (!sc) continue;
      const v = cur + sc + (nd !== d && dist[s] > 0 ? TURN : 0), ns = n * 4 + nd; if (dist[ns] < 0 || v < dist[ns]) { dist[ns] = v; prev[ns] = s; buckets[v % R].push(ns); count++; } } }
  if (goal < 0) return null; const cells = []; for (let s = goal; s >= 0; s = prev[s]) { const c = (s / 4) | 0; if (!cells.length || cells[cells.length - 1] !== c) cells.push(c); } return cells.reverse();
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
/* stage 3: lay every loop as one pipe run.
   Every loop owns a pair of ports on its manifold. The pairs leave the manifold straight and parallel, then follow walls
   and the pairs laid before them, so turns nest inside each other. Room spirals fill what is left. */
function routeAll(ctx, floor, set, ev, mans, cm) {
  const { W, H, N, walk, ox, oy, res } = ctx, occ = new Uint8Array(N), strips = roomStrips(ctx, floor, set, ev), byp = {}, tags = {}, P = k => [ox + ((k % W) + 0.5) * res, oy + (((k / W) | 0) + 0.5) * res];
  const TP = Math.max(2, Math.round(set.spacing / ctx.resCm)), PP = 2 * TP;   // TP: cells between neighbouring transit pipes; PP: between neighbouring pairs
  const LANE = 2, DEPTH = 5, mark = (c, r) => { const x = c % W, y = (c / W) | 0; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && walk[yy * W + xx]) occ[yy * W + xx] = 1; } };
  // the Bypass lines along the walls are fixed
  ev.loops.forEach(l => { if (l.kind !== "bypass") return; const sm = ctx.runs[l.run].samples; for (const k of l.path) if (sm[k].c >= 0) mark(sm[k].c, 1); });
  const items = []; ev.loops.forEach((l, li) => { if (l.kind === "bypass" && l.entry >= 0) items.push({ kind: "bypass", loop: li, m: l.m, target: [l.entry], near: l.entry }); });
  strips.forEach((s, si) => { let nc = -1, nd = Infinity; if (ev.dist) for (const c of s.cells) if (ev.dist[c] >= 0 && ev.dist[c] < nd) { nd = ev.dist[c]; nc = c; } items.push({ kind: "room", strip: si, m: s.m, target: s.cells, near: nc }); });
  // ports: order the loops along each manifold by the side they head to, so that pipes need not cross
  const launch = new Int32Array(N), manInfo = []; let lzSeq = 0;
  mans.forEach((mm, mi) => { const c0 = mm.c; if (c0 == null || c0 < 0) { manInfo.push(null); return; } const x = c0 % W, y = (c0 / W) | 0, horiz = mm.dir !== "v";
    const probe = s => { let n = 0; for (let k = 1; k <= 8; k++) { const xx = horiz ? x : x + s * k, yy = horiz ? y + s * k : y; if (xx < 0 || yy < 0 || xx >= W || yy >= H) break; if (walk[yy * W + xx]) n++; } return n; }, out = probe(1) >= probe(-1) ? 1 : -1;
    const mine = items.filter(it => it.m === mi || (mans[it.m] == null || mans[it.m].c < 0)); for (const it of mine) { it.m = mi; let t = 0, f = 1; if (it.near >= 0 && ev.dist && ev.dist[it.near] >= 0) { const path = pathTo(ctx, ev.dist, it.near).reverse(); let acc = 0, q = path[path.length - 1]; for (let i = 1; i < path.length; i++) { acc += Math.abs(path[i][0] - path[i - 1][0]) + Math.abs(path[i][1] - path[i - 1][1]); if (acc >= 30 * res) { q = path[i]; break; } }
        if (q) { const qx = (q[0] - ox) / res - 0.5, qy = (q[1] - oy) / res - 0.5; t = horiz ? qx - x : qy - y; f = (horiz ? qy - y : qx - x) * out; } } it.bearing = Math.atan2(t, Math.max(f, 0.5)); }
    mine.sort((a, b) => a.bearing - b.bearing); const n = mine.length, cells = [];
    mine.forEach((it, k) => { const off = Math.round((k - (n - 1) / 2) * LANE); it.port = k; it.lz = ++lzSeq; it.portCell = -1; const px = horiz ? x + off : x, py = horiz ? y : y + off; if (px >= 0 && py >= 0 && px < W && py < H && walk[py * W + px]) it.portCell = py * W + px; cells.push([px, py]); });
    for (const it of mine) if (it.portCell < 0) it.portCell = c0;
    // launch zone: in front of the manifold each pair may only use its own column, straight out
    const span = Math.round((n - 1) / 2 * LANE) + 1; for (let s = -span; s <= span; s++) for (let j = 0; j < DEPTH; j++) { const xx = horiz ? x + s : x + out * j, yy = horiz ? y + out * j : y + s; if (xx >= 0 && yy >= 0 && xx < W && yy < H) launch[yy * W + xx] = -1; }
    mine.forEach((it, k) => { if (it.portCell === c0 && cells[k] && !(cells[k][0] === x && cells[k][1] === y)) return; const px = it.portCell % W, py = (it.portCell / W) | 0; for (let j = 0; j < DEPTH; j++) { const xx = horiz ? px : px + out * j, yy = horiz ? py + out * j : py; if (xx >= 0 && yy >= 0 && xx < W && yy < H) launch[yy * W + xx] = it.lz; } });
    // names in port order: F1, F2 … for room loops, B1 … for Bypass
    let nf = 0, nb = 0; const pre = mans.filter(q => q && q.c >= 0).length > 1 ? String.fromCharCode(65 + mi) + "-" : ""; for (const it of mine) it.tag = pre + (it.kind === "bypass" ? "B" + (++nb) : "F" + (++nf));
    const a0 = cells.length ? Math.min.apply(null, cells.map(q => horiz ? q[0] : q[1])) : (horiz ? x : y), a1 = cells.length ? Math.max.apply(null, cells.map(q => horiz ? q[0] : q[1])) : (horiz ? x : y);
    manInfo.push({ horiz, out, n, a: horiz ? [ox + (a0 - 0.5) * res, oy + (y + 0.5 - out * 0.9) * res] : [ox + (x + 0.5 - out * 0.9) * res, oy + (a0 - 0.5) * res], b: horiz ? [ox + (a1 + 1.5) * res, oy + (y + 0.5 - out * 0.9) * res] : [ox + (x + 0.5 - out * 0.9) * res, oy + (a1 + 1.5) * res] }); });
  // outer ports first: their pipes take the lanes next to the walls and the inner ones nest inside
  items.sort((a, b) => { if (a.m !== b.m) return a.m - b.m; const na = items.filter(q => q.m === a.m).length; return Math.abs(b.port - (na - 1) / 2) - Math.abs(a.port - (na - 1) / 2); });
  const obst = new Uint8Array(N), isT = new Uint8Array(N), cost = new Uint16Array(N);
  const prep = (it, thruWalls) => { for (let c = 0; c < N; c++) obst[c] = walk[c] ? 0 : 1; const Dw = dtCheb(obst, W, H), Do = dtCheb(occ, W, H), WD = Math.max(2, Math.round(TP / 2) + 2);   // a pair runs with its nearer pipe about 10 cm from a wall and one spacing from the pair beside it
    const wc = thruWalls ? 250 : set.crossWalls === false ? 0 : 90;
    for (let c = 0; c < N; c++) { if (!walk[c]) { cost[c] = ctx.blocked[c] ? 0 : wc; continue; } const lz = launch[c]; if (lz !== 0) { cost[c] = lz === it.lz ? 10 : 0; continue; } if (occ[c]) { cost[c] = 410; continue; }
      const dw = Dw[c], dn = Do[c]; cost[c] = 10 + (dw < WD ? (WD - dw) * 15 : 0) + (dn <= 1 ? 40 : dn < PP ? (PP - dn) * 3 : 0) + Math.min(12, Math.min(Math.max(dw - WD, 0), Math.max(dn - PP, 0))); } };
  const aim = (cells, p) => { isT.fill(0); let any = false; const Do = dtCheb(occ, W, H), free = cells.filter(c => Do[c] > 2 && launch[c] === 0), cs = startCorners(ctx, free, p);   // a corner of the area this loop will fill, so the pipes arrive exactly where the spiral starts
    for (const pt of cs) for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++) { const x = Math.round((pt[0] - ox) / res) + dx, y = Math.round((pt[1] - oy) / res) + dy; if (x >= 0 && y >= 0 && x < W && y < H) { const k = y * W + x; if (walk[k] && !occ[k] && launch[k] === 0) { isT[k] = 1; any = true; } } }
    if (!any) for (const c of cells) if (c >= 0 && walk[c] && !occ[c]) { isT[c] = 1; any = true; } if (!any) for (const c of cells) if (c >= 0) { isT[c] = 1; any = true; } return any; };
  for (const it of items) {
    prep(it);
    if (it.kind === "bypass") { isT.fill(0); let any = false; for (const c of it.target) if (c >= 0) { isT[c] = 1; any = true; } let cells = any && it.portCell >= 0 ? routePath(ctx, [it.portCell], isT, cost) : null; if (!cells && any && it.portCell >= 0) { prep(it, true); cells = routePath(ctx, [it.portCell], isT, cost); } if (cells) for (const c of cells) mark(c, 0); byp[it.loop] = cells ? openSimplify(cells.map(P)) : []; tags[it.loop] = it.tag; continue; }
    const s = strips[it.strip]; s.tag = it.tag; s.leads = []; let from = it.portCell;
    s.segs.forEach((sg, k) => { if (k) prep(it); const any = aim(sg.cells, sg.p); let cells = any && from >= 0 ? routePath(ctx, [from], isT, cost) : null; if (!cells && any && from >= 0) { prep(it, true); cells = routePath(ctx, [from], isT, cost); if (cells) s.wall = true; } if (cells) { for (const c of cells) mark(c, 0); from = cells[cells.length - 1]; (s.cellPaths = s.cellPaths || []).push(cells); } s.leads.push(cells ? openSimplify(cells.map(P)) : []); });
  }
  const through = new Float64Array(floor.rooms.length), leadOf = {}, mU = ctx.resCm / 100;
  for (const it of items) { if (it.kind !== "room") continue; const s = strips[it.strip], own = new Set(s.segs.map(q => q.room)); let n = 0; for (const cells of (s.cellPaths || [])) for (const c of cells) { n++; const ri = ctx.roomAt[c] - 1; if (ri >= 0 && !own.has(ri) && walk[c]) through[ri] += mU; }
    const first = (s.cellPaths && s.cellPaths[0]) ? s.cellPaths[0].length * mU : null; if (first != null) for (const q of s.segs) if (leadOf[q.room] == null || first < leadOf[q.room]) leadOf[q.room] = first; }
  // spirals in the cells that no transit pipe has taken
  const Docc = dtCheb(occ, W, H), spir = [];
  strips.forEach(s => { let drawn = 0, cov = 1; const segs = [];
    s.segs.forEach((sg, k) => { const free = sg.cells.filter(c => Docc[c] > 2 && launch[c] === 0); let lead = (s.leads && s.leads[k]) || [], E = lead.length ? lead[lead.length - 1] : null; const sp = spiralInCells(ctx, free, sg.p, E);
      if (sp && E && Math.hypot(sp.sup[0][0] - E[0], sp.sup[0][1] - E[1]) > 3 * sg.p * res) { const ep = edgePath(ctx, free, E, sp.sup[0]); if (ep && ep.length > 1) { lead = openSimplify(lead.concat(ep)); E = lead[lead.length - 1]; } }
      drawn += 2 * polyLen(lead); if (!sp) { segs.push({ lead, sup: [], ret: [] }); cov = 0; return; }
      drawn += polyLen(sp.sup) + polyLen(sp.ret) + (sp.ret.length ? Math.hypot(sp.sup[sp.sup.length - 1][0] - sp.ret[0][0], sp.sup[sp.sup.length - 1][1] - sp.ret[0][1]) : 0) + (E ? Math.hypot(E[0] - sp.sup[0][0], E[1] - sp.sup[0][1]) * 2 : 0);
      cov = Math.min(cov, sp.covered / Math.max(1, sg.cells.length)); segs.push({ lead, sup: sp.sup, ret: sp.ret }); });
    spir.push({ loop: s.loop, room: s.room, part: s.part, m: s.m, tag: s.tag, wall: !!s.wall, segs, lead: segs[0] ? segs[0].lead : [], sup: segs[0] ? segs[0].sup : [], ret: segs[0] ? segs[0].ret : [], drawn: drawn * cm / 100, covered: cov }); });
  return { byp, tags, spir, man: manInfo, tp: TP * res, launch: DEPTH * res, through, leadOf };
}

if (typeof module !== "undefined") module.exports = { parseDXF, kbDecode, bboxOf, polyArea, pointInPoly, centroid, guessRole, clusterPlans, suggestUnit, detectRooms, suggestZones, UNITS, insunitsToCm, simplify, packGeo, unpackGeo, nearestEdge, splitPoly, blockedArea, detectZones, ROOM_TYPES, UNHEATED_TYPES, typeFromName, mergePolys, planContext, evalManifold, rankManifolds, distField, pathTo, DEF_SET, rasterFloor, manifoldLen, routeAll };
