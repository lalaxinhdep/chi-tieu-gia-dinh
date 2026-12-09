// Tài sản: vàng và bất động sản. Phép tính giá vốn trung bình, lãi/lỗ theo giá thị trường nhập tay,
// giá trị ròng bất động sản (trừ dư nợ vay thế chấp), tiền cho thuê đã thu và tài sản ròng.
import { norm } from './util.js';
import { derived } from './loans.js';

export const GOLD_TYPES = [
  'Vàng miếng SJC', 'Nhẫn tròn trơn 9999', 'Vàng 24K (9999) trang sức', 'Vàng 18K (750)', 'Vàng 14K (585)', 'Vàng 10K (416)', 'Khác',
];
// 1 lượng (cây) = 10 chỉ; 1 chỉ = 3,75 gam.
export const UNITS = { chi: { label: 'chỉ', perChi: 1 }, luong: { label: 'lượng (cây)', perChi: 10 }, gram: { label: 'gam', perChi: 1 / 3.75 } };
export const toChi = (qty, unit) => qty * (UNITS[unit]?.perChi ?? 1);

/** Đoán loại vàng từ chữ (hóa đơn, bảng tính). */
export function guessGoldType(text) {
  const n = norm(text);
  if (/\bsjc\b/.test(n) && /mieng|vang mieng|1 ?luong|5 ?chi|2 ?chi|1 ?chi/.test(n)) return 'Vàng miếng SJC';
  if (/nhan|tron tron|ep vi|kim gia bao|rong thang long/.test(n)) return 'Nhẫn tròn trơn 9999';
  if (/\b18 ?k\b|\b750\b/.test(n)) return 'Vàng 18K (750)';
  if (/\b14 ?k\b|\b585\b/.test(n)) return 'Vàng 14K (585)';
  if (/\b10 ?k\b|\b416\b/.test(n)) return 'Vàng 10K (416)';
  if (/\b24 ?k\b|9999|99\.99|\b999\b/.test(n)) return /trang suc|day|lac|bong|vong/.test(n) ? 'Vàng 24K (9999) trang sức' : 'Nhẫn tròn trơn 9999';
  if (/\bsjc\b/.test(n)) return 'Vàng miếng SJC';
  return '';
}

/** Giá thị trường mới nhất của một loại vàng (giá / chỉ). */
export function latestPrice(prices, type) {
  return prices.filter((p) => p.type === type).sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
}

/** Tổng hợp vàng theo từng loại. */
export function goldSummary(assets) {
  const byType = new Map();
  for (const g of assets.gold) {
    const t = byType.get(g.type) || { type: g.type, qtyChi: 0, cost: 0, buys: [] };
    t.qtyChi += g.qtyChi;
    t.cost += g.qtyChi * g.priceChi;
    t.buys.push(g);
    byType.set(g.type, t);
  }
  const rows = [...byType.values()].map((t) => {
    const mkt = latestPrice(assets.goldPrices, t.type);
    const avgChi = t.qtyChi ? t.cost / t.qtyChi : 0;
    const value = mkt ? t.qtyChi * mkt.priceChi : null;
    return {
      ...t, avgChi, market: mkt, value,
      pnl: value == null ? null : value - t.cost,
      pnlPct: value == null || !t.cost ? null : ((value - t.cost) / t.cost) * 100,
      buys: t.buys.sort((a, b) => (a.date < b.date ? -1 : 1)),
    };
  }).sort((a, b) => b.cost - a.cost);
  const cost = rows.reduce((s, r) => s + r.cost, 0);
  const priced = rows.filter((r) => r.value != null);
  return {
    rows, cost,
    value: rows.reduce((s, r) => s + (r.value ?? r.cost), 0), // chưa có giá thị trường thì tính theo giá mua
    pnl: priced.length ? priced.reduce((s, r) => s + r.pnl, 0) : null,
    unpriced: rows.filter((r) => r.value == null).map((r) => r.type),
  };
}

// ---------- Bất động sản ----------
const ym = (d) => d.slice(0, 7);
const monthsIncl = (a, b) => { const [y1, m1] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1) + 1; };

/** Số tháng và số tiền cho thuê đã thu đến tháng hiện tại. rental: { from: 'YYYY-MM', to: 'YYYY-MM' | '', monthly }. */
export function rentCollected(rentals, now) {
  const cur = ym(now);
  let months = 0, total = 0, active = null;
  for (const r of rentals || []) {
    if (!r.from || !r.monthly) continue;
    const end = r.to && r.to < cur ? r.to : cur;
    const n = r.from > end ? 0 : monthsIncl(r.from, end);
    months += n;
    total += n * r.monthly;
    if (r.from <= cur && (!r.to || r.to >= cur)) active = r;
  }
  return { months, total, active };
}

export function propertySummary(p, loans, now) {
  const linked = (p.loanIds || []).map((id) => loans.find((l) => l.id === id)).filter(Boolean);
  const debt = linked.reduce((s, l) => s + (derived(l, now).balance || 0), 0);
  const value = p.marketValue ?? p.purchasePrice ?? 0;
  const rent = rentCollected(p.rentals, now);
  return {
    linked, debt, value,
    equity: value - debt,
    gain: p.marketValue != null && p.purchasePrice != null ? p.marketValue - p.purchasePrice : null,
    gainPct: p.marketValue != null && p.purchasePrice ? ((p.marketValue - p.purchasePrice) / p.purchasePrice) * 100 : null,
    rent,
    yieldPct: rent.active && value ? ((rent.active.monthly * 12) / value) * 100 : null,
  };
}
