// Real-looking shop goods for the 3D shelves. Each item gets a simple model of what it looks like
// (an elbow, a tee, a pipe bundle, a ball valve, a tap, a hose coil, a tool...), picked from its
// name and category, in the usual colours of that product. The model is scaled to fit its place.
import * as THREE from 'three';

const M = {};
function mat(color, metal = 0.05, rough = 0.6) {
  const k = color + metal + rough;
  return M[k] || (M[k] = new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough }));
}
const G = {};
function geo(key, make) { return G[key] || (G[key] = make()); }
function mesh(g, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; }

// colours people know from the shop
const BRASS = () => mat('#c9a243', 0.75, 0.3), CHROME = () => mat('#d9dde2', 0.95, 0.12), STEEL = () => mat('#8c949c', 0.7, 0.35);
const PLASTIC = { PPR: '#2f8f46', PEX: '#f4f4f1', AGR: '#1f2326', DRN: '#a3a8ad', FIT: '#c9a243', HOS: '#2f8f46', BTH: '#f4f4f1' };
function plastic(cat, id) {
  if (cat === 'PPR') return mat(id % 4 === 0 ? '#f1f1ee' : '#2f8f46', 0.02, 0.5);   // PPR comes green, sometimes white
  if (cat === 'DRN') return mat(id % 3 === 0 ? '#d98d3a' : '#a3a8ad', 0.02, 0.6);   // grey drain, some orange
  return mat(PLASTIC[cat] || '#d4d4d0', cat === 'FIT' ? 0.75 : 0.02, cat === 'FIT' ? 0.3 : 0.55);
}

// ---- shapes (built about 0.1 m big; scaled later) ----
function pipeEnd(m, r, len) { return geo('pe' + r + len, () => new THREE.CylinderGeometry(r * 1.18, r * 1.18, len, 18)); }
function elbow(m) {
  const g = new THREE.Group(), r = 0.022;
  const arc = mesh(geo('elb', () => new THREE.TorusGeometry(0.035, r, 12, 18, Math.PI / 2)), m); g.add(arc);
  const a = mesh(pipeEnd(m, r, 0.03), m, 0.035, -0.015, 0); g.add(a);
  const b = mesh(pipeEnd(m, r, 0.03), m, -0.015, 0.035, 0); b.rotation.z = Math.PI / 2; g.add(b);
  return g;
}
function tee(m) {
  const g = new THREE.Group(), r = 0.022;
  const run = mesh(geo('teer', () => new THREE.CylinderGeometry(r * 1.15, r * 1.15, 0.11, 18)), m); run.rotation.z = Math.PI / 2; g.add(run);
  g.add(mesh(geo('teeb', () => new THREE.CylinderGeometry(r * 1.15, r * 1.15, 0.055, 18)), m, 0, 0.03, 0));
  return g;
}
function coupling(m, hex) {
  const g = new THREE.Group();
  g.add(mesh(geo('cp', () => new THREE.CylinderGeometry(0.026, 0.026, 0.06, 18)), m));
  if (hex) g.add(mesh(geo('hx', () => new THREE.CylinderGeometry(0.034, 0.034, 0.02, 6)), BRASS(), 0, 0.02, 0));
  return g;
}
function pipes(m, n = 5) {
  const g = new THREE.Group();
  const cg = geo('pp', () => new THREE.CylinderGeometry(0.012, 0.012, 0.36, 12));
  for (let i = 0; i < n; i++) { const p = mesh(cg, m, (i % 3) * 0.026 - 0.026, 0.012 + Math.floor(i / 3) * 0.022, 0); p.rotation.x = Math.PI / 2; g.add(p); }
  return g;
}
function bigPipe(m) {
  const g = new THREE.Group();
  const dm = M['dbl' + m.color.getHexString()] || (M['dbl' + m.color.getHexString()] = Object.assign(m.clone(), { side: THREE.DoubleSide }));
  const p = mesh(geo('bp', () => new THREE.CylinderGeometry(0.05, 0.05, 0.36, 20, 1, true)), dm, 0, 0.05, 0); p.rotation.x = Math.PI / 2; g.add(p);
  return g;
}
function coil(m) {
  const g = new THREE.Group();
  const tg = geo('coil', () => new THREE.TorusGeometry(0.06, 0.012, 10, 28));
  for (let i = 0; i < 4; i++) { const t = mesh(tg, m, 0, 0.012 + i * 0.022, 0); t.rotation.x = Math.PI / 2; g.add(t); }
  return g;
}
function ballValve(lever) {
  const g = new THREE.Group();
  const body = mesh(geo('vb', () => new THREE.CylinderGeometry(0.022, 0.022, 0.08, 16)), BRASS()); body.rotation.z = Math.PI / 2; g.add(body);
  g.add(mesh(geo('vc', () => new THREE.SphereGeometry(0.03, 16, 12)), BRASS()));
  g.add(mesh(geo('vs', () => new THREE.CylinderGeometry(0.006, 0.006, 0.03, 8)), STEEL(), 0, 0.035, 0));
  g.add(mesh(geo('vl', () => new THREE.BoxGeometry(0.075, 0.008, 0.018)), mat(lever, 0.1, 0.5), 0.025, 0.05, 0));
  return g;
}
function tap(kind) {
  const g = new THREE.Group(), m = CHROME();
  g.add(mesh(geo('tb', () => new THREE.CylinderGeometry(0.02, 0.024, 0.07, 16)), m, 0, 0.035, 0));
  const sp = mesh(geo('ts', () => new THREE.TorusGeometry(0.035, 0.008, 8, 16, Math.PI)), m, 0.035, 0.07, 0); g.add(sp);
  g.add(mesh(geo('th', () => new THREE.BoxGeometry(0.012, 0.03, 0.03)), kind === 'mix' ? m : mat('#1e3a8a', 0.1, 0.4), 0, 0.085, 0));
  return g;
}
function shower() {
  const g = new THREE.Group();
  const h = mesh(geo('shh', () => new THREE.CylinderGeometry(0.008, 0.012, 0.12, 10)), mat('#f4f4f1', 0.1, 0.4), 0, 0.06, 0); g.add(h);
  g.add(mesh(geo('shd', () => new THREE.CylinderGeometry(0.03, 0.022, 0.015, 16)), CHROME(), 0, 0.125, 0));
  return g;
}
function disc(color, thin) {
  const g = new THREE.Group();
  const dg = geo('d' + thin, () => new THREE.CylinderGeometry(0.06, 0.06, thin ? 0.004 : 0.012, 28));
  for (let i = 0; i < 3; i++) g.add(mesh(dg, mat(color, 0.2, 0.6), 0, 0.004 + i * (thin ? 0.006 : 0.014), 0));
  g.add(mesh(geo('dh', () => new THREE.CylinderGeometry(0.012, 0.012, 0.045, 12)), mat('#20242a'), 0, 0.02, 0));
  return g;
}
function drillBits() {
  const g = new THREE.Group();
  g.add(mesh(geo('dbc', () => new THREE.BoxGeometry(0.12, 0.012, 0.05)), mat('#1f2937'), 0, 0.006, 0));
  const bg = geo('dbb', () => new THREE.CylinderGeometry(0.003, 0.003, 0.09, 8));
  for (let i = 0; i < 6; i++) { const b = mesh(bg, STEEL(), -0.045 + i * 0.018, 0.018, 0); b.rotation.z = Math.PI / 2; b.scale.y = 0.6 + i * 0.08; g.add(b); }
  return g;
}
function cardBox(color, stripe) {
  const g = new THREE.Group();
  g.add(mesh(geo('cb', () => new THREE.BoxGeometry(0.1, 0.07, 0.08)), mat(color, 0.02, 0.85), 0, 0.035, 0));
  g.add(mesh(geo('cbs', () => new THREE.BoxGeometry(0.102, 0.02, 0.082)), mat(stripe, 0.02, 0.7), 0, 0.045, 0));
  return g;
}
function screwBoxes() {
  const g = new THREE.Group();
  const bg = geo('sbx', () => new THREE.BoxGeometry(0.045, 0.035, 0.06));
  const cols = ['#1d4ed8', '#f4f4f1', '#dc2626'];
  for (let i = 0; i < 3; i++) g.add(mesh(bg, mat(cols[i], 0.02, 0.7), -0.05 + i * 0.05, 0.0175 + (i === 1 ? 0.035 : 0), 0));
  return g;
}
function hammer() {
  const g = new THREE.Group();
  const h = mesh(geo('hh', () => new THREE.CylinderGeometry(0.008, 0.009, 0.16, 10)), mat('#b7793e', 0.02, 0.7), 0, 0.01, 0); h.rotation.z = Math.PI / 2; g.add(h);
  const hd = mesh(geo('hd', () => new THREE.BoxGeometry(0.02, 0.022, 0.07)), STEEL(), 0.075, 0.012, 0); g.add(hd);
  return g;
}
function wrench() {
  const g = new THREE.Group();
  const s = mesh(geo('wr', () => new THREE.BoxGeometry(0.15, 0.006, 0.018)), CHROME(), 0, 0.003, 0); g.add(s);
  const r = mesh(geo('wrr', () => new THREE.TorusGeometry(0.016, 0.006, 8, 16)), CHROME(), 0.08, 0.003, 0); r.rotation.x = Math.PI / 2; g.add(r);
  return g;
}
function pliers() {
  const g = new THREE.Group();
  for (const s of [-1, 1]) { const a = mesh(geo('pla', () => new THREE.BoxGeometry(0.11, 0.008, 0.012)), mat('#dc2626', 0.05, 0.5), -0.02, 0.004, s * 0.01); a.rotation.y = s * 0.12; g.add(a); }
  g.add(mesh(geo('plh', () => new THREE.BoxGeometry(0.05, 0.01, 0.02)), STEEL(), 0.06, 0.005, 0));
  return g;
}
function screwdriver() {
  const g = new THREE.Group();
  const h = mesh(geo('sdh', () => new THREE.CylinderGeometry(0.012, 0.012, 0.06, 12)), mat('#eab308', 0.02, 0.5), -0.04, 0.012, 0); h.rotation.z = Math.PI / 2; g.add(h);
  const b = mesh(geo('sdb', () => new THREE.CylinderGeometry(0.003, 0.003, 0.09, 8)), STEEL(), 0.035, 0.012, 0); b.rotation.z = Math.PI / 2; g.add(b);
  return g;
}
function tapeMeasure() {
  const g = new THREE.Group();
  const t = mesh(geo('tm', () => new THREE.CylinderGeometry(0.035, 0.035, 0.025, 20)), mat('#facc15', 0.05, 0.5), 0, 0.035, 0); t.rotation.x = Math.PI / 2; g.add(t);
  return g;
}
function saw() {
  const g = new THREE.Group();
  g.add(mesh(geo('swb', () => new THREE.BoxGeometry(0.22, 0.05, 0.003)), STEEL(), 0, 0.03, 0));
  g.add(mesh(geo('swh', () => new THREE.BoxGeometry(0.05, 0.05, 0.015)), mat('#dc2626', 0.05, 0.5), -0.13, 0.035, 0));
  return g;
}
function shovel() {
  const g = new THREE.Group();
  const h = mesh(geo('svh', () => new THREE.CylinderGeometry(0.008, 0.008, 0.3, 8)), mat('#b7793e', 0.02, 0.7), 0, 0.01, 0); h.rotation.z = Math.PI / 2; g.add(h);
  g.add(mesh(geo('svb', () => new THREE.BoxGeometry(0.09, 0.006, 0.08)), mat('#334155', 0.5, 0.4), 0.18, 0.006, 0));
  return g;
}
function can(color, tall) {
  const g = new THREE.Group();
  g.add(mesh(geo('can' + tall, () => new THREE.CylinderGeometry(0.025, 0.025, tall ? 0.12 : 0.08, 16)), mat(color, 0.4, 0.4), 0, tall ? 0.06 : 0.04, 0));
  g.add(mesh(geo('cant', () => new THREE.CylinderGeometry(0.01, 0.012, 0.02, 10)), mat('#f4f4f1'), 0, tall ? 0.13 : 0.09, 0));
  return g;
}
function paintBucket(color) {
  const g = new THREE.Group();
  g.add(mesh(geo('pbk', () => new THREE.CylinderGeometry(0.05, 0.045, 0.09, 20)), mat('#f4f4f1', 0.05, 0.5), 0, 0.045, 0));
  g.add(mesh(geo('pbl', () => new THREE.CylinderGeometry(0.051, 0.051, 0.03, 20)), mat(color, 0.05, 0.5), 0, 0.055, 0));
  return g;
}
function brush() {
  const g = new THREE.Group();
  g.add(mesh(geo('brb', () => new THREE.BoxGeometry(0.06, 0.04, 0.012)), mat('#7c5a3a', 0.02, 0.9), 0, 0.02, 0));
  g.add(mesh(geo('brh', () => new THREE.BoxGeometry(0.02, 0.07, 0.014)), mat('#b7793e', 0.02, 0.7), 0, 0.075, 0));
  return g;
}
function roller() {
  const g = new THREE.Group();
  const r = mesh(geo('rlr', () => new THREE.CylinderGeometry(0.02, 0.02, 0.1, 14)), mat('#f5f5f4', 0.02, 0.95), 0, 0.02, 0); r.rotation.z = Math.PI / 2; g.add(r);
  g.add(mesh(geo('rlh', () => new THREE.BoxGeometry(0.012, 0.09, 0.012)), mat('#dc2626', 0.05, 0.5), 0.055, 0.06, 0));
  return g;
}
function bulb() {
  const g = new THREE.Group();
  g.add(mesh(geo('blb', () => new THREE.SphereGeometry(0.03, 16, 12)), mat('#fbfbf6', 0.02, 0.3), 0, 0.055, 0));
  g.add(mesh(geo('blc', () => new THREE.CylinderGeometry(0.014, 0.014, 0.025, 12)), STEEL(), 0, 0.02, 0));
  return g;
}
function tapeRolls(color) {
  const g = new THREE.Group();
  const tg = geo('tpr', () => new THREE.TorusGeometry(0.025, 0.012, 10, 20));
  for (let i = 0; i < 3; i++) { const t = mesh(tg, mat(i === 1 ? '#1f2937' : color, 0.02, 0.5), -0.04 + i * 0.04, 0.037, 0); g.add(t); }
  return g;
}
function extension() {
  const g = new THREE.Group();
  g.add(mesh(geo('exb', () => new THREE.BoxGeometry(0.12, 0.03, 0.045)), mat('#f4f4f1', 0.02, 0.5), 0, 0.015, 0));
  const c = mesh(geo('exc', () => new THREE.TorusGeometry(0.035, 0.006, 8, 20)), mat('#1f2937'), 0.0, 0.04, 0); c.rotation.x = Math.PI / 2; g.add(c);
  return g;
}
function padlock() {
  const g = new THREE.Group();
  g.add(mesh(geo('plb', () => new THREE.BoxGeometry(0.05, 0.045, 0.022)), BRASS(), 0, 0.0225, 0));
  g.add(mesh(geo('pls', () => new THREE.TorusGeometry(0.017, 0.005, 8, 16, Math.PI)), CHROME(), 0, 0.045, 0));
  return g;
}
function gloves() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) g.add(mesh(geo('glv', () => new THREE.BoxGeometry(0.09, 0.012, 0.06)), mat(i % 2 ? '#f97316' : '#64748b', 0.02, 0.9), 0, 0.006 + i * 0.013, 0));
  return g;
}
function rope() {
  const g = new THREE.Group();
  const t = mesh(geo('rp', () => new THREE.TorusGeometry(0.05, 0.02, 10, 24)), mat('#eab308', 0.02, 0.9), 0, 0.02, 0); t.rotation.x = Math.PI / 2; g.add(t);
  return g;
}
function pump() {
  const g = new THREE.Group();
  const mo = mesh(geo('pm', () => new THREE.CylinderGeometry(0.04, 0.04, 0.1, 18)), mat('#1d4ed8', 0.3, 0.4), -0.02, 0.045, 0); mo.rotation.z = Math.PI / 2; g.add(mo);
  g.add(mesh(geo('ph', () => new THREE.CylinderGeometry(0.035, 0.035, 0.04, 18)), STEEL(), 0.05, 0.045, 0));
  g.add(mesh(geo('pbs', () => new THREE.BoxGeometry(0.12, 0.01, 0.06)), mat('#1f2937'), 0, 0.005, 0));
  return g;
}
function strainer() {
  const g = new THREE.Group();
  g.add(mesh(geo('st', () => new THREE.CylinderGeometry(0.04, 0.03, 0.012, 20)), CHROME(), 0, 0.006, 0));
  g.add(mesh(geo('stc', () => new THREE.CylinderGeometry(0.02, 0.02, 0.03, 14)), mat('#a3a8ad', 0.02, 0.6), 0, -0.01, 0));
  return g;
}
function siliconeTube() {
  const g = new THREE.Group();
  const t = mesh(geo('sil', () => new THREE.CylinderGeometry(0.022, 0.022, 0.15, 14)), mat('#f4f4f1', 0.02, 0.5), 0, 0.022, 0); t.rotation.z = Math.PI / 2; g.add(t);
  const n = mesh(geo('siln', () => new THREE.ConeGeometry(0.008, 0.05, 10)), mat('#f4f4f1'), 0.1, 0.022, 0); n.rotation.z = -Math.PI / 2; g.add(n);
  return g;
}

// which model for which item: by the words in its name first, then by its category
const RULES = [
  [/كوع|elbow/i, (it) => elbow(plastic(it.cat, it.id))],
  [/تاي|tee\b/i, (it) => tee(plastic(it.cat, it.id))],
  [/قسطل|pipe/i, (it) => (it.cat === 'DRN' ? bigPipe(plastic(it.cat, it.id)) : pipes(plastic(it.cat, it.id)))],
  [/نبريش|hose/i, (it) => coil(mat(it.cat === 'AGR' ? '#1f2326' : it.id % 2 ? '#2f8f46' : '#eab308', 0.02, 0.55))],
  [/سكر|اكرة|valve/i, (it) => ballValve(it.id % 3 ? '#dc2626' : '#eab308')],
  [/شطاف|دوش|shower/i, () => shower()],
  [/حنفية|خلاط|mixer|faucet|tap\b/i, (it) => tap(/خلاط/.test(it.name) ? 'mix' : '')],
  [/مصفاية|ريغار/i, () => strainer()],
  [/ادبتر|وصل|مخالف|ركور|رباط|لزمة|جلبة|نبل|سدة|قطع/i, (it) => coupling(it.cat === 'PPR' || it.cat === 'DRN' || it.cat === 'AGR' || it.cat === 'PEX' ? plastic(it.cat, it.id) : BRASS(), it.cat === 'PPR' || it.cat === 'PEX' || /ركور|ادبتر/.test(it.name))],
  [/براغي|برغي|مسامير|عزقة|رولبو|خابور|انجاصة|تيج/i, () => screwBoxes()],
  [/شاكوش|مطرقة|hammer/i, () => hammer()],
  [/مفتاح|wrench|spanner/i, () => wrench()],
  [/بنسة|كماشة|pliers/i, () => pliers()],
  [/مفك|ازميل|مشحاف/i, () => screwdriver()],
  [/متر\b|tape measure/i, () => tapeMeasure()],
  [/منشار|saw/i, () => saw()],
  [/مجرفة|مجرود|رفش|معول|عصا|shovel/i, () => shovel()],
  [/ريشة|مقدح|bit/i, () => drillBits()],
  [/ديسك|حجر|طارة|disc/i, (it) => disc(/حجر/.test(it.name) ? '#6b7280' : '#1f2937', true)],
  [/ورق|sand/i, () => disc('#b45309', true)],
  [/سبراي|spray|زيت/i, (it) => can(it.id % 2 ? '#dc2626' : '#1d4ed8', true)],
  [/سليكون|خرطوشة|silicone/i, () => siliconeTube()],
  [/فرشاية|brush/i, () => brush()],
  [/رول|roller/i, () => roller()],
  [/بوية|بيو|دهان|paint/i, (it) => paintBucket(it.id % 2 ? '#2563eb' : '#dc2626')],
  [/لمبة|bulb|lamp/i, () => bulb()],
  [/شريط|تيب|تفلون|tape/i, (it) => tapeRolls(/تفلون/.test(it.name) ? '#f4f4f1' : '#1d4ed8')],
  [/وصلة|فيش|extension/i, () => extension()],
  [/قفل|lock/i, () => padlock()],
  [/كفوف|gloves/i, () => gloves()],
  [/حبل|خيط|rope/i, () => rope()],
  [/طلمبة|طرمبة|بامب|موتار|pump/i, () => pump()],
];
const BY_CAT = {
  PPR: (it) => coupling(plastic('PPR', it.id), true), PEX: (it) => coupling(plastic('PEX', it.id), true), AGR: (it) => coupling(plastic('AGR', it.id)),
  DRN: (it) => elbow(plastic('DRN', it.id)), FIT: () => coupling(BRASS(), true), VLV: () => ballValve('#dc2626'), TAP: () => tap(''),
  HOS: () => coil(mat('#2f8f46', 0.02, 0.55)), PMP: () => pump(), FIX: () => screwBoxes(), HND: () => wrench(), PWR: () => cardBox('#facc15', '#1f2937'),
  GRD: () => shovel(), PNT: (it) => paintBucket(it.id % 2 ? '#2563eb' : '#16a34a'), ELC: () => extension(), LCK: () => padlock(), SAF: () => gloves(),
  BTH: () => cardBox('#f4f4f1', '#0ea5e9'), HRD: () => cardBox('#111827', '#facc15'),
};

const tmpBox = new THREE.Box3(), tmpV = new THREE.Vector3();
// slot: how much room the item has (w along the shelf, h up, d into the shelf), in metres
export function makeItem(it, slot) {
  let g = null;
  const name = (it.name || '') + ' ' + (it.en || '');
  for (const [re, f] of RULES) if (re.test(name)) { g = f(it); break; }
  if (!g) g = (BY_CAT[it.cat] || (() => cardBox('#c9a574', '#8b6b43')))(it);
  // more than a few in stock: show a small pile (2 or 3 of them)
  const copies = it.qty >= 20 ? 3 : it.qty >= 4 ? 2 : 1;
  const out = new THREE.Group();
  tmpBox.setFromObject(g); tmpBox.getSize(tmpV);
  const size = { x: Math.max(tmpV.x, 0.01), y: Math.max(tmpV.y, 0.01), z: Math.max(tmpV.z, 0.01) };
  const across = slot.w / copies;
  const k = Math.min(across * 0.92 / size.x, slot.h / size.y, slot.d / size.z, 1.4);
  for (let c = 0; c < copies; c++) {
    const one = c === 0 ? g : g.clone();
    one.scale.setScalar(k);
    one.position.set(-slot.w / 2 + across * (c + 0.5) - (tmpBox.min.x + size.x / 2) * k, -tmpBox.min.y * k, -(tmpBox.min.z + size.z / 2) * k + (c % 2 ? slot.d * 0.12 : 0));
    one.rotation.y = c % 2 ? 0.25 : 0;
    out.add(one);
  }
  out.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; m.userData = { item: it.id }; } });
  return out;
}
