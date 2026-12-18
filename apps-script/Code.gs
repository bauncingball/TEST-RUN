/**
 * Expense tracker — Google Sheets sync service.
 *
 * Paste this whole file into the sheet's Apps Script editor
 * (Extensions → Apps Script), set PASSCODE below, then
 * Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 *
 * The sheet becomes the app's database:
 *   "Accounts" tab      — one row per bank / wallet
 *   "Transactions" tab  — one row per expense or income
 * You may also type rows straight into the sheet: rows without an id get one
 * on the next sync, and a transaction may name its account by account_name only.
 */

const PASSCODE = 'CHANGE-ME';
const VERSION = 3; // 3: transfers between accounts // choose your own; the app asks for the same passcode

const TABS = {
  Accounts: ['id', 'name', 'bank', 'type', 'starting_balance', 'created_at', 'interest_rate', 'auto_interest', 'interest_tax', 'interest_through'],
  Transactions: ['id', 'date', 'kind', 'amount', 'account_id', 'account_name', 'category', 'note', 'created_at', 'to_account_id', 'to_account_name'],
};

function doGet() {
  return out({ ok: true, message: 'Expense tracker sync is running. The app talks to this address with POST.' });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: 'Bad request' }); }
  if (!PASSCODE || PASSCODE === 'CHANGE-ME') return out({ ok: false, error: 'Set PASSCODE in the Apps Script first, then deploy a new version.' });
  if (req.key !== PASSCODE) return out({ ok: false, error: 'Wrong passcode' });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureTabs(ss);
    const ops = Array.isArray(req.ops) ? req.ops : [];
    ops.forEach(op => applyOp(ss, op));
    if (ops.some(op => op.tab === 'a')) refreshAccountNames(ss);
    const accounts = readRows(ss, 'Accounts').map(toAppAccount);
    const txs = readRows(ss, 'Transactions');
    const byName = {};
    accounts.forEach(a => { byName[String(a.name).toLowerCase()] = a.id; });
    return out({ ok: true, version: VERSION, accounts: accounts, txs: txs.map(r => toAppTx(r, byName)).filter(Boolean) });
  } catch (err) {
    return out({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- tabs ---------- */

function ensureTabs(ss) {
  Object.keys(TABS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh && name === 'Transactions') {
      // The file was created with the transaction headers on its first tab: adopt it.
      const first = ss.getSheets()[0];
      if (first.getRange(1, 1).getValue() === 'id' && first.getRange(1, 2).getValue() === 'date') { first.setName(name); sh = first; }
    }
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) sh.appendRow(TABS[name]);
    else if (sh.getRange(1, 1, 1, TABS[name].length).getValues()[0].join('|') !== TABS[name].join('|')) {
      // An older version of this script made the tab: add the newer columns to the header.
      sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]);
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, TABS[name].length).setFontWeight('bold');
    // Keep ids, dates and timestamps as plain text so Sheets doesn't reformat them.
    TABS[name].forEach((h, i) => { if (/^(id|date|created_at|account_id|to_account_id|interest_through)$/.test(h)) sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat('@'); });
  });
}

function sheet(ss, tab) { return ss.getSheetByName(tab === 'a' ? 'Accounts' : 'Transactions'); }
function headers(tab) { return TABS[tab === 'a' ? 'Accounts' : 'Transactions']; }

/* ---------- writes ---------- */

function findRow(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function applyOp(ss, op) {
  if (!op || (op.tab !== 'a' && op.tab !== 't')) return;
  const sh = sheet(ss, op.tab);
  if (op.type === 'delete') {
    const r = findRow(sh, op.id);
    if (r > 0) sh.deleteRow(r);
    return;
  }
  if (op.type !== 'upsert' || !op.item || !op.item.id) return;
  const row = op.tab === 'a' ? fromAppAccount(op.item) : fromAppTx(ss, op.item);
  const r = findRow(sh, op.item.id);
  if (r > 0) sh.getRange(r, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
}

function iso(ts) { const d = new Date(Number(ts) || Date.now()); return d.toISOString(); }

function fromAppAccount(a) {
  return [a.id, a.name || '', a.bank || '', a.type || '', Number(a.start) || 0, iso(a.ts), a.rate == null || a.rate === '' ? '' : Number(a.rate),
    !!a.autoInt, a.intTax !== false, a.intThrough || ''];
}

function fromAppTx(ss, t) {
  const kind = t.kind === 'in' ? 'income' : t.kind === 'xfer' ? 'transfer' : 'expense';
  return [t.id, t.date || '', kind, Number(t.amt) || 0,
    t.acct || '', accountName(ss, t.acct), t.cat || '', t.note || '', iso(t.ts),
    t.kind === 'xfer' ? (t.to || '') : '', t.kind === 'xfer' ? accountName(ss, t.to) : ''];
}

function accountName(ss, id) {
  const sh = ss.getSheetByName('Accounts');
  const r = findRow(sh, id);
  return r > 0 ? String(sh.getRange(r, 2).getValue()) : '';
}

function refreshAccountNames(ss) {
  const names = {};
  readRows(ss, 'Accounts').forEach(a => { names[a.id] = a.name; });
  const sh = ss.getSheetByName('Transactions');
  const last = sh.getLastRow();
  if (last < 2) return;
  [[5, 6], [10, 11]].forEach(([idCol]) => { // account_id/account_name and to_account_id/to_account_name
    const rng = sh.getRange(2, idCol, last - 1, 2);
    const vals = rng.getValues();
    let changed = false;
    vals.forEach(v => { if (v[0] && names[v[0]] !== undefined && v[1] !== names[v[0]]) { v[1] = names[v[0]]; changed = true; } });
    if (changed) rng.setValues(vals);
  });
}

/* ---------- reads ---------- */

function readRows(ss, name) {
  const sh = ss.getSheetByName(name);
  const vals = sh.getDataRange().getValues();
  if (vals.length < 2) return [];
  const head = vals[0].map(String);
  const tz = ss.getSpreadsheetTimeZone();
  const rows = [];
  for (let i = 1; i < vals.length; i++) {
    const v = vals[i];
    if (v.every(c => c === '' || c === null)) continue;
    const o = {};
    head.forEach((h, j) => {
      let c = v[j];
      if (c instanceof Date) c = (h === 'date' || h === 'interest_through') ? Utilities.formatDate(c, tz, 'yyyy-MM-dd') : c.toISOString();
      o[h] = c;
    });
    if (!o.id) { // a row typed by hand: give it an id
      o.id = Utilities.getUuid();
      sh.getRange(i + 1, 1).setValue(o.id);
    }
    rows.push(o);
  }
  return rows;
}

function yes(v) { return v === true || /^(true|yes|y|1)$/i.test(String(v).trim()); }

function ts(v) { const n = Date.parse(v); return isNaN(n) ? 0 : n; }

function toAppAccount(r) {
  return { id: String(r.id), name: String(r.name || 'Unnamed account'), bank: String(r.bank || ''), type: String(r.type || ''),
    start: Number(r.starting_balance) || 0, ts: ts(r.created_at),
    rate: r.interest_rate === '' || r.interest_rate == null ? null : Number(r.interest_rate) || 0,
    autoInt: yes(r.auto_interest), intTax: r.interest_tax === '' || r.interest_tax == null ? true : yes(r.interest_tax),
    intThrough: r.interest_through ? String(r.interest_through) : null };
}

function toAppTx(r, byName) {
  const amt = Math.abs(Number(r.amount));
  if (!amt) return null;
  const acct = r.account_id ? String(r.account_id) : (byName[String(r.account_name || '').toLowerCase()] || '');
  const k = String(r.kind);
  const kind = /^transfer/i.test(k) ? 'xfer' : /^(in|income|deposit)/i.test(k) ? 'in' : 'out';
  const tx = { id: String(r.id), date: String(r.date || ''), kind: kind, amt: amt, acct: acct,
    cat: String(r.category || (kind === 'in' ? 'Other income' : kind === 'xfer' ? 'Transfer' : 'Other')), note: String(r.note || ''), ts: ts(r.created_at) };
  if (kind === 'xfer') tx.to = r.to_account_id ? String(r.to_account_id) : (byName[String(r.to_account_name || '').toLowerCase()] || '');
  return tx;
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
