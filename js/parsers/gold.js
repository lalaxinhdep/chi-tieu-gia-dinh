// Đọc các lần mua vàng từ file: bảng tính (Excel/CSV), hóa đơn PDF, ảnh chụp hóa đơn.
// Kết quả là bản nháp để người dùng soát lại trước khi lưu: { date, type, qty, unit, price, place, note }.
// price = giá cho 1 đơn vị (unit). Mọi thứ chạy trên máy.
import { norm, parseMoney, parseDate } from '../util.js';
import { guessGoldType } from '../assets.js';

const SHOPS = [
  [/\bsjc\b|sai gon jewelry/, 'SJC'], [/\bpnj\b|phu nhuan/, 'PNJ'], [/\bdoji\b/, 'DOJI'],
  [/bao tin minh chau|btmc/, 'Bảo Tín Minh Châu'], [/bao tin manh hai|btmh/, 'Bảo Tín Mạnh Hải'],
  [/phu quy/, 'Phú Quý'], [/mi hong/, 'Mi Hồng'], [/ngoc tham/, 'Ngọc Thẩm'], [/kim thanh/, 'Kim Thành'],
];
export const guessShop = (text) => { const n = norm(text); return SHOPS.find(([re]) => re.test(n))?.[1] || ''; };

function unitOf(s) {
  const n = norm(s);
  if (/luong|\bcay\b|\btael\b/.test(n)) return 'luong';
  if (/\bgr?\b|gam|gram/.test(n)) return 'gram';
  if (/\bchi\b|\bphan\b/.test(n)) return 'chi';
  return '';
}

// ---------- Bảng tính ----------
const ROLES = [
  ['date', /^ngay|ngay mua|ngay giao dich|^date/],
  ['type', /loai vang|loai|san pham|ten hang|mat hang|hang hoa|^type/],
  ['unit', /^don vi|^dvt|^unit/],
  ['qty', /so luong|^sl\b|trong luong|khoi luong|^qty|quantity/],
  ['price', /don gia|gia mua|gia \/|^gia$|^price/],
  ['total', /thanh tien|tong tien|tong cong|^tong|^amount|^total/],
  ['place', /noi mua|cua hang|tiem|dia diem|^shop|^store/],
  ['note', /ghi chu|^note/],
];

/** rows: mảng các dòng (mỗi dòng là mảng ô). */
export function goldFromRows(rows) {
  for (let h = 0; h < Math.min(rows.length, 30); h++) {
    const heads = rows[h].map((c) => norm(c));
    const roles = {};
    const used = new Set();
    for (const [role, re] of ROLES) {
      const i = heads.findIndex((x, j) => !used.has(j) && x && x.length < 50 && re.test(x));
      if (i >= 0) { roles[role] = i; used.add(i); }
    }
    if (roles.qty == null || (roles.price == null && roles.total == null)) continue;
    const headUnit = unitOf(rows[h][roles.qty] || '') || unitOf(rows[h][roles.price] ?? '');
    const out = [];
    for (const row of rows.slice(h + 1)) {
      const g = (k) => (roles[k] != null ? String(row[roles[k]] ?? '').trim() : '');
      const qty = parseFloat(String(g('qty')).replace(',', '.').match(/\d+(\.\d+)?/)?.[0] || '');
      if (!qty) continue;
      const total = parseMoney(g('total'));
      let price = parseMoney(g('price'));
      if (!price && total) price = total / qty;
      if (!price) continue;
      const typeText = g('type');
      out.push({
        date: parseDate(row[roles.date]) || '',
        type: guessGoldType(typeText) || typeText,
        qty, unit: unitOf(g('unit')) || unitOf(g('qty')) || headUnit || 'chi',
        price, place: g('place') || guessShop(typeText), note: g('note'),
      });
    }
    if (out.length) return out;
  }
  return [];
}

// ---------- Hóa đơn (PDF / ảnh) ----------
// Không dùng \b: \b chỉ hiểu chữ ASCII nên không nhận ranh giới sau "chỉ", "lượng".
const QTY = /(\d+(?:[.,]\d+)?)\s*(chỉ|chi|lượng|luong|cây|cay|gam|gram|gr|g|phân|phan)(?![\p{L}\d])/iu;
const MONEY = /\d{1,3}(?:[.,]\d{3})+(?![\d])/g;
const TYPE_WORD = /vang|nhan|sjc|9999|24k|18k|14k|10k|trang suc|mieng/;

/** lines: [{ text, num }] — num là chữ đọc bằng mô hình số (ảnh), PDF thì giống text. */
export function goldFromLines(lines) {
  const all = lines.map((l) => l.text).join('\n');
  const date = (all.match(/\b\d{1,2}[/-]\d{1,2}[/-]\d{4}\b/) || [])[0];
  const place = guessShop(all);
  const items = [];
  lines.forEach((l, i) => {
    const t = `${l.text} ${l.num || ''}`;
    if (!TYPE_WORD.test(norm(l.text))) return;
    const q = (l.num || l.text).match(QTY) || l.text.match(QTY) || (lines[i + 1] && (lines[i + 1].num || lines[i + 1].text).match(QTY));
    if (!q) return;
    const qty = parseFloat(q[1].replace(',', '.'));
    const amounts = [...((l.num || l.text).match(MONEY) || []), ...((lines[i + 1]?.num || '').match(MONEY) || [])]
      .map(parseMoney).filter((v) => v >= 100000); // bỏ số lẻ không phải tiền
    if (!qty || !amounts.length) return;
    const total = Math.max(...amounts);
    // Có cả đơn giá và thành tiền: đơn giá × số lượng ≈ thành tiền.
    const unitPrice = amounts.find((a) => Math.abs(a * qty - total) <= Math.max(1000, total * 0.01) && a !== total);
    items.push({
      date: parseDate(date) || '', type: guessGoldType(t) || '', qty, unit: unitOf(q[2]) || 'chi',
      price: unitPrice || total / qty, place, note: l.text.trim().slice(0, 80),
    });
  });
  if (items.length) return items;
  // Không thấy dòng hàng rõ ràng: lấy số lượng và tổng tiền của cả hóa đơn.
  const q = all.match(QTY);
  const amounts = (lines.map((l) => l.num || l.text).join(' ').match(MONEY) || []).map(parseMoney).filter((v) => v >= 100000);
  if (q && amounts.length) {
    const qty = parseFloat(q[1].replace(',', '.'));
    return [{ date: parseDate(date) || '', type: guessGoldType(all) || '', qty, unit: unitOf(q[2]) || 'chi', price: Math.max(...amounts) / qty, place, note: '' }];
  }
  return [];
}

/** Ghép chữ PDF thành dòng theo tọa độ y. */
export function pdfLines(pages) {
  const out = [];
  for (const p of pages) {
    const rows = [];
    for (const it of p.items.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      const r = rows.find((x) => Math.abs(x.y - it.y) <= 3);
      if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] });
    }
    for (const r of rows) {
      const text = r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim();
      if (text) out.push({ text, num: text });
    }
  }
  return out;
}
