// Giao diện mục Tài sản: tài sản ròng, vàng (giá vốn, biểu đồ so với giá thị trường, nhập từ file), bất động sản, xuất báo cáo.
import * as store from './store.js';
import { GOLD_TYPES, UNITS, toChi, goldSummary, latestPrice, propertySummary } from './assets.js';
import { derived, loanTitle, today } from './loans.js';
import { cardSummaries } from './cards.js';
import { savingsReport } from './reports.js';
import { esc, fmtMoney, fmtDate, parseMoney, parseDate } from './util.js';

const $ = (s) => document.querySelector(s);
let ctx = null; // { getTxs, toast, confirmBox, askSecret }
let reviews = []; // các lần mua vàng đọc từ file, chờ soát
let chartType = '';

export function initAssets(c) { ctx = c; }
export function resetAssetsUi() { reviews = []; chartType = ''; }

const money = (n) => (n == null ? '—' : `${fmtMoney(n)} đ`);
const signed = (n) => (n == null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtMoney(Math.abs(n))} đ`);
const pct = (n) => (n == null ? '' : ` (${n > 0 ? '+' : ''}${n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%)`);
const tr = (n) => `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`;
const num = (n, d = 2) => (+n).toLocaleString('vi-VN', { maximumFractionDigits: d });
const fmtQty = (chi) => (chi >= 10 ? `${num(chi)} chỉ (${num(chi / 10, 3)} lượng)` : `${num(chi)} chỉ`);
const cls = (n) => (n > 0 ? 'in' : n < 0 ? 'out' : '');
const monthIn = (v) => (/^\d{4}-\d{2}$/.test(v) ? v : '');
const fmtMonth = (v) => (v ? v.split('-').reverse().join('/') : '');

// ---------- Tài sản ròng ----------
export function netWorth() {
  const now = today();
  const txs = ctx.getTxs();
  const a = store.data.assets;
  const gold = goldSummary(a);
  const props = a.properties.map((p) => ({ p, s: propertySummary(p, store.data.loans, now) }));
  const realEstate = props.reduce((s, x) => s + x.s.value, 0);
  const savings = savingsReport(txs, store.data.savings, '')?.end ?? 0;
  const loans = store.data.loans.reduce((s, l) => s + (derived(l, now).balance || 0), 0);
  const cards = cardSummaries(txs, now).filter((c) => c.status === 'due').reduce((s, c) => s + (c.statement.balance || 0) - c.paid, 0);
  const assets = gold.value + realEstate + savings;
  const debts = loans + cards;
  return { gold, props, realEstate, savings, loans, cards, assets, debts, net: assets - debts };
}

/** Thẻ ngắn ở Tổng quan. */
export function assetsOverviewCard() {
  const a = store.data.assets;
  if (!a.gold.length && !a.properties.length) return '';
  const w = netWorth();
  return `<div class="card">
      <div class="row-between"><h2>Tài sản ròng</h2><button class="btn small" type="button" data-goassets>Xem chi tiết</button></div>
      <dl class="stats"><div><dt>Tổng tài sản</dt><dd>${money(w.assets)}</dd></div><div><dt>Tổng nợ</dt><dd class="out">${money(w.debts)}</dd></div><div><dt>Tài sản ròng</dt><dd>${money(w.net)}</dd></div></dl>
    </div>`;
}

export function renderAssets() {
  const w = netWorth();
  const a = store.data.assets;
  $('#assetsBody').innerHTML = `
    <div class="row-between wrap no-print"><h2>Tài sản</h2>
      <div class="actions"><button class="btn small" type="button" data-export>⬇ Xuất Excel</button><button class="btn small" type="button" data-print>🖨 In / Lưu PDF</button></div></div>
    <h2 class="print-only">Báo cáo tài sản · ${fmtDate(today())}</h2>
    <dl class="kpis">
      <div class="card kpi"><dt>Tổng tài sản</dt><dd>${fmtMoney(w.assets)}</dd></div>
      <div class="card kpi"><dt>Tổng nợ</dt><dd class="out">${fmtMoney(w.debts)}</dd></div>
      <div class="card kpi net"><dt>Tài sản ròng</dt><dd>${fmtMoney(w.net)}</dd></div>
    </dl>
    <div class="card">
      <table class="tx party nw"><tbody>
        <tr><td>Vàng${w.gold.unpriced.length ? ' <span class="detail">(loại chưa nhập giá thị trường tính theo giá mua)</span>' : ''}</td><td class="amt">${money(w.gold.value)}</td></tr>
        <tr><td>Bất động sản <span class="detail">(giá thị trường bạn nhập)</span></td><td class="amt">${money(w.realEstate)}</td></tr>
        <tr><td>Tiết kiệm <span class="detail">(số dư tính ở Tổng quan)</span></td><td class="amt">${money(w.savings)}</td></tr>
        <tr><td>Dư nợ khoản vay</td><td class="amt out">−${fmtMoney(w.loans)} đ</td></tr>
        <tr><td>Thẻ tín dụng phải trả</td><td class="amt out">−${fmtMoney(w.cards)} đ</td></tr>
        <tr class="total"><td><b>Tài sản ròng</b></td><td class="amt"><b>${money(w.net)}</b></td></tr>
      </tbody></table>
      <p class="small muted">Tài khoản thanh toán chưa được tính vì sao kê không luôn có số dư mới nhất.</p>
    </div>
    ${goldSection(w.gold, a)}
    ${propertySection(w.props)}`;
}

// ---------- Vàng ----------
function goldSection(g, a) {
  const types = g.rows.map((r) => r.type);
  if (!types.includes(chartType)) chartType = types[0] || '';
  const sel = g.rows.find((r) => r.type === chartType);
  const totalChi = g.rows.reduce((s, r) => s + r.qtyChi, 0);
  const rows = g.rows.map((r) => `<tr>
      <td><div class="main">${esc(r.type)}</div><div class="detail">${fmtQty(r.qtyChi)} · ${r.buys.length} lần mua</div>
        <div class="detail">Thị trường: ${r.market ? `<b>${tr(r.market.priceChi * 10)}</b>/lượng (${fmtDate(r.market.date)})` : 'chưa nhập giá'}</div></td>
      <td class="amt">${tr(r.avgChi * 10)}<div class="detail">vốn ${tr(r.cost)}</div></td>
      <td class="amt ${cls(r.pnl)}">${r.pnl == null ? '—' : `${r.pnl > 0 ? '+' : r.pnl < 0 ? '−' : ''}${tr(Math.abs(r.pnl))}`}<div class="detail">${r.pnlPct == null ? '' : `${r.pnlPct > 0 ? '+' : ''}${num(r.pnlPct, 1)}%`}</div></td>
    </tr>`).join('');
  const buys = a.gold.slice().sort((x, y) => (x.date < y.date ? 1 : -1)).map((b) => `<tr>
      <td class="date">${fmtDate(b.date)}</td>
      <td><div class="main">${esc(b.type)}</div><div class="detail">${esc([b.place, b.note].filter(Boolean).join(' · '))}</div></td>
      <td class="amt">${fmtQty(b.qtyChi)}<div class="detail">${tr(b.priceChi * 10)}/lượng</div></td>
      <td class="amt">${fmtMoney(b.qtyChi * b.priceChi)}<div class="no-print"><button class="link small" type="button" data-goldedit="${esc(b.id)}">Sửa</button> · <button class="link small" type="button" data-golddel="${esc(b.id)}">Xóa</button></div></td>
    </tr>`).join('');
  const priceTypes = [...new Set([...types, ...a.goldPrices.map((p) => p.type)])];
  const priceHist = a.goldPrices.slice().sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 30).map((p) => `<div class="list-row">
      <div>${fmtDate(p.date)} · ${esc(p.type)}</div><div><b>${fmtMoney(p.priceChi * 10)}</b>/lượng <button class="link small no-print" type="button" data-pricedel="${esc(p.id)}">Xóa</button></div></div>`).join('');

  return `<section class="card asset-sec">
    <div class="row-between wrap"><h2>🪙 Vàng</h2>
      <div class="actions no-print"><label class="btn small">📄 Nhập từ file<input type="file" accept=".xlsx,.xls,.csv,.pdf,application/pdf,image/*" data-goldfile hidden></label>
      <button class="btn small primary" type="button" data-goldadd>+ Thêm lần mua</button></div></div>
    <p class="small muted no-print">Nhập tay, hoặc từ file Excel/CSV (cột ngày, loại vàng, số lượng, đơn giá…), hóa đơn PDF, ảnh chụp hóa đơn. Mọi thứ đọc trên máy, không gửi đi đâu.</p>
    ${reviews.map(reviewCard).join('')}
    ${g.rows.length ? `
      <dl class="stats">
        <div><dt>Tổng số lượng</dt><dd>${fmtQty(totalChi)}</dd></div>
        <div><dt>Tổng vốn</dt><dd>${money(g.cost)}</dd></div>
        <div><dt>Giá trị thị trường</dt><dd>${money(g.value)}</dd></div>
        <div><dt>Lãi / lỗ</dt><dd class="${cls(g.pnl)}">${signed(g.pnl)}${g.cost && g.pnl != null ? pct((g.pnl / g.cost) * 100) : ''}</dd></div>
      </dl>
      ${g.unpriced.length ? `<p class="notice small">Chưa có giá thị trường cho: ${esc(g.unpriced.join(', '))}. Nhập ở mục "Giá thị trường" bên dưới để tính lãi/lỗ.</p>` : ''}
      <table class="tx party"><thead><tr><th>Loại</th><th class="amt">Giá vốn TB/lượng</th><th class="amt">Lãi/lỗ</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="chart gold-chart">
        <div class="row-between wrap"><h3>Giá mua so với giá thị trường</h3>
          ${types.length > 1 ? `<select data-charttype aria-label="Loại vàng">${types.map((t) => `<option ${t === chartType ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` : `<span class="small muted">${esc(chartType)}</span>`}</div>
        ${goldChart(sel, a.goldPrices.filter((p) => p.type === chartType))}
      </div>
      <details class="loan-sec" open><summary>Các lần mua (${a.gold.length})</summary>
        <div class="scroll-table"><table class="tx sched"><thead><tr><th>Ngày</th><th>Loại · nơi mua</th><th class="amt">Số lượng · giá</th><th class="amt">Thành tiền</th></tr></thead><tbody>${buys}</tbody></table></div>
      </details>` : '<p class="empty">Chưa có lần mua vàng nào.</p>'}
    <details class="loan-sec no-print-collapse"${g.unpriced.length ? ' open' : ''}><summary>Giá thị trường (nhập tay)</summary>
      <p class="small muted">Nhập giá tiệm <b>mua vào</b> (giá bạn bán được) theo lượng, xem trên bảng giá của SJC, PNJ, DOJI… Mỗi lần nhập được lưu lại để vẽ diễn biến giá.</p>
      <form class="price-form no-print" data-priceform>
        <label class="field">Loại vàng<input name="type" list="goldTypes" value="${esc(chartType || GOLD_TYPES[0])}" autocomplete="off"></label>
        <label class="field">Giá / lượng (đ)<input name="price" inputmode="numeric" autocomplete="off" placeholder="Ví dụ 85.000.000"></label>
        <label class="field">Ngày<input name="date" type="date" value="${today()}"></label>
        <div class="actions"><button class="btn small primary" type="submit">Lưu giá</button></div>
      </form>
      ${priceTypes.length ? `<div class="chips">${priceTypes.map((t) => { const p = latestPrice(a.goldPrices, t); return `<span class="chip">${esc(t)}: ${p ? `${tr(p.priceChi * 10)} (${fmtDate(p.date)})` : 'chưa có'}</span>`; }).join('')}</div>` : ''}
      ${priceHist ? `<div class="price-hist">${priceHist}</div>` : ''}
    </details>
  </section>`;
}

function niceStep(range) {
  const raw = range / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw);
}

/** Một trục: giá/lượng theo thời gian. Chấm = lần mua, đường liền = giá thị trường bạn nhập, nét đứt = giá vốn trung bình. */
function goldChart(sel, prices) {
  if (!sel) return '';
  const now = today();
  const buys = sel.buys.map((b) => ({ d: b.date, v: b.priceChi * 10, b }));
  const mk = prices.slice().sort((a, b) => (a.date < b.date ? -1 : 1)).map((p) => ({ d: p.date, v: p.priceChi * 10 }));
  const pts = [...buys, ...mk];
  const dates = pts.map((p) => p.d).filter(Boolean).concat(now).sort();
  const t0 = Date.parse(dates[0]), t1 = Math.max(Date.parse(dates.at(-1)), t0 + 30 * 864e5);
  const avg = sel.avgChi * 10;
  const vals = pts.map((p) => p.v).concat(avg);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < hi * 0.04) { lo -= hi * 0.03; hi += hi * 0.03; }
  const step = niceStep(hi - lo);
  const vMin = lo, vMax = hi;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  // Chừa khoảng trống để điểm không nằm sát mép trục.
  if (vMin - lo < step * 0.2) lo -= step;
  if (hi - vMax < step * 0.2) hi += step;
  const W = Math.round(Math.max(300, Math.min(640, window.innerWidth - 64))), H = 240, L = 54, R = 40, T = 12, B = 26;
  const PAD = 14;
  const x = (d) => L + PAD + ((Date.parse(d) - t0) / (t1 - t0)) * (W - L - R - PAD * 2);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let grid = '';
  for (let v = lo; v <= hi + 1; v += step) grid += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${tr(v)}</text>`;
  const ticks = [dates[0], dates.at(-1)].map((d, i) => `<text x="${i ? W - R : L}" y="${H - 8}" text-anchor="${i ? 'end' : 'start'}">${fmtDate(d)}</text>`).join('');
  // Giá thị trường: đường bậc thang tới hôm nay.
  let line = '';
  if (mk.length) {
    const path = mk.map((p, i) => `${i ? `H${x(p.d)} V${y(p.v)}` : `M${x(p.d)} ${y(p.v)}`}`).join(' ') + ` H${x(now)}`;
    line = `<path class="g-mkt" d="${path}"/>${mk.map((p) => `<circle class="g-mkt-pt" cx="${x(p.d)}" cy="${y(p.v)}" r="4"/><circle class="hit" cx="${x(p.d)}" cy="${y(p.v)}" r="10" data-tip="${esc(`Giá thị trường ${fmtDate(p.d)}|${fmtMoney(p.v)} đ/lượng`)}"/>`).join('')}
      <text class="g-lbl" x="${x(now) + 4}" y="${y(mk.at(-1).v) + 4}">${tr(mk.at(-1).v)}</text>`;
  }
  const avgLine = `<line class="g-avg" x1="${L}" x2="${W - R}" y1="${y(avg)}" y2="${y(avg)}"/><text class="g-lbl" x="${W - R + 4}" y="${y(avg) + 4}">TB</text>`;
  const dots = buys.map((p) => `<circle class="g-buy" cx="${x(p.d)}" cy="${y(p.v)}" r="5"/><circle class="hit" cx="${x(p.d)}" cy="${y(p.v)}" r="11" data-tip="${esc(`Mua ${fmtDate(p.d)}|${fmtQty(p.b.qtyChi)} · ${fmtMoney(p.v)} đ/lượng${p.b.place ? `|${p.b.place}` : ''}`)}"/>`).join('');
  return `<div class="legend"><span><i style="background:var(--s-out);border-radius:50%"></i>Lần mua</span><span><i style="background:var(--s-in)"></i>Giá thị trường</span><span><i class="dash"></i>Giá vốn trung bình ${tr(avg)}</span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Giá mua vàng so với giá thị trường">${grid}${ticks}${avgLine}${line}${dots}</svg>
    ${mk.length ? '' : '<p class="small muted">Chưa có giá thị trường cho loại này. Nhập ở mục "Giá thị trường" để vẽ đường so sánh.</p>'}
    <details class="table-view"><summary>Xem dạng bảng</summary><table><thead><tr><th>Ngày</th><th>Loại điểm</th><th>Giá / lượng</th></tr></thead>
      <tbody>${pts.slice().sort((a, b) => (a.d < b.d ? -1 : 1)).map((p) => `<tr><td>${fmtDate(p.d)}</td><td>${p.b ? 'Mua' : 'Thị trường'}</td><td>${fmtMoney(p.v)}</td></tr>`).join('')}</tbody></table></details>`;
}

// Form một lần mua vàng.
function openGoldForm(item = {}) {
  const unit = item.qtyChi && item.qtyChi % 10 === 0 ? 'luong' : 'chi';
  const per = UNITS[unit].perChi;
  openDialog(item.id ? 'Sửa lần mua vàng' : 'Thêm lần mua vàng', `
    <label class="field">Ngày mua<input name="date" type="date" value="${esc(item.date || today())}"></label>
    <label class="field">Loại vàng<input name="type" list="goldTypes" value="${esc(item.type || '')}" placeholder="Ví dụ: Nhẫn tròn trơn 9999" autocomplete="off"></label>
    <label class="field">Số lượng<input name="qty" inputmode="decimal" value="${item.qtyChi ? num(item.qtyChi / per, 4) : ''}" autocomplete="off"></label>
    <label class="field">Đơn vị<select name="unit">${Object.entries(UNITS).map(([k, u]) => `<option value="${k}" ${k === unit ? 'selected' : ''}>${u.label}</option>`).join('')}</select></label>
    <label class="field">Giá mua / 1 đơn vị (đ)<input name="price" inputmode="numeric" value="${item.priceChi ? fmtMoney(item.priceChi * per) : ''}" autocomplete="off"></label>
    <label class="field">Hoặc tổng tiền (đ)<input name="total" inputmode="numeric" autocomplete="off" placeholder="Để trống nếu đã nhập giá"></label>
    <label class="field">Nơi mua<input name="place" value="${esc(item.place || '')}" placeholder="Ví dụ: PNJ Quận 3" autocomplete="off"></label>
    <label class="field">Ghi chú<input name="note" value="${esc(item.note || '')}" autocomplete="off"></label>`, async (f) => {
    const qty = parseFloat(f.qty.value.replace(',', '.'));
    const u = UNITS[f.unit.value];
    let price = parseMoney(f.price.value);
    const total = parseMoney(f.total.value);
    if (!price && total && qty) price = total / qty;
    if (!qty || !price || !f.type.value.trim()) { ctx.toast('Cần loại vàng, số lượng và giá (hoặc tổng tiền).'); return false; }
    await store.saveAsset('gold', { ...item, date: parseDate(f.date.value) || today(), type: f.type.value.trim(), qtyChi: toChi(qty, f.unit.value), priceChi: price / u.perChi, place: f.place.value.trim(), note: f.note.value.trim() });
    ctx.toast('Đã lưu lần mua vàng.');
    return true;
  });
}

// ---------- Nhập vàng từ file ----------
async function importGoldFile(f) {
  ctx.toast(`Đang đọc "${f.name}"…`);
  try {
    const buf = await f.arrayBuffer();
    const head = String.fromCharCode(...new Uint8Array(buf.slice(0, 4)));
    const ask = (retry) => ctx.askSecret('File có mật khẩu', `${retry ? 'Mật khẩu chưa đúng. ' : ''}Nhập mật khẩu để mở "${f.name}". Mật khẩu không được lưu lại.`);
    const { goldFromRows, goldFromLines, pdfLines } = await import('./parsers/gold.js');
    let drafts = [];
    if (f.type.startsWith('image/') || /\.(png|jpe?g|webp|heic)$/i.test(f.name)) {
      const { readImage } = await import('./ocr.js');
      const r = await readImage(f, (s) => ctx.toast(s));
      drafts = goldFromLines(r.rows.map((x) => ({ text: x.text, num: x.num })));
    } else if (head === '%PDF') {
      const { readPdf } = await import('./parsers/pdf-text.js');
      drafts = goldFromLines(pdfLines(await readPdf(buf, ask)));
    } else {
      const { readWorkbook } = await import('./parsers/excel-generic.js');
      const { XLSX, wb } = await readWorkbook(buf, f.name, ask);
      for (const s of wb.SheetNames) {
        drafts = goldFromRows(XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, raw: false, defval: '' }));
        if (drafts.length) break;
      }
    }
    if (!drafts.length) {
      ctx.toast(`Không tìm thấy thông tin mua vàng trong "${f.name}". Bảng tính cần có cột số lượng và giá (hoặc thành tiền).`);
      return;
    }
    reviews.unshift({ id: Math.random().toString(36).slice(2), fileName: f.name, rows: drafts.map((d) => ({ ...d, on: true })) });
    renderAssets();
  } catch (e) {
    console.error(e);
    ctx.toast(e?.message || String(e));
  }
}

function reviewCard(rv) {
  const rows = rv.rows.map((r, i) => `<tr class="${r.on ? '' : 'excluded'}" data-i="${i}">
      <td><input type="checkbox" data-f="on" ${r.on ? 'checked' : ''} aria-label="Lưu dòng này"></td>
      <td><input type="date" data-f="date" value="${esc(r.date)}" aria-label="Ngày mua"><input type="text" data-f="place" value="${esc(r.place)}" placeholder="Nơi mua" aria-label="Nơi mua"></td>
      <td><input type="text" data-f="type" list="goldTypes" value="${esc(r.type)}" placeholder="Loại vàng" aria-label="Loại vàng"></td>
      <td><div class="amt-edit"><input type="text" inputmode="decimal" data-f="qty" value="${num(r.qty, 4)}" aria-label="Số lượng"><select data-f="unit" aria-label="Đơn vị">${Object.entries(UNITS).map(([k, u]) => `<option value="${k}" ${k === r.unit ? 'selected' : ''}>${u.label.split(' ')[0]}</option>`).join('')}</select></div>
        <input type="text" inputmode="numeric" data-f="price" value="${fmtMoney(r.price)}" aria-label="Giá / đơn vị"><div class="detail">giá / ${UNITS[r.unit]?.label.split(' ')[0] || 'chỉ'}</div></td>
    </tr>`).join('');
  const n = rv.rows.filter((r) => r.on).length;
  return `<article class="card file review gold-review" data-rv="${esc(rv.id)}">
    <div class="file-head"><span class="file-name">${esc(rv.fileName)}</span><span class="tag">Chờ soát</span></div>
    <p class="small muted">App đọc được ${rv.rows.length} lần mua. Kiểm tra ngày, loại vàng, số lượng, đơn vị và giá rồi bấm Lưu.</p>
    <div class="scroll-table"><table class="tx review-table"><thead><tr><th></th><th>Ngày · nơi mua</th><th>Loại</th><th class="amt">Số lượng · giá</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="actions"><button class="btn small" type="button" data-rvdrop>Bỏ</button><button class="btn small primary" type="button" data-rvsave>Lưu ${n} lần mua</button></div>
  </article>`;
}

// ---------- Bất động sản ----------
function propertySection(props) {
  const cards = props.map(({ p, s }) => `<article class="card loan prop" data-prop="${esc(p.id)}">
      <div class="file-head"><div><div class="file-name">${esc(p.name || 'Bất động sản')}</div>${p.address ? `<div class="detail small muted">📍 ${esc(p.address)}</div>` : ''}</div>
        ${s.rent.active ? '<span class="tag">Đang cho thuê</span>' : ''}</div>
      <dl class="stats">
        <div><dt>Giá mua${p.purchaseDate ? ` (${fmtDate(p.purchaseDate)})` : ''}</dt><dd>${money(p.purchasePrice)}</dd></div>
        <div><dt>Giá thị trường${p.marketDate ? ` (${fmtDate(p.marketDate)})` : ''}</dt><dd>${money(p.marketValue)}</dd></div>
        <div><dt>Tăng / giảm giá</dt><dd class="${cls(s.gain)}">${signed(s.gain)}${pct(s.gainPct)}</dd></div>
        <div><dt>Dư nợ vay thế chấp</dt><dd class="out">${s.linked.length ? money(s.debt) : '—'}</dd></div>
        <div><dt>Giá trị ròng (trừ nợ vay)</dt><dd>${money(s.equity)}</dd></div>
        <div><dt>Tiền thuê đã thu</dt><dd class="in">${s.rent.months ? `${money(s.rent.total)} <small class="muted">${s.rent.months} tháng</small>` : '—'}</dd></div>
        ${s.yieldPct != null ? `<div><dt>Lợi suất cho thuê / năm</dt><dd>${num(s.yieldPct, 1)}% <small class="muted">${tr(s.rent.active.monthly)}/tháng</small></dd></div>` : ''}
      </dl>
      ${s.linked.length ? `<p class="small">🏦 Vay thế chấp: ${s.linked.map((l) => esc(loanTitle(l))).join(', ')}</p>` : ''}
      ${(p.rentals || []).length ? `<details class="loan-sec"><summary>Cho thuê (${p.rentals.length} hợp đồng)</summary>${p.rentals.map((r) => `<div class="list-row"><div>${fmtMonth(r.from)} – ${r.to ? fmtMonth(r.to) : 'nay'}${r.note ? ` · ${esc(r.note)}` : ''}</div><div><b>${money(r.monthly)}</b>/tháng</div></div>`).join('')}</details>` : ''}
      ${p.note ? `<p class="small">📝 ${esc(p.note)}</p>` : ''}
      <div class="actions no-print"><button class="btn small" type="button" data-propdel>Xóa</button><button class="btn small primary" type="button" data-propedit>Sửa thông tin</button></div>
    </article>`).join('');
  return `<section class="asset-sec">
    <div class="row-between wrap"><h2>🏠 Bất động sản</h2><button class="btn small primary no-print" type="button" data-propadd>+ Thêm bất động sản</button></div>
    ${cards || '<div class="card empty">Chưa có bất động sản nào.</div>'}
  </section>`;
}

function rentalRow(r = {}) {
  return `<div class="rent-row"><input type="month" data-r="from" value="${esc(r.from || '')}" aria-label="Từ tháng"><input type="month" data-r="to" value="${esc(r.to || '')}" aria-label="Đến tháng (trống = đang thuê)">
    <input data-r="monthly" inputmode="numeric" value="${r.monthly ? fmtMoney(r.monthly) : ''}" placeholder="Tiền / tháng" aria-label="Tiền thuê mỗi tháng"><input data-r="note" value="${esc(r.note || '')}" placeholder="Người thuê, ghi chú" aria-label="Ghi chú">
    <button class="btn small" type="button" data-rentdel aria-label="Xóa dòng cho thuê này">✕ Xóa</button></div>`;
}

function openPropertyForm(p = {}) {
  const loans = store.data.loans;
  openDialog(p.id ? 'Sửa bất động sản' : 'Thêm bất động sản', `
    <label class="field">Tên gợi nhớ<input name="name" value="${esc(p.name || '')}" placeholder="Ví dụ: Căn hộ Quận 7" autocomplete="off"></label>
    <label class="field">Khu vực / địa chỉ<input name="address" value="${esc(p.address || '')}" autocomplete="off"></label>
    <label class="field">Thời gian mua<input name="purchaseDate" type="date" value="${esc(p.purchaseDate || '')}"></label>
    <label class="field">Giá mua vào (đ)<input name="purchasePrice" inputmode="numeric" value="${p.purchasePrice != null ? fmtMoney(p.purchasePrice) : ''}" autocomplete="off"></label>
    <label class="field">Giá thị trường dự kiến hiện tại (đ)<input name="marketValue" inputmode="numeric" value="${p.marketValue != null ? fmtMoney(p.marketValue) : ''}" autocomplete="off"></label>
    <label class="field">Giá thị trường tính đến ngày<input name="marketDate" type="date" value="${esc(p.marketDate || today())}"></label>
    <h4>Khoản vay thế chấp</h4>
    <div class="field full">${loans.length ? loans.map((l) => `<label class="check inline"><input type="checkbox" name="loan" value="${esc(l.id)}" ${(p.loanIds || []).includes(l.id) ? 'checked' : ''}> ${esc(loanTitle(l))}</label>`).join('') : '<span class="small muted">Chưa có khoản vay nào. Thêm ở mục Thẻ & vay rồi quay lại ghép.</span>'}</div>
    <h4>Doanh thu cho thuê</h4>
    <div class="field full"><small>Mỗi dòng một hợp đồng: từ tháng, đến tháng (để trống nếu đang thuê), tiền thuê mỗi tháng.</small>
      <div class="rentals">${(p.rentals?.length ? p.rentals : [{}]).map(rentalRow).join('')}</div>
      <button class="btn small" type="button" data-rentadd>+ Thêm dòng cho thuê</button></div>
    <label class="field full">Ghi chú<textarea name="note" rows="2">${esc(p.note || '')}</textarea></label>`, async (f) => {
    const rentals = [...f.querySelectorAll('.rent-row')].map((row) => {
      const g = (k) => row.querySelector(`[data-r="${k}"]`).value.trim();
      return { from: monthIn(g('from')), to: monthIn(g('to')), monthly: parseMoney(g('monthly')), note: g('note') };
    }).filter((r) => r.from && r.monthly);
    const n = (el) => (el.value.trim() ? parseMoney(el.value) : null);
    await store.saveAsset('properties', {
      ...p, name: f.name.value.trim(), address: f.address.value.trim(), purchaseDate: f.purchaseDate.value, purchasePrice: n(f.purchasePrice),
      marketValue: n(f.marketValue), marketDate: f.marketDate.value, loanIds: [...f.querySelectorAll('[name="loan"]:checked')].map((c) => c.value), rentals, note: f.note.value.trim(),
    });
    ctx.toast('Đã lưu bất động sản.');
    return true;
  });
}

// ---------- Hộp thoại dùng chung ----------
function openDialog(title, body, onSave) {
  const dlg = $('#assetDialog');
  $('#adTitle').textContent = title;
  $('#adBody').innerHTML = body;
  const form = dlg.querySelector('form');
  const handler = async () => {
    if (dlg.returnValue !== 'ok') return;
    if (await onSave(form)) renderAssets();
  };
  dlg.addEventListener('close', handler, { once: true });
  dlg.showModal();
}

// ---------- Xuất báo cáo ----------
async function exportExcel() {
  if (!(await ctx.confirmBox('Xuất file Excel?', 'File Excel báo cáo tài sản KHÔNG được mã hóa. Ai có file đều đọc được, hãy cất giữ cẩn thận.', 'Xuất file'))) return;
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const w = netWorth();
  const a = store.data.assets;
  const wb = XLSX.utils.book_new();
  const add = (name, rows) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  add('Tổng quan', [
    ['Báo cáo tài sản', fmtDate(today())], [],
    ['Vàng (giá thị trường)', Math.round(w.gold.value)], ['Bất động sản (giá thị trường)', Math.round(w.realEstate)], ['Tiết kiệm', Math.round(w.savings)],
    ['Tổng tài sản', Math.round(w.assets)], [],
    ['Dư nợ khoản vay', Math.round(w.loans)], ['Thẻ tín dụng phải trả', Math.round(w.cards)], ['Tổng nợ', Math.round(w.debts)], [],
    ['Tài sản ròng', Math.round(w.net)],
  ]);
  add('Vàng theo loại', [['Loại', 'Số lượng (chỉ)', 'Tổng vốn', 'Giá vốn TB / lượng', 'Giá thị trường / lượng', 'Ngày giá', 'Giá trị thị trường', 'Lãi / lỗ', 'Lãi / lỗ (%)'],
    ...w.gold.rows.map((r) => [r.type, r.qtyChi, Math.round(r.cost), Math.round(r.avgChi * 10), r.market ? Math.round(r.market.priceChi * 10) : '', r.market ? fmtDate(r.market.date) : '', r.value == null ? '' : Math.round(r.value), r.pnl == null ? '' : Math.round(r.pnl), r.pnlPct == null ? '' : +r.pnlPct.toFixed(2)])]);
  add('Các lần mua vàng', [['Ngày', 'Loại', 'Số lượng (chỉ)', 'Giá / lượng', 'Thành tiền', 'Nơi mua', 'Ghi chú'],
    ...a.gold.slice().sort((x, y) => (x.date < y.date ? -1 : 1)).map((g) => [fmtDate(g.date), g.type, g.qtyChi, Math.round(g.priceChi * 10), Math.round(g.qtyChi * g.priceChi), g.place || '', g.note || ''])]);
  add('Giá thị trường vàng', [['Ngày', 'Loại', 'Giá / lượng'], ...a.goldPrices.slice().sort((x, y) => (x.date < y.date ? -1 : 1)).map((p) => [fmtDate(p.date), p.type, Math.round(p.priceChi * 10)])]);
  add('Bất động sản', [['Tên', 'Địa chỉ', 'Ngày mua', 'Giá mua', 'Giá thị trường', 'Ngày giá', 'Tăng / giảm', 'Dư nợ vay thế chấp', 'Giá trị ròng', 'Tiền thuê đã thu', 'Số tháng cho thuê', 'Khoản vay'],
    ...w.props.map(({ p, s }) => [p.name || '', p.address || '', fmtDate(p.purchaseDate), p.purchasePrice ?? '', p.marketValue ?? '', fmtDate(p.marketDate), s.gain ?? '', Math.round(s.debt), Math.round(s.equity), Math.round(s.rent.total), s.rent.months, s.linked.map(loanTitle).join(', ')])]);
  add('Cho thuê', [['Bất động sản', 'Từ tháng', 'Đến tháng', 'Tiền / tháng', 'Ghi chú'],
    ...a.properties.flatMap((p) => (p.rentals || []).map((r) => [p.name || '', fmtMonth(r.from), r.to ? fmtMonth(r.to) : 'đang thuê', r.monthly, r.note || '']))]);
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const url = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const el = document.createElement('a');
  el.href = url; el.download = `bao-cao-tai-san-${today()}.xlsx`;
  document.body.append(el); el.click(); el.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function printReport() {
  const opened = [...document.querySelectorAll('#assetsBody details:not([open])')];
  opened.forEach((d) => { d.open = true; });
  document.body.classList.add('print-assets');
  window.addEventListener('afterprint', () => {
    document.body.classList.remove('print-assets');
    opened.forEach((d) => { d.open = false; });
  }, { once: true });
  window.print();
}

// ---------- Sự kiện ----------
export function bindAssetEvents() {
  const body = $('#assetsBody');
  const reviewOf = (el) => reviews.find((r) => r.id === el.closest('[data-rv]')?.dataset.rv);
  body.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-export]')) return exportExcel();
    if (t.closest('[data-print]')) return printReport();
    if (t.closest('[data-goldadd]')) return openGoldForm();
    if (t.closest('[data-propadd]')) return openPropertyForm();
    const ge = t.closest('[data-goldedit]')?.dataset.goldedit;
    if (ge) return openGoldForm(store.data.assets.gold.find((g) => g.id === ge));
    const gd = t.closest('[data-golddel]')?.dataset.golddel;
    if (gd) {
      const g = store.data.assets.gold.find((x) => x.id === gd);
      if (await ctx.confirmBox('Xóa lần mua vàng?', `${fmtDate(g.date)} · ${g.type} · ${fmtQty(g.qtyChi)}`, 'Xóa')) { await store.removeAsset('gold', gd); renderAssets(); }
      return;
    }
    const pd = t.closest('[data-pricedel]')?.dataset.pricedel;
    if (pd) { await store.removeAsset('goldPrices', pd); renderAssets(); return; }
    const card = t.closest('[data-prop]');
    if (card) {
      const p = store.data.assets.properties.find((x) => x.id === card.dataset.prop);
      if (t.closest('[data-propedit]')) return openPropertyForm(p);
      if (t.closest('[data-propdel]') && await ctx.confirmBox('Xóa bất động sản?', `Xóa "${p.name || 'Bất động sản'}". Khoản vay đã ghép vẫn giữ nguyên.`, 'Xóa')) { await store.removeAsset('properties', p.id); renderAssets(); }
      return;
    }
    const rv = reviewOf(t);
    if (rv && t.closest('[data-rvdrop]')) { reviews = reviews.filter((x) => x !== rv); renderAssets(); return; }
    if (rv && t.closest('[data-rvsave]')) {
      const ok = rv.rows.filter((r) => r.on && r.qty > 0 && r.price > 0 && r.type);
      if (!ok.length) { ctx.toast('Chưa có dòng nào đủ loại vàng, số lượng và giá.'); return; }
      await store.addAssets('gold', ok.map((r) => ({ date: r.date || today(), type: r.type, qtyChi: toChi(r.qty, r.unit), priceChi: r.price / UNITS[r.unit].perChi, place: r.place || '', note: r.note || '' })));
      reviews = reviews.filter((x) => x !== rv);
      ctx.toast(`Đã lưu ${ok.length} lần mua vàng.`);
      renderAssets();
    }
  });
  body.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-charttype]')) { chartType = t.value; renderAssets(); return; }
    if (t.matches('[data-goldfile]')) { const f = t.files[0]; t.value = ''; if (f) importGoldFile(f); return; }
    const rv = reviewOf(t);
    const tr = t.closest('tr[data-i]');
    if (!rv || !tr || !t.dataset.f) return;
    const row = rv.rows[+tr.dataset.i];
    const f = t.dataset.f;
    if (f === 'on') row.on = t.checked;
    else if (f === 'qty') row.qty = parseFloat(t.value.replace(',', '.')) || 0;
    else if (f === 'price') row.price = parseMoney(t.value) || 0;
    else row[f] = t.value;
    renderAssets();
  });
  body.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-priceform]');
    if (!f) return;
    e.preventDefault();
    const price = parseMoney(f.price.value);
    if (!price || !f.type.value.trim()) { ctx.toast('Hãy nhập loại vàng và giá / lượng.'); return; }
    chartType = f.type.value.trim();
    await store.saveAsset('goldPrices', { type: chartType, date: parseDate(f.date.value) || today(), priceChi: price / 10 });
    ctx.toast('Đã lưu giá thị trường.');
    renderAssets();
  });
  // Hộp thoại: thêm/xóa dòng cho thuê; Enter trong ô không đóng hộp (nút đầu là Hủy).
  const dlg = $('#assetDialog');
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-rentadd]')) dlg.querySelector('.rentals').insertAdjacentHTML('beforeend', rentalRow());
    if (e.target.closest('[data-rentdel]')) e.target.closest('.rent-row').remove();
  });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); });
}
