// Finanças do casal — app (ES modules, sem build).
// Dados: Supabase (config.js) ou, sem configuração, modo demo no localStorage.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const APP_VERSION = 13;
// Login com nome: "Ana Paula" → ana.paula@financas.local (as contas são criadas no painel do Supabase).
const LOGIN_DOMAIN = 'financas.local';
const loginEmail = (name) => name.includes('@') ? name.trim() : name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '') + '@' + LOGIN_DOMAIN;
const loginName = (email = '') => email.endsWith('@' + LOGIN_DOMAIN) ? email.split('@')[0].split('.').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : email;
const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;

const GROUPS = {
  need: { label: 'Necessidades', short: 'Necessidades', hint: 'aluguel, mercado, contas', cls: 'g-need' },
  want: { label: 'Desejos', short: 'Desejos', hint: 'lazer, restaurantes, compras', cls: 'g-want' },
  save: { label: 'Poupança', short: 'Poupança', hint: 'reserva, investimentos', cls: 'g-save' },
};
const GROUP_KEYS = ['need', 'want', 'save'];
// Contas fixas: quanto de cada pagamento semanal separar (52 semanas por ano).
const EVERY = {
  week: { label: 'Toda semana', unit: 'por semana', perWeek: 1 },
  month: { label: 'Todo mês', unit: 'por mês', perWeek: 12 / 52 },
  '2months': { label: 'A cada 2 meses', unit: 'a cada 2 meses', perWeek: 6 / 52 },
  year: { label: 'Todo ano', unit: 'por ano', perWeek: 1 / 52 },
};
const EVERY_KEYS = ['week', 'month', '2months', 'year'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MON = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// ── Utilidades ───────────────────────────────────────────────────────────
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'EUR' });
const fmt0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const money = (n) => fmt.format(n || 0);
const money0 = (n) => fmt0.format(Math.round(n || 0));
const num = (x) => Number(x) || 0;
const round2 = (n) => Math.round(n * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayIso = () => iso(new Date());
const monthOf = (dateStr) => dateStr.slice(0, 7) + '-01';
const addMonths = (m, k) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + k, 1); return iso(d); };
const monthName = (m) => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const monShort = (m) => MON[+m.slice(5, 7) - 1];
// Próximo vencimento de uma conta que se repete, mantendo o dia (31 → último dia do mês).
function nextDue(d, every) {
  if (every === 'week') return addDays(d, 7);
  const k = { month: 1, '2months': 2, year: 12 }[every] || 1;
  const m = addMonths(d.slice(0, 7) + '-01', k);
  return m.slice(0, 8) + String(Math.min(+d.slice(8, 10), daysIn(m))).padStart(2, '0');
}
const daysIn = (m) => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(36).slice(2) + Date.now());

// Aceita "12,50", "12.50", "1.234,56", "1,234.56", "€ 30".
function parseMoney(s) {
  let t = String(s || '').replace(/[^\d.,-]/g, '');
  if (!t) return NaN;
  const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
  if (lc > -1 && ld > -1) {
    t = lc > ld ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (lc > -1) {
    t = t.replace(/,/g, (m, i) => (i === lc ? '.' : ''));
  } else if ((t.match(/\./g) || []).length > 1) {
    t = t.replace(/\./g, '');
  }
  return round2(parseFloat(t));
}

function dayLabel(d) {
  const t = todayIso();
  if (d === t) return 'Hoje';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d === iso(y)) return 'Ontem';
  const dt = new Date(d + 'T12:00:00');
  const t2 = dt.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
  return t2.charAt(0).toUpperCase() + t2.slice(1);
}

// ── Lojas de dados ───────────────────────────────────────────────────────
async function supaStore() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  let uid = null;
  let channel = null;
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  // O Supabase devolve no máximo 1000 linhas por pedido: busca em páginas.
  const all = async (q) => {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const data = ok(await q().range(from, from + 999));
      out.push(...data);
      if (data.length < 1000) return out;
    }
  };
  return {
    demo: false,
    uid: () => uid,
    async user() { const { data } = await sb.auth.getSession(); uid = data.session?.user?.id || null; return data.session?.user || null; },
    onAuth(cb) { sb.auth.onAuthStateChange((ev, s) => { const was = uid; uid = s?.user?.id || null; if (was !== uid) cb(s?.user || null); }); },
    async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
    async signUp(email, password) {
      const data = ok(await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }));
      return !!data.session;
    },
    async signOut() { await sb.auth.signOut(); },
    async savePush(row) { ok(await sb.from('push_subscriptions').upsert(row)); },
    async deletePush(endpoint) { ok(await sb.from('push_subscriptions').delete().eq('endpoint', endpoint)); },
    async load() {
      const mem = ok(await sb.from('members').select('household_id').eq('user_id', uid).maybeSingle());
      if (!mem) return null;
      const h = mem.household_id;
      const [household, members, categories, incomes, expenses, bills] = await Promise.all([
        sb.from('households').select('*').eq('id', h).single().then(ok),
        sb.from('members').select('*').eq('household_id', h).order('joined_at').then(ok),
        all(() => sb.from('categories').select('*').eq('household_id', h).order('sort')),
        all(() => sb.from('incomes').select('*').eq('household_id', h).order('received_on').order('created_at')),
        all(() => sb.from('expenses').select('*').eq('household_id', h).order('spent_on').order('created_at')),
        all(() => sb.from('bills').select('*').eq('household_id', h).order('sort')),
      ]);
      return { household, members, categories, incomes, expenses, bills };
    },
    async createHousehold(name) { ok(await sb.rpc('create_household', { my_name: name })); },
    async joinHousehold(code, name) { ok(await sb.rpc('join_household', { code, my_name: name })); },
    async updateHousehold(id, patch) { ok(await sb.from('households').update(patch).eq('id', id)); },
    async renameMe(h, name) { ok(await sb.from('members').update({ name }).eq('household_id', h).eq('user_id', uid)); },
    async saveIncome(row) {
      const { id, ...rest } = row;
      if (id) return ok(await sb.from('incomes').update(rest).eq('id', id).select().single());
      return ok(await sb.from('incomes').insert(rest).select().single());
    },
    async deleteIncome(id) { ok(await sb.from('incomes').delete().eq('id', id)); },
    async saveBill(row) {
      const { id, ...rest } = row;
      if (id) return ok(await sb.from('bills').update(rest).eq('id', id).select().single());
      return ok(await sb.from('bills').insert(rest).select().single());
    },
    async deleteBill(id) { ok(await sb.from('bills').delete().eq('id', id)); },
    async addExpense(row) { return ok(await sb.from('expenses').insert(row).select().single()); },
    async updateExpense(id, patch) { return ok(await sb.from('expenses').update(patch).eq('id', id).select().single()); },
    async deleteExpense(id) { ok(await sb.from('expenses').delete().eq('id', id)); },
    async saveCategory(c) {
      const { id, ...rest } = c;
      if (id) return ok(await sb.from('categories').update(rest).eq('id', id).select().single());
      return ok(await sb.from('categories').insert(rest).select().single());
    },
    subscribe(h, cb) {
      if (channel) sb.removeChannel(channel);
      channel = sb.channel('casa-' + h);
      for (const t of ['categories', 'incomes', 'expenses', 'bills', 'members']) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: `household_id=eq.${h}` }, cb);
        // Apagar não aceita filtro no Supabase Realtime.
        channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table: t }, cb);
      }
      channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'households', filter: `id=eq.${h}` }, cb);
      channel.subscribe();
    },
  };
}

function demoStore() {
  const KEY = 'financas-demo-v2';
  let db = JSON.parse(localStorage.getItem(KEY) || 'null');
  const save = () => localStorage.setItem(KEY, JSON.stringify(db));
  if (!db) { db = seedDemo(); save(); }
  localStorage.removeItem('financas-demo-v1');
  const upsert = (t, row) => {
    let r = row.id && db[t].find((x) => x.id === row.id);
    if (r) Object.assign(r, row);
    else { r = { created_at: new Date().toISOString(), ...row, id: uuid() }; db[t].push(r); }
    save();
    return r;
  };
  return {
    demo: true,
    uid: () => 'u1',
    async user() { return { id: 'u1', email: 'demo@exemplo' }; },
    onAuth() {},
    async signIn() {}, async signUp() { return true; },
    async signOut() { localStorage.removeItem(KEY); location.reload(); },
    async load() { return structuredClone(db); },
    async createHousehold() {}, async joinHousehold() {},
    async updateHousehold(id, patch) { Object.assign(db.household, patch); save(); },
    async renameMe(h, name) { db.members.find((m) => m.user_id === 'u1').name = name; save(); },
    async saveIncome(row) { return upsert('incomes', row); },
    async deleteIncome(id) { db.incomes = db.incomes.filter((x) => x.id !== id); save(); },
    async saveBill(row) { return upsert('bills', row); },
    async deleteBill(id) { db.bills = db.bills.filter((x) => x.id !== id); save(); },
    async addExpense(row) { const r = { id: uuid(), created_at: new Date().toISOString(), created_by: 'u1', ...row }; db.expenses.push(r); save(); return r; },
    async updateExpense(id, patch) { const r = db.expenses.find((e) => e.id === id); Object.assign(r, patch); save(); return r; },
    async deleteExpense(id) { db.expenses = db.expenses.filter((e) => e.id !== id); save(); },
    async saveCategory(c) {
      if (c.id) Object.assign(db.categories.find((x) => x.id === c.id), c);
      else db.categories.push({ ...c, id: uuid() });
      save();
    },
    subscribe() {},
  };
}

function seedDemo() {
  const h = 'demo';
  const cats = [
    ['Aluguel', '🏠', 'need', 50], ['Mercado', '🛒', 'need', 22], ['Contas (luz, gás, net, celular)', '💡', 'need', 14],
    ['Transporte', '🚌', 'need', 9], ['Saúde', '💊', 'need', 5], ['Restaurantes e delivery', '🍕', 'want', 30],
    ['Lazer', '🎬', 'want', 20], ['Compras', '🛍️', 'want', 25], ['Assinaturas', '📺', 'want', 10], ['Viagens', '✈️', 'want', 15],
    ['Reserva de emergência', '🛟', 'save', 50], ['Investimentos', '📈', 'save', 30], ['Envio ao Brasil', '🇧🇷', 'save', 20],
  ].map(([name, emoji, grp, share], i) => ({ id: 'c' + i, household_id: h, name, emoji, grp, share, sort: i + 1, archived: false }));
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const incomes = [], expenses = [];
  const now = todayIso();
  const stamp = new Date().toISOString();
  for (let k = -5; k <= 0; k++) {
    const m = addMonths(monthOf(now), k);
    const last = k === 0 ? +now.slice(8, 10) : daysIn(m);
    // Só um salário, toda sexta-feira.
    for (let day = 1; day <= last; day++) {
      if (new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, day).getDay() === 5) {
        incomes.push({ id: uuid(), household_id: h, person: 'u1', received_on: m.slice(0, 8) + pad(day), amount: 620, note: '', created_at: stamp });
      }
    }
    const add = (ci, amount, day, by, note = '') => {
      if (day > last) return;
      expenses.push({ id: uuid(), household_id: h, amount: round2(amount), category_id: 'c' + ci, spent_by: by, spent_on: m.slice(0, 8) + pad(day), note, created_at: stamp });
    };
    add(0, 1100, 1, null, 'Aluguel');
    add(2, 40, 8, 'u1', 'Internet'); add(2, 20, 10, 'u1', 'Celular');
    if (+m.slice(5, 7) % 2 === 0) add(2, 150 + rnd() * 50, 5, 'u1', 'Luz (2 meses)');
    for (let i = 0; i < 4; i++) add(1, 95 + rnd() * 35, 2 + i * 7, rnd() > 0.5 ? 'u1' : 'u2', ['Lidl', 'Aldi', 'Tesco', 'Dunnes'][i % 4]);
    for (let i = 0; i < 4; i++) add(3, 8 + rnd() * 12, 3 + i * 7, 'u1', 'Ônibus');
    add(5, 18 + rnd() * 20, 13, null); add(6, 20 + rnd() * 25, 20, null, 'Passeio');
    add(8, 10.99, 3, 'u2', 'Netflix');
    if (rnd() > 0.5) add(7, 25 + rnd() * 40, 17, 'u2');
    add(12, 50, 6, null, 'Para a família');
  }
  const bill = (name, emoji, amount, every, ci, i) => ({ id: 'b' + i, household_id: h, name, emoji, amount, every, category_id: 'c' + ci, active: true, sort: i });
  return {
    household: { id: h, name: 'Nossa casa', invite_code: 'DEMO12', pct_need: 50, pct_want: 30, pct_save: 20 },
    members: [{ household_id: h, user_id: 'u1', name: 'Você' }, { household_id: h, user_id: 'u2', name: 'Esposa' }],
    categories: cats, incomes, expenses,
    bills: [{ ...bill('Aluguel', '🏠', 1100, 'month', 0, 1), due_on: todayIso().slice(0, 8) + '15', due_repeat: true }, bill('Internet', '🌐', 40, 'month', 2, 2),
      bill('Mercado', '🛒', 120, 'week', 1, 3), { ...bill('Luz', '💡', 180, '2months', 2, 4), due_on: addDays(todayIso(), 8), due_amount: 210 }],
  };
}

// ── Estado ───────────────────────────────────────────────────────────────
const S = {
  store: null, user: null, data: null,
  tab: new URLSearchParams(location.search).get('tab') || 'painel',
  month: monthOf(todayIso()),
  filterPerson: 'all', filterCat: '',
  lastWho: localStorage.getItem('fin-last-who') || 'me',
};
const H = () => S.data.household;
const me = () => S.store.uid();
const member = (id) => S.data.members.find((m) => m.user_id === id);
const personName = (id) => (id ? member(id)?.name || '—' : 'Os dois');
const catById = (id) => S.data.categories.find((c) => c.id === id);
const activeCats = () => S.data.categories.filter((c) => !c.archived).sort((a, b) => a.sort - b.sort);

// Contas fixas → quanto separar de cada pagamento semanal.
const activeBills = () => (S.data.bills || []).filter((b) => b.active).sort((a, b) => a.sort - b.sort);
const billPerWeek = (b) => num(b.amount) * (EVERY[b.every]?.perWeek || 0);
const reservePerPay = () => activeBills().reduce((s, b) => s + billPerWeek(b), 0);
const daysUntil = (d) => Math.round((new Date(d + 'T12:00:00') - new Date(todayIso() + 'T12:00:00')) / 864e5);
const dueBills = () => activeBills().filter((b) => b.due_on).sort((a, b) => a.due_on.localeCompare(b.due_on));
const dueAmount = (b) => num(b.due_amount) || num(b.amount);
function dueWhen(b) {
  const n = daysUntil(b.due_on);
  if (n < 0) return { cls: 'bad', txt: `venceu há ${-n} dia${n === -1 ? '' : 's'}` };
  if (n === 0) return { cls: 'bad', txt: 'vence hoje' };
  if (n === 1) return { cls: 'bad', txt: 'vence amanhã' };
  return { cls: n <= 7 ? 'bad' : n <= 14 ? 'warn' : 'muted', txt: `vence em ${n} dias` };
}
const addDays = (d, k) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + k); return iso(x); };

// Último pagamento até hoje (ou até o fim do mês que está na tela, se for um mês passado).
function lastPay() {
  const end = S.month === monthOf(todayIso()) ? todayIso() : addDays(addMonths(S.month, 1), -1);
  let best = null;
  for (const i of S.data.incomes) {
    if (i.received_on <= end && (!best || i.received_on + (i.created_at || '') > best.received_on + (best.created_at || ''))) best = i;
  }
  return best;
}

// A semana desse pagamento: separar para as contas, o resto é livre.
// "Gasto livre" = gastos da semana em categorias que não são contas fixas.
function payWeek(p) {
  const reserve = reservePerPay();
  const billCats = new Set(activeBills().map((b) => b.category_id).filter(Boolean));
  const end = addDays(p.received_on, 6);
  const free = S.data.expenses
    .filter((e) => e.spent_on >= p.received_on && e.spent_on <= end && !billCats.has(e.category_id))
    .reduce((s, e) => s + num(e.amount), 0);
  const livre = num(p.amount) - reserve;
  return { reserve, livre, free, left: livre - free, end };
}

// Orçamento sugerido: renda × % do grupo × % da categoria dentro do grupo.
function computeMonth(m) {
  const d = S.data;
  const incomes = d.incomes.filter((i) => i.received_on.slice(0, 7) === m.slice(0, 7));
  const income = incomes.reduce((s, i) => s + num(i.amount), 0);
  // Mês corrente: soma os pagamentos semanais que ainda vão cair (salário normal, ou o valor do último).
  let expected = income;
  if (m === monthOf(todayIso())) {
    const monthEnd = addDays(addMonths(m, 1), -1);
    for (const mm of d.members) {
      const p = lastOf(mm.user_id);
      if (!p || p.received_on < addDays(todayIso(), -14)) continue;
      for (let day = addDays(p.received_on, 7); day <= monthEnd; day = addDays(day, 7)) if (day.slice(0, 7) === m.slice(0, 7)) expected += usualPay() || num(p.amount);
    }
  }
  const exps = d.expenses.filter((e) => e.spent_on.slice(0, 7) === m.slice(0, 7));
  const spent = exps.reduce((s, e) => s + num(e.amount), 0);
  // Plano do mês: primeiro as contas fixas (valor médio por mês); o que sobra da renda
  // é dividido entre Desejos e Poupança (Ajustes → "Como dividir a sobra").
  const cats = new Map();
  for (const c of d.categories) cats.set(c.id, { cat: c, spent: 0, budget: 0, count: 0, fixed: false });
  const groups = {};
  for (const g of GROUP_KEYS) groups[g] = { budget: 0, spent: 0, pct: 0, fixed: 0 };
  let fixedTotal = 0;
  for (const b of activeBills()) {
    const v = (billPerWeek(b) * 52) / 12;
    fixedTotal += v;
    const row = cats.get(b.category_id);
    const g = row ? row.cat.grp : 'need';
    groups[g].fixed += v; groups[g].budget += v;
    if (row) { row.budget += v; row.fixed = true; }
  }
  const sobra = Math.max(0, expected - fixedTotal);
  const wantPct = wantShare();
  const split = { need: 0, want: (sobra * wantPct) / 100, save: (sobra * (100 - wantPct)) / 100 };
  groups.want.pct = wantPct; groups.save.pct = 100 - wantPct;
  for (const g of ['want', 'save']) {
    groups[g].budget += split[g];
    const list = activeCats().filter((c) => c.grp === g && !cats.get(c.id).fixed);
    const total = list.reduce((s, c) => s + num(c.share), 0);
    for (const c of list) cats.get(c.id).budget = split[g] * (total > 0 ? num(c.share) / total : 1 / list.length);
  }
  const none = { cat: { id: '', name: 'Sem categoria', emoji: '❔', grp: 'want' }, spent: 0, budget: 0, count: 0 };
  const byPerson = new Map();
  for (const e of exps) {
    const row = cats.get(e.category_id) || none;
    row.spent += num(e.amount); row.count++;
    groups[row.cat.grp].spent += num(e.amount);
    byPerson.set(e.spent_by || '', (byPerson.get(e.spent_by || '') || 0) + num(e.amount));
  }
  const catRows = [...cats.values(), none].filter((r) => r.spent > 0 || (r.budget > 0 && !r.cat.archived));
  return { m, incomes, income, expected, exps, spent, left: income - spent, groups, catRows, byPerson, fixedTotal, sobra };
}

// % da sobra (depois das contas fixas) que vai para Desejos; o resto vai para Poupança.
// Guardado em pct_want / pct_save (os antigos 30/20 viram 60/40).
function wantShare() {
  const h = S.data.household, w = num(h.pct_want), s = num(h.pct_save);
  return w + s > 0 ? Math.round((w / (w + s)) * 100) : 60;
}

// ── Renderização ─────────────────────────────────────────────────────────
const main = () => $('#main');

function render() {
  if (!S.data) return;
  $('#top').hidden = false; $('#nav').hidden = false;
  $('#monthLabel').innerHTML = `${esc(monthName(S.month))}${S.month !== monthOf(todayIso()) ? ' <button class="link small" data-act="today">hoje</button>' : ''}${S.store.demo ? ' <span class="demo-tag">DEMO</span>' : ''}`;
  for (const b of document.querySelectorAll('#nav [data-tab]')) b.classList.toggle('on', b.dataset.tab === S.tab);
  const views = { painel: renderPainel, gastos: renderGastos, renda: renderRenda, ajustes: renderAjustes };
  main().innerHTML = (views[S.tab] || renderPainel)();
}

function bar(value, max, cls = '', over = false) {
  const w = max > 0 ? Math.min(100, (value / max) * 100) : value > 0 ? 100 : 0;
  return `<div class="bar ${over ? 'over' : ''}"><i class="${cls}" style="width:${w.toFixed(1)}%"></i></div>`;
}

function renderPainel() {
  const r = computeMonth(S.month);
  const isNow = S.month === monthOf(todayIso());
  const p = isNow ? lastPay() : null;
  const weekOver = p && todayIso() > addDays(p.received_on, 6);
  let out = '';
  if (isNow && (S.payQuick || !p || weekOver)) {
    const title = S.payQuick ? 'Recebi o pagamento' : p ? 'Já recebeu o pagamento desta semana?' : 'Quanto você recebeu esta semana?';
    out += `<section class="card hero">
      <div class="card-h"><h2>${title}</h2>${S.payQuick ? '<button class="link small" type="button" data-act="pay-cancel">Cancelar</button>' : ''}</div>
      ${S.payQuick ? '' : '<p class="muted small">Digite o valor que caiu na conta. O app separa sozinho a parte das contas fixas e mostra quanto fica livre na semana.</p>'}
      ${payQuickForm()}
    </section>`;
  } else if (p) out += weekHero(p);

  out += dueCard();
  if (isNow) out += dicasCard();
  out += monthCard(r, isNow);
  if (!r.income && !r.spent) return out;
  out += `<details class="more"><summary>Mais detalhes do mês (plano, categorias, gráficos)</summary>`;
  // Plano: contas fixas primeiro, a sobra dividida entre desejos e poupança.
  out += `<section class="card"><div class="card-h"><h3>Plano do mês <span class="muted small">sobra ${wantShare()}/${100 - wantShare()}</span></h3>
    <button class="link small" data-tab-go="ajustes">mudar</button></div>
    ${r.expected > r.income + 0.005 ? `<p class="muted small">Sobre a renda prevista do mês: ${money0(r.expected)} (${money0(r.income)} já recebidos + próximos pagamentos).</p>` : ''}`;
  for (const g of GROUP_KEYS) {
    const x = r.groups[g];
    const over = x.spent > x.budget + 0.005 && x.budget > 0;
    const rest = x.budget - x.spent;
    const restTxt = g === 'save'
      ? (x.budget <= 0 ? '' : rest > 0 ? `faltam ${money0(rest)} para a meta` : '✓ meta batida')
      : over ? `<span class="bad">⚠ passou ${money0(-rest)}</span>` : `restam ${money0(rest)}`;
    out += `<div class="grp">
      <div class="grp-h"><span><i class="dot ${GROUPS[g].cls}"></i>${GROUPS[g].label} <span class="muted small">${g === 'need' ? 'contas fixas' : x.pct + '% da sobra'}</span></span>
        <span class="small"><b>${money0(x.spent)}</b> <span class="muted">de ${money0(x.budget)}</span></span></div>
      ${bar(x.spent, x.budget, GROUPS[g].cls, over && g !== 'save')}
      <div class="muted small right">${restTxt}</div>
    </div>`;
  }
  out += `</section>`;

  // Por categoria
  out += `<section class="card"><div class="card-h"><h3>Por categoria</h3><span class="muted small">gasto / orçamento sugerido</span></div>`;
  if (!r.catRows.length) out += `<p class="muted">Nenhum gasto ainda.</p>`;
  for (const g of GROUP_KEYS) {
    const rows = r.catRows.filter((x) => x.cat.grp === g).sort((a, b) => b.spent - a.spent || b.budget - a.budget);
    if (!rows.length) continue;
    out += `<div class="cat-group muted small"><i class="dot ${GROUPS[g].cls}"></i>${GROUPS[g].label}</div>`;
    for (const x of rows) {
      const over = x.budget > 0 && x.spent > x.budget + 0.005 && g !== 'save';
      out += `<button class="cat-row" data-act="cat-filter" data-id="${esc(x.cat.id)}">
        <span class="cat-name">${esc(x.cat.emoji)} ${esc(x.cat.name)}</span>
        <span class="small ${over ? 'bad' : ''}">${over ? '⚠ ' : ''}${money0(x.spent)}<span class="muted"> / ${money0(x.budget)}</span></span>
        ${bar(x.spent, x.budget, GROUPS[g].cls, over)}
      </button>`;
    }
  }
  out += `</section>`;

  out += monthChart();
  out += personChart(r);
  return out + '</details>';
}

// Gráfico de barras agrupadas: renda × gasto nos últimos 6 meses.
function monthChart() {
  const months = [];
  for (let k = -5; k <= 0; k++) months.push(addMonths(S.month, k));
  const rows = months.map((m) => { const r = computeMonth(m); return { m, income: r.income, spent: r.spent, left: r.left }; });
  if (!rows.some((x) => x.income || x.spent)) return '';
  const max = Math.max(...rows.map((x) => Math.max(x.income, x.spent)), 1);
  const nice = niceMax(max);
  const W = 340, Hh = 170, L = 40, B = 22, T = 8;
  const pw = W - L - 4, ph = Hh - B - T, slot = pw / rows.length, bw = Math.min(16, slot / 2 - 4);
  const y = (v) => T + ph - (v / nice) * ph;
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const v = (nice / 4) * i;
    g += `<line x1="${L}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 3}" class="axis" text-anchor="end">${v >= 1000 ? (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'k' : Math.round(v)}</text>`;
  }
  rows.forEach((x, i) => {
    const cx = L + slot * i + slot / 2;
    const tip = `${monthName(x.m)}&#10;Renda: ${money0(x.income)}&#10;Gasto: ${money0(x.spent)}&#10;Sobra: ${money0(x.left)}`;
    g += barRect(cx - bw - 1, y(x.income), bw, T + ph - y(x.income), 's-inc');
    g += barRect(cx + 1, y(x.spent), bw, T + ph - y(x.spent), 's-exp');
    g += `<rect x="${cx - slot / 2}" y="${T}" width="${slot}" height="${ph + B}" class="hit" data-tip="${tip}" data-m="${x.m}"/>`;
    g += `<text x="${cx}" y="${Hh - 6}" class="axis ${x.m === S.month ? 'cur' : ''}" text-anchor="middle">${monShort(x.m)}</text>`;
  });
  const table = rows.map((x) => `<tr><td>${monShort(x.m)}</td><td>${money0(x.income)}</td><td>${money0(x.spent)}</td><td class="${x.left < 0 ? 'bad' : ''}">${money0(x.left)}</td></tr>`).join('');
  return `<section class="card"><div class="card-h"><h3>Mês a mês</h3>
      <span class="legend small"><i class="sw s-inc"></i>Renda <i class="sw s-exp"></i>Gasto</span></div>
    <svg viewBox="0 0 ${W} ${Hh}" class="chart" role="img" aria-label="Renda e gasto nos últimos 6 meses">${g}</svg>
    <details class="tbl"><summary class="small muted">ver em tabela</summary>
      <table><tr><th></th><th>Renda</th><th>Gasto</th><th>Sobra</th></tr>${table}</table></details>
  </section>`;
}

function barRect(x, y, w, h, cls) {
  if (h <= 0.5) return '';
  const r = Math.min(4, w / 2, h);
  // Cantos arredondados só no topo (a base fica presa ao eixo).
  return `<path class="${cls}" d="M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z"/>`;
}

function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

function personChart(r) {
  if (!r.spent) return '';
  const rows = [...S.data.members.map((m) => ({ id: m.user_id, name: m.name })), { id: '', name: 'Os dois (conjunto)' }]
    .map((p) => ({ ...p, v: r.byPerson.get(p.id) || 0 }));
  const max = Math.max(...rows.map((x) => x.v), 1);
  return `<section class="card"><div class="card-h"><h3>Gastos por pessoa</h3></div>
    ${rows.map((x) => `<button class="cat-row" data-act="person-filter" data-id="${esc(x.id || 'both')}">
      <span class="cat-name">${esc(x.name)}</span>
      <span class="small"><b>${money0(x.v)}</b> <span class="muted">${Math.round((x.v / r.spent) * 100)}%</span></span>
      ${bar(x.v, max, 's-person')}
    </button>`).join('')}
    ${r.incomes.length ? `<p class="muted small">Renda: ${S.data.members.map((m) => `${esc(m.name)} ${money0(r.incomes.filter((i) => i.person === m.user_id).reduce((s, i) => s + num(i.amount), 0))}`).join(' · ')}</p>` : ''}
  </section>`;
}

// Data padrão para lançar algo no mês que está na tela.
const defaultDate = () => (S.month === monthOf(todayIso()) ? todayIso() : S.month.slice(0, 8) + pad(Math.min(daysIn(S.month), 28)));
const moneyIn = (v) => (v ? String(round2(num(v))).replace('.', ',') : '');
const usualPay = () => num(S.data?.household?.usual_pay) || 0;
const lastOf = (person) => S.data.incomes.filter((i) => i.person === person).sort((a, b) => a.received_on.localeCompare(b.received_on)).pop();

function whoSeg(name, selected, withBoth) {
  const opts = [...S.data.members.map((m) => [m.user_id, m.user_id === me() ? `${m.name} (eu)` : m.name]), ...(withBoth ? [['both', 'Os dois']] : [])];
  return `<div class="seg">${opts.map(([id, n]) => `<label><input type="radio" name="${name}" value="${esc(id)}" ${selected === id ? 'checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>`;
}

// Lançar o pagamento direto no painel: toca no valor, digita, pronto.
function payQuickForm() {
  const prev = lastOf(me()) || S.data.incomes[S.data.incomes.length - 1];
  const usual = usualPay();
  const reserve = reservePerPay();
  return `<form data-form="pay" class="pay-quick">
    <label class="amount"><span>€</span><input name="amount" inputmode="decimal" placeholder="${usual ? moneyIn(usual) : prev ? moneyIn(prev.amount) : '0,00'}" autocomplete="off" required></label>
    <div class="row wrap">${usual ? `<button type="button" class="link small" data-act="pay-same" data-v="${moneyIn(usual)}">Semana normal (${money(usual)})</button>` : ''}
    ${prev && Math.abs(num(prev.amount) - usual) > 0.005 ? `<button type="button" class="link small" data-act="pay-same" data-v="${moneyIn(prev.amount)}">Igual ao último (${money(prev.amount)})</button>` : ''}</div>
    ${S.data.members.length > 1 ? `<div class="field"><span>Quem recebeu</span>${whoSeg('who', me(), false)}</div>` : ''}
    <div class="row">
      <label class="field"><span>Data</span><input type="date" name="date" value="${defaultDate()}" required></label>
      <button class="btn primary grow" type="submit">Salvar</button>
    </div>
    ${reserve > 0 ? `<p class="muted small">Deste valor, ${money(reserve)} ficam separados para as contas fixas.</p>` : ''}
  </form>`;
}

// Cartão "Contas a pagar": contas que já chegaram, com valor e vencimento.
function dueCard() {
  const due = dueBills();
  if (!due.length) return '';
  const total = due.reduce((s, b) => s + dueAmount(b), 0);
  return `<section class="card"><div class="card-h"><h3>Contas a pagar</h3><b>${money(total)}</b></div>
    ${due.map((b) => { const w = dueWhen(b); return `<div class="due-row">
      <button class="due-info" data-act="bill-edit" data-id="${esc(b.id)}">
        <span>${esc(b.emoji)} ${esc(b.name)} <b>${money(dueAmount(b))}</b></span>
        <span class="small"><span class="${w.cls}">${w.txt}</span> <span class="muted">· ${esc(dayLabel(b.due_on).toLowerCase())}</span></span>
      </button>
      <button class="btn small" data-act="bill-paid" data-id="${esc(b.id)}">✓ Paguei</button></div>`; }).join('')}
  </section>`;
}

// Destaque do Painel: quanto ainda dá para gastar nesta semana de pagamento.
function weekHero(p) {
  const w = payWeek(p);
  const bills = activeBills();
  const over = w.free > w.livre + 0.005;
  return `<section class="card hero">
    <button class="plus-btn" data-act="pay-quick" aria-label="Lançar pagamento recebido">＋</button>
    <div class="muted small">Livre para gastar até ${esc(dayLabel(w.end).toLowerCase())}</div>
    <div class="big ${w.left < 0 ? 'neg' : 'pos'}">${money(w.left)}</div>
    ${w.livre > 0 ? bar(w.free, w.livre, 's-person', over) : ''}
    <p class="small ${over || w.livre < 0 ? 'bad' : 'muted'}">${w.livre < 0
      ? `⚠ As contas fixas pedem ${money0(-w.livre)} a mais do que entrou neste pagamento.`
      : over ? `⚠ Passou ${money0(w.free - w.livre)} do livre desta semana.`
      : `Já gastou ${money0(w.free)} de ${money0(w.livre)} livres nesta semana.`}</p>
    <details class="tbl" open><summary class="small muted">Como chega nesse valor</summary>
      <div class="kv sub"><span>Recebeu ${esc(dayLabel(p.received_on).toLowerCase())}</span><span>${money(p.amount)}</span></div>
      <div class="kv sub"><span>Separado para as contas fixas</span><span>− ${money(w.reserve)}</span></div>
      ${bills.map((b) => `<div class="kv sub muted small"><span>&nbsp;&nbsp;${esc(b.emoji)} ${esc(b.name)} · ${money0(b.amount)} ${EVERY[b.every].unit}</span><span>${money(billPerWeek(b))}</span></div>`).join('')}
      <div class="kv sub"><span>Gasto no dia a dia desde então</span><span>− ${money(w.free)}</span></div>
      <div class="kv"><b>Livre</b><b>${money(w.left)}</b></div>
    </details>
    ${bills.length ? '' : '<button class="btn" data-act="bill-new">＋ Cadastrar contas fixas (aluguel, luz…)</button>'}
  </section>`;
}

// ── Dicas: calculadas no próprio celular com os números do app (sem IA, nada sai do app).
const DICA_KEY = 'fin-dicas-escondidas';
const dicasHidden = () => { try { return JSON.parse(localStorage.getItem(DICA_KEY)) || {}; } catch { return {}; } };
function hideDica(key, days = 7) {
  const h = dicasHidden(), now = todayIso();
  for (const k in h) if (h[k] < now) delete h[k];
  h[key] = addDays(now, days);
  localStorage.setItem(DICA_KEY, JSON.stringify(h));
}
const andList = (l) => (l.length <= 1 ? l.join('') : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1]);

// Pagamentos que ainda vão cair de hoje até a data d (quem recebeu nos últimos 14 dias).
function paysUntil(d) {
  let n = 0, total = 0;
  const today = todayIso();
  for (const mm of S.data.members) {
    const p = lastOf(mm.user_id);
    if (!p || p.received_on < addDays(today, -14)) continue;
    for (let day = addDays(p.received_on, 7); day <= d; day = addDays(day, 7)) if (day >= today) { n++; total += usualPay() || num(p.amount); }
  }
  return { n, total };
}

function dicas() {
  const out = [];
  const today = todayIso();
  const m = monthOf(today);
  const r = computeMonth(m);
  const bills = activeBills();
  const billCats = new Set(bills.map((b) => b.category_id).filter(Boolean));
  const p = lastPay();
  const w = p && today <= addDays(p.received_on, 6) ? payWeek(p) : null;

  // 1. Contas que vencem nas próximas 2 semanas × pagamentos que entram até lá.
  const soon = dueBills().filter((b) => daysUntil(b.due_on) <= 14);
  if (soon.length) {
    const total = soon.reduce((s, b) => s + dueAmount(b), 0);
    const last = soon[soon.length - 1].due_on;
    const pays = paysUntil(last);
    const gap = total - pays.total;
    const until = esc(dayLabel(last).toLowerCase());
    out.push({ key: 'vence-' + soon.map((b) => b.id + b.due_on).join(), icon: gap > 0 ? '⚠️' : '🗓️', tone: gap > 0 ? 'warn' : '',
      text: `Até ${until} vencem <b>${money0(total)}</b> (${esc(andList(soon.map((b) => b.name)))}). `
        + (pays.n ? `Até lá entram ~${money0(pays.total)} (${pays.n} pagamento${pays.n > 1 ? 's' : ''}). ` : 'Não entra nenhum pagamento até lá. ')
        + (gap > 0 ? `Os outros <b>${money0(gap)}</b> precisam sair do que vocês já têm guardado — segure o livre até pagar.` : 'Dá para cobrir com os pagamentos, se não gastar esse dinheiro antes.') });
  }

  // 2. Ritmo da semana: quanto dá por dia até o fim da semana do pagamento.
  if (w && w.livre > 0) {
    const daysLeft = daysUntil(w.end) + 1;
    const until = esc(dayLabel(w.end).toLowerCase());
    if (w.left <= 0) out.push({ key: 'semana-' + p.id, icon: '🛑', tone: 'bad', text: `O livre desta semana acabou. Até ${until}, só o essencial — o que passar sai das contas.` });
    else out.push({ key: 'semana-' + p.id, icon: '📅', text: `Dá para gastar <b>${money0(w.left / daysLeft)} por dia</b> até ${until} (${money0(w.left)} livres em ${daysLeft} dia${daysLeft > 1 ? 's' : ''}).` });
  }

  // 3. Como o mês deve fechar, no ritmo atual do dia a dia.
  const day = +today.slice(8, 10);
  const daily = r.exps.filter((e) => !billCats.has(e.category_id)).reduce((s, e) => s + num(e.amount), 0);
  const dailyProj = day >= 7 ? (daily / day) * daysIn(m) : daily;
  const fixed = (reservePerPay() * 52) / 12;
  const left = r.expected - fixed - dailyProj;
  if (r.expected > 0) {
    if (left < 0) out.push({ key: 'mes-neg-' + m, icon: '📉', tone: 'bad',
      text: `Se o dia a dia continuar no ritmo de agora, o mês fecha uns <b>${money0(-left)} no vermelho</b>. Cada ${money0(10)} a menos por semana no dia a dia = ${money0(43)} no mês.` });
    else if (left >= 40) {
      const n = paysUntil(addDays(addMonths(m, 1), -1)).n;
      const save = Math.max(5, Math.floor(left / 2 / Math.max(1, n) / 5) * 5);
      out.push({ key: 'mes-pos-' + m, icon: '🐷', tone: 'good',
        text: `Se o dia a dia continuar no ritmo de agora até o fim do mês, devem sobrar uns <b>${money0(left)}</b> no mês. Que tal guardar ${money0(save)} ${n > 1 ? 'de cada pagamento que falta' : 'logo que o próximo pagamento cair'}? Dinheiro que fica na conta acaba sendo gasto.` });
    }
  }

  // 4. Categoria do dia a dia que já passou da média dos 3 meses anteriores.
  let spike = null;
  for (const c of activeCats()) {
    if (billCats.has(c.id) || c.grp === 'save') continue;
    const prev = [1, 2, 3].map((k) => addMonths(m, -k)).map((mm) => S.data.expenses.filter((e) => e.category_id === c.id && e.spent_on.slice(0, 7) === mm.slice(0, 7)).reduce((s, e) => s + num(e.amount), 0));
    const months = prev.filter((v) => v > 0);
    if (months.length < 2) continue;
    const avg = months.reduce((s, v) => s + v, 0) / months.length;
    const now = r.exps.filter((e) => e.category_id === c.id).reduce((s, e) => s + num(e.amount), 0);
    if (avg >= 20 && now > avg * 1.15 && (!spike || now - avg > spike.now - spike.avg)) spike = { c, avg, now };
  }
  if (spike) out.push({ key: 'cat-' + spike.c.id + m, icon: esc(spike.c.emoji || '📊'), tone: 'warn',
    text: `${esc(spike.c.name)}: <b>${money0(spike.now)}</b> este mês, já acima da média (${money0(spike.avg)}) — e o mês ainda não acabou.` });

  // 5. Assinaturas e outros gastos fixos "de desejo": quanto custam no ano.
  const wants = bills.filter((b) => catById(b.category_id)?.grp === 'want').map((b) => ({ b, month: (billPerWeek(b) * 52) / 12 })).sort((a, b) => b.month - a.month);
  if (wants.length) {
    const total = wants.reduce((s, x) => s + x.month, 0);
    const top = wants[0];
    out.push({ key: 'assin-' + wants.map((x) => x.b.id).join(), icon: '📺',
      text: `Assinaturas e extras fixos: <b>${money0(total)} por mês</b> (${money0(total * 12)} por ano). Cortar ${esc(top.b.name)} sozinho = ${money0(top.month * 12)} por ano.` });
  }

  // 6. Contas que vêm de tempos em tempos sem data: sem data, sem aviso.
  const noDate = bills.filter((b) => (b.every === '2months' || b.every === 'year') && !b.due_on);
  if (noDate.length) out.push({ key: 'sem-data-' + noDate.map((b) => b.id).join(), icon: '🔔',
    text: `${esc(andList(noDate.map((b) => b.name)))} não ${noDate.length > 1 ? 'têm' : 'tem'} data de vencimento. Quando a conta chegar, coloque a data para o app avisar antes.`,
    act: 'bill-edit', id: noDate[0].id, label: 'Pôr data' });

  return out;
}

function dicasCard() {
  const hidden = dicasHidden(), today = todayIso();
  const list = dicas().filter((t) => !(hidden[t.key] >= today));
  if (!list.length) return '';
  const row = (t) => `<div class="dica ${t.tone ? 't-' + t.tone : ''}"><span class="dica-ic">${t.icon}</span>
    <div class="dica-tx">${t.text}${t.act ? ` <button class="link small" data-act="${t.act}" data-id="${esc(t.id || '')}">${t.label}</button>` : ''}</div>
    <button class="dica-x" data-act="dica-hide" data-key="${esc(t.key)}" aria-label="Esconder esta dica">✕</button></div>`;
  return `<section class="card dicas"><div class="card-h"><h3>💡 Dicas</h3><span class="muted small">feitas com os seus números</span></div>
    ${list.slice(0, 3).map(row).join('')}
    ${list.length > 3 ? `<details class="tbl"><summary class="small muted">mais ${list.length - 3} dica${list.length > 4 ? 's' : ''}</summary>${list.slice(3).map(row).join('')}</details>` : ''}
  </section>`;
}

// O mês num gráfico de rosca: para onde vai a renda (contas fixas, dia a dia, sobra).
function monthCard(r, isNow) {
  const billCats = new Set(activeBills().map((b) => b.category_id).filter(Boolean));
  const daily = r.exps.filter((e) => !billCats.has(e.category_id)).reduce((s, e) => s + num(e.amount), 0);
  const name = MONTHS[+S.month.slice(5, 7) - 1];
  const title = name.charAt(0).toUpperCase() + name.slice(1);
  const renda = isNow ? r.expected : r.income;
  const fixed = isNow ? (reservePerPay() * 52) / 12 : r.spent - daily;
  const left = renda - fixed - daily;
  const parts = [
    { key: 'need', label: isNow ? 'Contas fixas' : 'Contas fixas pagas', v: fixed, note: '' },
    { key: 'want', label: 'Dia a dia', v: daily, note: '' },
    { key: 'save', label: isNow ? 'Deve sobrar' : 'Sobrou', v: Math.max(0, left), note: '' },
  ];
  return `<section class="card"><div class="card-h"><h3>${title}</h3>
      <button class="link small" data-tab-go="renda">ver renda</button></div>
    <div class="donut-wrap">
      ${donut(parts, renda)}
      <div class="donut-legend">
        ${parts.map((p) => `<div class="lg-row"><i class="dot ${'g-' + p.key}"></i><span>${p.label}${p.note ? ` <span class="muted small">· ${p.note}</span>` : ''}</span>
          <b class="${p.key === 'save' ? (left < 0 ? 'bad' : 'pos') : ''}">${p.key === 'save' && left < 0 ? '− ' + money(-left) : money(p.v)}</b></div>`).join('')}
        ${left < 0 ? `<p class="bad small">⚠ Faltam ${money0(-left)} no mês.</p>` : ''}
      </div>
    </div>
    <p class="muted small">Renda: ${money(r.income)} recebidos${isNow && r.expected > r.income + 0.005 ? ` + ${money(r.expected - r.income)} previstos` : ''}.${isNow ? ' Contas fixas = média do mês.' : ''}</p>
  </section>`;
}

// Rosca simples: uma fatia por parte, 2px de folga entre elas, toque mostra o valor.
function donut(parts, total) {
  const sum = parts.reduce((s, p) => s + Math.max(0, p.v), 0);
  const R = 44, W = 16, C = 60;
  const pt = (a) => [C + R * Math.sin(a), C - R * Math.cos(a)];
  let g = `<circle cx="${C}" cy="${C}" r="${R}" class="donut-track" stroke-width="${W}" fill="none"/>`;
  let a0 = 0;
  for (const p of parts) {
    if (!(p.v > 0) || !sum) continue;
    const frac = p.v / sum;
    const a1 = a0 + frac * 2 * Math.PI;
    const tip = `${p.label}: ${money(p.v)} (${Math.round(frac * 100)}%)`;
    if (frac > 0.999) g += `<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke-width="${W}" class="arc g-${p.key} hit" data-tip="${esc(tip)}"/>`;
    else {
      const gap = Math.min(0.03, frac * 0.3);
      const [x0, y0] = pt(a0 + gap / 2), [x1, y1] = pt(a1 - gap / 2);
      g += `<path d="M${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}" fill="none" stroke-width="${W}" class="arc g-${p.key} hit" data-tip="${esc(tip)}"/>`;
    }
    a0 = a1;
  }
  g += `<text x="${C}" y="${C - 2}" class="donut-big">${money0(total)}</text><text x="${C}" y="${C + 13}" class="donut-sub">renda do mês</text>`;
  return `<svg viewBox="0 0 120 120" class="chart donut" role="img" aria-label="Para onde vai a renda do mês">${g}</svg>`;
}

function renderRenda() {
  const r = computeMonth(S.month);
  const pays = r.incomes.slice().sort((a, b) => b.received_on.localeCompare(a.received_on));
  const bills = (S.data.bills || []).slice().sort((a, b) => a.sort - b.sort);
  const reserve = reservePerPay();
  return `<section class="card"><div class="card-h"><h3>Pagamentos de ${esc(MONTHS[+S.month.slice(5, 7) - 1])}</h3>
      <button class="btn small" data-act="pay-new">＋ Recebi</button></div>
    ${pays.length ? pays.map((i) => `<button class="set-row" data-act="pay-edit" data-id="${esc(i.id)}">
        <span>${esc(dayLabel(i.received_on))}${S.data.members.length > 1 ? ` <span class="muted small">· ${esc(personName(i.person))}</span>` : ''}${i.note ? ` <span class="muted small">· ${esc(i.note)}</span>` : ''}</span>
        <b>${money(i.amount)}</b></button>`).join('')
      : '<p class="muted small">Nenhum pagamento lançado neste mês.</p>'}
    ${pays.length ? `<div class="kv"><span>Total do mês</span><b>${money(r.income)}</b></div>` : ''}
  </section>
  <section class="card"><div class="card-h"><h3>Contas fixas</h3><button class="btn small" data-act="bill-new">＋ Nova</button></div>
    <p class="muted small">O app divide cada conta pelas semanas: aluguel do mês ÷ 4,33, luz de 2 em 2 meses ÷ 8,67, conta do ano ÷ 52, mercado da semana inteiro.</p>
    ${bills.map((b) => `<button class="set-row ${b.active ? '' : 'archived'}" data-act="bill-edit" data-id="${esc(b.id)}">
        <span>${esc(b.emoji)} ${esc(b.name)} <span class="muted small">${money0(b.amount)} ${EVERY[b.every].unit}${b.active ? '' : ' · pausada'}</span>${b.due_on ? `<br><span class="small ${dueWhen(b).cls}">a pagar ${money(dueAmount(b))} · ${esc(dayLabel(b.due_on).toLowerCase())}</span>` : ''}</span>
        <span>${money(billPerWeek(b))}<span class="muted small">/sem</span></span></button>`).join('')}
    ${bills.length ? `<div class="kv"><span>Separar de cada pagamento</span><b>${money(reserve)}</b></div>` : ''}
  </section>
  ${r.expected ? planCard(r) : ''}`;
}

// Plano do mês: renda − contas fixas = sobra → desejos e poupança (por mês e por pagamento).
function planCard(r) {
  const fixedRows = r.catRows.filter((x) => x.fixed && x.budget > 0).sort((a, b) => b.budget - a.budget);
  const loose = activeBills().filter((b) => !catById(b.category_id)).reduce((s, b) => s + (billPerWeek(b) * 52) / 12, 0);
  const pay = usualPay() || num(lastPay()?.amount);
  const weekSobra = Math.max(0, pay - reservePerPay());
  const wp = wantShare();
  const part = (g, pct) => {
    const rows = r.catRows.filter((x) => x.cat.grp === g && !x.fixed && x.budget > 0);
    const v = (r.sobra * pct) / 100;
    return `<div class="kv"><span><i class="dot ${GROUPS[g].cls}"></i>${GROUPS[g].label} <span class="muted small">${pct}% da sobra</span></span><b>${money(v)}</b></div>
      ${rows.map((x) => `<div class="kv sub"><span>${esc(x.cat.emoji)} ${esc(x.cat.name)}</span><span>${money0(x.budget)}</span></div>`).join('')}`;
  };
  return `<section class="card"><div class="card-h"><h3>Plano do mês</h3><button class="link small" data-tab-go="ajustes">mudar divisão</button></div>
    <div class="kv"><span>Renda ${r.expected > r.income + 0.005 ? 'prevista' : 'do mês'}</span><b>${money(r.expected)}</b></div>
    <div class="kv"><span><i class="dot g-need"></i>Contas fixas</span><b>− ${money(r.fixedTotal)}</b></div>
    ${fixedRows.map((x) => `<div class="kv sub"><span>${esc(x.cat.emoji)} ${esc(x.cat.name)}</span><span>${money0(x.budget)}</span></div>`).join('')}
    ${loose > 0.5 ? `<div class="kv sub"><span>Sem categoria</span><span>${money0(loose)}</span></div>` : ''}
    <div class="kv total"><b>Sobra para dividir</b><b class="${r.expected < r.fixedTotal ? 'bad' : 'pos'}">${r.expected < r.fixedTotal ? '− ' + money(r.fixedTotal - r.expected) : money(r.sobra)}</b></div>
    ${r.sobra > 0 ? part('want', wp) + part('save', 100 - wp) : '<p class="bad small">⚠ As contas fixas passam da renda do mês — não sobra para desejos nem poupança.</p>'}
    ${pay && weekSobra > 0 ? `<p class="muted small">Em cada pagamento de ${money(pay)}: ${money(reservePerPay())} para as contas, <b>${money((weekSobra * wp) / 100)}</b> para desejos e <b>${money((weekSobra * (100 - wp)) / 100)}</b> para guardar.</p>` : ''}
  </section>`;
}

function renderGastos() {
  const r = computeMonth(S.month);
  let exps = r.exps.slice();
  if (S.filterPerson !== 'all') exps = exps.filter((e) => (S.filterPerson === 'both' ? !e.spent_by : e.spent_by === S.filterPerson));
  if (S.filterCat) exps = exps.filter((e) => (e.category_id || '') === S.filterCat);
  exps.sort((a, b) => (b.spent_on + (b.created_at || '')).localeCompare(a.spent_on + (a.created_at || '')));
  const total = exps.reduce((s, e) => s + num(e.amount), 0);
  const chips = [['all', 'Todos'], ...S.data.members.map((m) => [m.user_id, m.name]), ['both', 'Os dois']]
    .map(([id, n]) => `<button class="chip ${S.filterPerson === id ? 'on' : ''}" data-act="fperson" data-id="${esc(id)}">${esc(n)}</button>`).join('');
  const fc = S.filterCat !== '' ? (catById(S.filterCat) || { emoji: '❔', name: 'Sem categoria' }) : null;
  let out = `<section class="filters">${chips}
    ${fc ? `<button class="chip on" data-act="fcat-clear">${esc(fc.emoji)} ${esc(fc.name)} ✕</button>` : ''}</section>
    <div class="list-total"><span class="muted">${exps.length} ${exps.length === 1 ? 'gasto' : 'gastos'}</span><b>${money(total)}</b></div>`;
  if (!exps.length) out += `<p class="empty-msg muted">Nada lançado ${S.filterCat || S.filterPerson !== 'all' ? 'com esse filtro' : 'neste mês'}. Toque em ＋ para lançar.</p>`;
  let day = '';
  for (const e of exps) {
    if (e.spent_on !== day) {
      day = e.spent_on;
      const dt = exps.filter((x) => x.spent_on === day).reduce((s, x) => s + num(x.amount), 0);
      out += `<div class="day-h"><span>${esc(dayLabel(day))}</span><span>${money(dt)}</span></div>`;
    }
    const c = catById(e.category_id);
    out += `<button class="exp" data-act="edit" data-id="${esc(e.id)}">
      <span class="emoji ${c ? GROUPS[c.grp].cls : ''}">${esc(c?.emoji || '❔')}</span>
      <span class="exp-main"><b>${esc(e.note || c?.name || 'Sem categoria')}</b>
        <span class="muted small">${e.note ? esc(c?.name || 'Sem categoria') + ' · ' : ''}${esc(personName(e.spent_by))}</span></span>
      <span class="exp-amt">${money(e.amount)}</span>
    </button>`;
  }
  if (exps.length) out += `<div class="row center"><button class="btn small" data-act="csv">⬇ Baixar mês em planilha (CSV)</button></div>`;
  return out;
}

// ── Avisos no celular (contas a vencer) ───────────────────────────────────
const PUSH_FN = SUPABASE_URL ? SUPABASE_URL + '/functions/v1/lembretes' : '';
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const b64ToBytes = (b64) => Uint8Array.from(atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pushSub() { const reg = await navigator.serviceWorker?.getRegistration(); return reg?.pushManager ? reg.pushManager.getSubscription() : null; }
// 'demo' | 'needs-install' | 'unsupported' | 'blocked' | 'on' | 'off'
async function pushStatus() {
  if (S.store.demo) return 'demo';
  if (isIos() && !isInstalled()) return 'needs-install';
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'off';
  return (await pushSub()) ? 'on' : 'off';
}
async function enablePush() {
  // O iPhone só pergunta se o pedido vier direto do toque: este tem que ser o primeiro await.
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Os avisos não foram permitidos neste celular.');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await (await fetch(PUSH_FN)).json();
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
  const { endpoint, keys } = sub.toJSON();
  try { await S.store.savePush({ endpoint, household_id: H().id, p256dh: keys.p256dh, auth: keys.auth }); }
  catch (e) { await sub.unsubscribe(); throw e; }
  await fetch(PUSH_FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ test: endpoint }) }).catch(() => {});
}
async function disablePush() {
  const sub = await pushSub();
  if (!sub) return;
  await S.store.deletePush(sub.endpoint).catch(() => {});
  await sub.unsubscribe();
}
async function renderPushBox() {
  const box = $('#pushBox');
  if (!box) return;
  const st = await pushStatus();
  const msg = {
    demo: 'Os avisos funcionam só na versão online.',
    'needs-install': 'No iPhone, primeiro adicione o app à Tela de Início (Compartilhar → Adicionar à Tela de Início) e abra por lá.',
    unsupported: 'Este navegador não recebe avisos. No Android use o Chrome; no iPhone, o app instalado na Tela de Início.',
    blocked: 'Os avisos foram bloqueados. Libere nas configurações do celular (Notificações) e volte aqui.',
    on: '✓ Ligados neste celular. Avisamos 3 dias antes, na véspera e no dia de cada conta a pagar.',
    off: 'Receba um aviso 3 dias antes, na véspera e no dia de cada conta a pagar.',
  }[st];
  box.innerHTML = `<p class="small ${st === 'on' ? 'pos' : 'muted'}">${msg}</p>
    ${st === 'off' ? '<button class="btn primary" data-act="push-on">🔔 Ativar avisos neste celular</button>' : ''}
    ${st === 'on' ? '<div class="row"><button class="btn" data-act="push-test">Enviar um teste</button><button class="btn" data-act="push-off">Desligar</button></div>' : ''}`;
}

function renderAjustes() {
  const h = H();
  const meM = member(me());
  const cats = S.data.categories.slice().sort((a, b) => a.sort - b.sort);
  setTimeout(renderPushBox, 0);
  return `<section class="card"><h3>🔔 Avisos de contas</h3><div id="pushBox"><p class="muted small">…</p></div></section>
  <section class="card"><h3>Salário normal da semana</h3>
    <p class="muted small">O app usa este valor para prever as próximas semanas do mês. Semana com hora extra? Lance o valor real quando receber.</p>
    <form data-form="usual" class="row">
      <label class="amount grow"><span>€</span><input name="amount" inputmode="decimal" value="${moneyIn(h.usual_pay)}" placeholder="0,00" autocomplete="off"></label>
      <button class="btn primary" type="submit">Salvar</button>
    </form>
  </section>
  <section class="card"><h3>Como dividir a sobra</h3>
    <p class="muted small">Primeiro saem as contas fixas (aba Renda). O que sobra do salário vai para desejos e poupança nesta proporção.</p>
    <form data-form="pct" class="pct-form">
      <label class="field"><span><i class="dot g-want"></i>Desejos <span class="muted small">${GROUPS.want.hint}</span></span>
        <span class="pct-in"><input name="want" inputmode="numeric" value="${wantShare()}"> %</span></label>
      <div class="kv"><span><i class="dot g-save"></i>Poupança <span class="muted small">o resto</span></span><b>${100 - wantShare()}%</b></div>
      <div class="row"><button class="btn primary" type="submit">Salvar</button>
        <button class="btn" type="button" data-act="pct-default">Voltar para 60/40</button></div>
    </form>
  </section>
  <section class="card"><div class="card-h"><h3>Categorias</h3><button class="btn small" data-act="cat-new">＋ Nova</button></div>
    <p class="muted small">Categoria com conta fixa usa o valor da conta. Nas outras, o % é a fatia dela dentro de Desejos ou Poupança.</p>
    ${GROUP_KEYS.map((g) => {
      const list = cats.filter((c) => c.grp === g);
      const sum = list.filter((c) => !c.archived).reduce((s, c) => s + num(c.share), 0);
      return `<div class="cat-group muted small"><i class="dot ${GROUPS[g].cls}"></i>${GROUPS[g].label} <span class="${Math.round(sum) !== 100 ? 'warn' : ''}">· soma ${Math.round(sum)}%</span></div>
        ${list.map((c) => `<button class="set-row ${c.archived ? 'archived' : ''}" data-act="cat-edit" data-id="${esc(c.id)}">
          <span>${esc(c.emoji)} ${esc(c.name)}${c.archived ? ' <span class="muted small">(oculta)</span>' : ''}</span><span class="muted">${num(c.share)}%</span></button>`).join('')}`;
    }).join('')}
  </section>
  <section class="card"><h3>Nossa casa</h3>
    <form data-form="me" class="row">
      <label class="field grow"><span>Seu nome</span><input name="name" value="${esc(meM?.name || '')}" maxlength="30"></label>
      <button class="btn" type="submit">Salvar</button>
    </form>
    <div class="kv"><span>Pessoas</span><span>${S.data.members.map((m) => esc(m.name)).join(' e ')}</span></div>
    ${S.data.members.length < 2 ? `<div class="invite">
      <p>Para sua esposa entrar: ela entra neste app com o nome e a senha dela e digita o código:</p>
      <div class="code">${esc(h.invite_code)}</div>
      <button class="btn" data-act="share-invite">Enviar convite</button></div>` : ''}
    <div class="row"><button class="btn" data-act="csv-all">⬇ Planilha com tudo (CSV)</button></div>
  </section>
  <section class="card"><div class="kv"><span class="muted small">${S.store.demo ? 'Modo demo — dados só neste aparelho' : esc(loginName(S.user?.email))}</span>
    <button class="btn small" data-act="logout">${S.store.demo ? 'Apagar demo' : 'Sair'}</button></div>
    <p class="muted small">Versão ${APP_VERSION}</p></section>`;
}

// ── Folhas (formulários) ─────────────────────────────────────────────────
function openSheet(html) {
  $('#sheet').innerHTML = html;
  $('#sheetWrap').hidden = false;
  $('#sheet').scrollTop = 0;
  document.body.classList.add('locked');
}
function closeSheet() {
  $('#sheetWrap').hidden = true;
  $('#sheet').innerHTML = '';
  document.body.classList.remove('locked');
}

function recentCats() {
  // Mais usadas nos últimos 60 dias primeiro.
  const since = iso(new Date(Date.now() - 60 * 864e5));
  const count = new Map();
  for (const e of S.data.expenses) if (e.spent_on >= since) count.set(e.category_id, (count.get(e.category_id) || 0) + 1);
  return activeCats().slice().sort((a, b) => (count.get(b.id) || 0) - (count.get(a.id) || 0) || a.sort - b.sort);
}

function openExpense(e) {
  const isNew = !e;
  const isNowMonth = S.month === monthOf(todayIso());
  const date = e?.spent_on || (isNowMonth ? todayIso() : S.month.slice(0, 8) + pad(Math.min(daysIn(S.month), 28)));
  const who = e ? (e.spent_by || 'both') : (S.lastWho === 'me' ? me() : S.lastWho);
  const whoOpts = [...S.data.members.map((m) => [m.user_id, m.user_id === me() ? `${m.name} (eu)` : m.name]), ['both', 'Os dois']];
  const cats = isNew ? recentCats() : activeCats();
  if (e?.category_id && !cats.some((c) => c.id === e.category_id) && catById(e.category_id)) cats.push(catById(e.category_id));
  openSheet(`<form data-form="expense" data-id="${esc(e?.id || '')}">
    <div class="sheet-h"><h3>${isNew ? 'Novo gasto' : 'Editar gasto'}</h3><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">✕</button></div>
    <label class="amount"><span>€</span><input name="amount" inputmode="decimal" placeholder="0,00" required autocomplete="off" value="${e ? String(e.amount).replace('.', ',') : ''}"></label>
    <div class="cat-grid">${cats.map((c) => `<label class="cat-pick ${GROUPS[c.grp].cls}"><input type="radio" name="cat" value="${esc(c.id)}" ${e?.category_id === c.id ? 'checked' : ''} required>
      <span class="e">${esc(c.emoji)}</span><span class="n">${esc(c.name)}</span></label>`).join('')}</div>
    <div class="field"><span>Quem gastou</span><div class="seg">${whoOpts.map(([id, n]) => `<label><input type="radio" name="who" value="${esc(id)}" ${who === id ? 'checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div></div>
    <div class="row">
      <label class="field"><span>Data</span><input type="date" name="date" value="${date}" required></label>
      <label class="field grow"><span>Descrição (opcional)</span><input name="note" maxlength="80" value="${esc(e?.note || '')}" placeholder="ex.: Lidl"></label>
    </div>
    <div class="row"><button class="btn primary grow" type="submit">${isNew ? 'Salvar gasto' : 'Salvar'}</button>
      ${isNew ? '' : '<button class="btn danger" type="button" data-act="del">Apagar</button>'}</div>
  </form>`);
  if (isNew) focusAmount();
}

function openCategory(c) {
  const isNew = !c;
  openSheet(`<form data-form="category" data-id="${esc(c?.id || '')}">
    <div class="sheet-h"><h3>${isNew ? 'Nova categoria' : 'Editar categoria'}</h3><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">✕</button></div>
    <div class="row">
      <label class="field" style="width:5rem"><span>Ícone</span><input name="emoji" value="${esc(c?.emoji || '📦')}" maxlength="4" class="center"></label>
      <label class="field grow"><span>Nome</span><input name="name" value="${esc(c?.name || '')}" required maxlength="40"></label>
    </div>
    <div class="field"><span>Grupo</span><div class="seg">${GROUP_KEYS.map((g) => `<label><input type="radio" name="grp" value="${g}" ${(c?.grp || 'want') === g ? 'checked' : ''}><span>${GROUPS[g].label}</span></label>`).join('')}</div></div>
    <label class="field"><span>% dentro do grupo</span><input name="share" inputmode="numeric" value="${num(c?.share)}"></label>
    ${isNew ? '' : `<label class="check"><input type="checkbox" name="archived" ${c.archived ? 'checked' : ''}> Ocultar (some do lançamento; os gastos antigos ficam)</label>`}
    <button class="btn primary" type="submit">Salvar</button>
  </form>`);
}

function openPay(i) {
  const isNew = !i;
  openSheet(`<form data-form="pay" data-id="${esc(i?.id || '')}">
    <div class="sheet-h"><h3>${isNew ? 'Recebi o pagamento' : 'Editar pagamento'}</h3><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">✕</button></div>
    <label class="amount"><span>€</span><input name="amount" inputmode="decimal" placeholder="0,00" required autocomplete="off" value="${moneyIn(i?.amount)}"></label>
    ${S.data.members.length > 1 ? `<div class="field"><span>Quem recebeu</span>${whoSeg('who', i?.person || me(), false)}</div>` : ''}
    <div class="row">
      <label class="field"><span>Data</span><input type="date" name="date" value="${i?.received_on || defaultDate()}" required></label>
      <label class="field grow"><span>Nota (opcional)</span><input name="note" maxlength="60" value="${esc(i?.note || '')}" placeholder="ex.: hora extra"></label>
    </div>
    <div class="row"><button class="btn primary grow" type="submit">Salvar</button>
      ${isNew ? '' : '<button class="btn danger" type="button" data-act="pay-del">Apagar</button>'}</div>
  </form>`);
  focusAmount();
}

function openBill(b) {
  const isNew = !b;
  const cats = activeCats();
  openSheet(`<form data-form="bill" data-id="${esc(b?.id || '')}">
    <div class="sheet-h"><h3>${isNew ? 'Nova conta fixa' : 'Editar conta fixa'}</h3><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">✕</button></div>
    <div class="row">
      <label class="field" style="width:5rem"><span>Ícone</span><input name="emoji" value="${esc(b?.emoji || '🧾')}" maxlength="4" class="center"></label>
      <label class="field grow"><span>Nome</span><input name="name" value="${esc(b?.name || '')}" required maxlength="40" placeholder="ex.: Aluguel"></label>
    </div>
    <label class="field"><span>Valor de costume (se muda, use a média)</span><input name="amount" inputmode="decimal" value="${moneyIn(b?.amount)}" required placeholder="0,00 €" autocomplete="off"></label>
    <div class="field"><span>Paga</span><div class="seg">${EVERY_KEYS.map((k) => `<label><input type="radio" name="every" value="${k}" ${(b?.every || 'month') === k ? 'checked' : ''}><span>${EVERY[k].label}</span></label>`).join('')}</div></div>
    <label class="field"><span>Categoria dos gastos (para não contar como gasto livre)</span>
      <select name="cat"><option value="">—</option>${cats.map((c) => `<option value="${esc(c.id)}" ${b?.category_id === c.id ? 'selected' : ''}>${esc(c.emoji)} ${esc(c.name)}</option>`).join('')}</select></label>
    <div class="due-box"><span class="small"><b>Conta que já chegou</b> <span class="muted">(opcional)</span></span>
      <div class="row">
        <label class="field grow"><span>Valor desta conta</span><input name="due_amount" inputmode="decimal" value="${moneyIn(b?.due_amount)}" placeholder="0,00 €" autocomplete="off"></label>
        <label class="field grow"><span>Vence em</span><input type="date" name="due_on" value="${b?.due_on || ''}"></label>
      </div>
      <label class="check"><input type="checkbox" name="due_repeat" ${b?.due_repeat ? 'checked' : ''}> Repetir: depois de paga, vence de novo no mesmo dia do próximo período (aluguel, assinaturas)</label>
      <p class="muted small">Aparece no Painel em "Contas a pagar" até você tocar em ✓ Paguei.</p></div>
    ${isNew ? '' : `<label class="check"><input type="checkbox" name="paused" ${b.active ? '' : 'checked'}> Pausar (não separar dinheiro para ela por enquanto)</label>`}
    <div class="row"><button class="btn primary grow" type="submit">Salvar</button>
      ${isNew ? '' : '<button class="btn danger" type="button" data-act="bill-del">Apagar</button>'}</div>
  </form>`);
}

// Foco no mesmo toque, para o teclado do celular abrir.
function focusAmount() { $('#sheet [name=amount], #main .pay-quick [name=amount]')?.focus(); }

// ── Ações ────────────────────────────────────────────────────────────────
let toastTimer;
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button class="link" data-act="undo">Desfazer</button>' : ''}`;
  t.hidden = false;
  toast.undo = undo || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; toast.undo = null; }, undo ? 6000 : 2800);
}
function fail(err) { console.error(err); toast('Erro: ' + (err?.message || err)); }

async function refresh() {
  try {
    const d = await S.store.load();
    if (!d) { renderOnboarding(); return; }
    S.data = d;
    render();
  } catch (e) { fail(e); }
}

async function savePay(form) {
  const amount = parseMoney(form.amount.value);
  if (!(amount > 0)) { toast('Digite o valor recebido'); form.amount.focus(); return; }
  const id = form.dataset.id;
  const row = { amount, person: form.who?.value || me(), received_on: form.date.value };
  if (form.note) row.note = form.note.value.trim();
  if (id) row.id = id; else row.household_id = H().id;
  const saved = await S.store.saveIncome(row);
  S.payQuick = false;
  closeSheet();
  if (monthOf(row.received_on) !== S.month) S.month = monthOf(row.received_on);
  const reserve = reservePerPay();
  if (id) toast('Pagamento atualizado');
  else if (reserve > 0) toast(`Separe ${money0(reserve)} para as contas · livre ${money0(amount - reserve)}`, async () => { await S.store.deleteIncome(saved.id); await refresh(); });
  else toast(`${money(amount)} recebido`, async () => { await S.store.deleteIncome(saved.id); await refresh(); });
  await refresh();
}

async function confirmTap(el) {
  if (el.classList.contains('confirm')) return true;
  el.classList.add('confirm'); el.textContent = 'Toque de novo';
  return false;
}

function csv(rows) {
  const q = (v) => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + rows.map((r) => r.map(q).join(';')).join('\r\n');
}
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function expenseRows(list) {
  return [['Data', 'Valor', 'Categoria', 'Grupo', 'Quem', 'Descrição'],
    ...list.slice().sort((a, b) => a.spent_on.localeCompare(b.spent_on)).map((e) => {
      const c = catById(e.category_id);
      return [e.spent_on, String(e.amount).replace('.', ','), c?.name || '', c ? GROUPS[c.grp].label : '', personName(e.spent_by), e.note];
    })];
}

document.addEventListener('click', async (ev) => {
  const go = ev.target.closest('[data-tab-go]');
  if (go) { S.tab = go.dataset.tabGo; render(); scrollTo(0, 0); return; }
  const tabBtn = ev.target.closest('#nav [data-tab]');
  if (tabBtn) { S.tab = tabBtn.dataset.tab; render(); scrollTo(0, 0); return; }
  const el = ev.target.closest('[data-act]');
  if (!el) { hideTip(); return; }
  const act = el.dataset.act;
  try {
    if (act === 'month') { S.month = addMonths(S.month, +el.dataset.d); render(); }
    else if (act === 'today') { S.month = monthOf(todayIso()); render(); }
    else if (act === 'add') openExpense(null);
    else if (act === 'close') closeSheet();
    else if (act === 'edit') openExpense(S.data.expenses.find((e) => e.id === el.dataset.id));
    else if (act === 'del') {
      if (!el.classList.contains('confirm')) { el.classList.add('confirm'); el.textContent = 'Toque de novo'; return; }
      const id = $('#sheet form').dataset.id;
      const old = S.data.expenses.find((e) => e.id === id);
      await S.store.deleteExpense(id);
      closeSheet();
      await refresh();
      toast('Gasto apagado', async () => {
        const { id: _i, created_at: _c, ...rest } = old;
        await S.store.addExpense(rest); await refresh();
      });
    }
    else if (act === 'undo') { const u = toast.undo; $('#toast').hidden = true; toast.undo = null; if (u) await u(); }
    else if (act === 'cat-filter') { S.filterCat = el.dataset.id; S.filterPerson = 'all'; S.tab = 'gastos'; render(); scrollTo(0, 0); }
    else if (act === 'person-filter') { S.filterPerson = el.dataset.id; S.filterCat = ''; S.tab = 'gastos'; render(); scrollTo(0, 0); }
    else if (act === 'fperson') { S.filterPerson = el.dataset.id; render(); }
    else if (act === 'fcat-clear') { S.filterCat = ''; render(); }
    else if (act === 'dica-hide') { hideDica(el.dataset.key); render(); toast('Dica escondida por 7 dias'); }
    else if (act === 'pay-quick') { S.payQuick = true; render(); focusAmount(); }
    else if (act === 'pay-cancel') { S.payQuick = false; render(); }
    else if (act === 'pay-same') { const f = el.closest('form'); f.amount.value = el.dataset.v; f.amount.focus(); }
    else if (act === 'pay-new') openPay(null);
    else if (act === 'pay-edit') openPay(S.data.incomes.find((i) => i.id === el.dataset.id));
    else if (act === 'pay-del') {
      if (!(await confirmTap(el))) return;
      const id = $('#sheet form').dataset.id;
      const { id: _i, created_at: _c, ...old } = S.data.incomes.find((i) => i.id === id);
      await S.store.deleteIncome(id); closeSheet(); await refresh();
      toast('Pagamento apagado', async () => { await S.store.saveIncome(old); await refresh(); });
    }
    else if (act === 'bill-new') openBill(null);
    else if (act === 'bill-edit') openBill(S.data.bills.find((b) => b.id === el.dataset.id));
    else if (act === 'bill-paid') {
      const b = S.data.bills.find((x) => x.id === el.dataset.id);
      if (!b || !(await confirmTap(el))) return;
      const amt = dueAmount(b), before = { id: b.id, due_on: b.due_on, due_amount: b.due_amount ?? null };
      const next = b.due_repeat ? nextDue(b.due_on, b.every) : null;
      const saved = await S.store.addExpense({ household_id: H().id, amount: amt, category_id: b.category_id || null,
        spent_by: me(), spent_on: todayIso(), note: b.name });
      await S.store.saveBill({ id: b.id, due_on: next, due_amount: null });
      await refresh();
      toast(`${b.name} paga · ${money(amt)} lançado${next ? ` · próxima ${dayLabel(next).toLowerCase()}` : ''}`, async () => {
        await S.store.deleteExpense(saved.id); await S.store.saveBill(before); await refresh(); });
    }
    else if (act === 'bill-del') {
      if (!(await confirmTap(el))) return;
      await S.store.deleteBill($('#sheet form').dataset.id); closeSheet(); toast('Conta apagada'); await refresh();
    }
    else if (act === 'pct-default') { await S.store.updateHousehold(H().id, { pct_need: 0, pct_want: 60, pct_save: 40 }); toast('Sobra: 60% desejos, 40% poupança'); await refresh(); }
    else if (act === 'cat-new') openCategory(null);
    else if (act === 'cat-edit') openCategory(catById(el.dataset.id));
    else if (act === 'share-invite') {
      const text = `Entra no nosso app de finanças: ${location.origin + location.pathname} — cria sua conta e usa o código ${H().invite_code}`;
      if (navigator.share) await navigator.share({ text }).catch(() => {});
      else { await navigator.clipboard.writeText(text); toast('Convite copiado'); }
    }
    else if (act === 'csv') download(`gastos-${S.month.slice(0, 7)}.csv`, csv(expenseRows(computeMonth(S.month).exps)));
    else if (act === 'csv-all') {
      download('gastos-todos.csv', csv(expenseRows(S.data.expenses)));
      const inc = [['Data', 'Pessoa', 'Valor', 'Nota'], ...S.data.incomes.slice().sort((a, b) => a.received_on.localeCompare(b.received_on))
        .map((i) => [i.received_on, personName(i.person), String(i.amount).replace('.', ','), i.note || ''])];
      setTimeout(() => download('renda-todos.csv', csv(inc)), 400);
    }
    else if (act === 'push-on') {
      el.disabled = true;
      try { await enablePush(); toast('Avisos ligados — chegou um teste?'); } catch (e) { fail(e); }
      renderPushBox();
    }
    else if (act === 'push-off') { await disablePush(); toast('Avisos desligados neste celular'); renderPushBox(); }
    else if (act === 'push-test') {
      const sub = await pushSub();
      if (sub) await fetch(PUSH_FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ test: sub.endpoint }) });
      toast('Teste enviado');
    }
    else if (act === 'logout') { if (!S.store.demo) await disablePush().catch(() => {}); await S.store.signOut(); S.data = null; renderLogin(); }
  } catch (e) { fail(e); }
});

document.addEventListener('submit', async (ev) => {
  const form = ev.target;
  const kind = form.dataset.form;
  if (!kind) return;
  ev.preventDefault();
  const btn = form.querySelector('[type=submit]');
  if (btn) btn.disabled = true;
  try {
    if (kind === 'pay') await savePay(form);
    else if (kind === 'bill') {
      const amount = parseMoney(form.amount.value);
      if (!(amount > 0)) { toast('Digite o valor da conta'); form.amount.focus(); return; }
      const id = form.dataset.id;
      const row = { name: form.name.value.trim(), emoji: form.emoji.value.trim(), amount, every: form.every.value,
        category_id: form.cat.value || null, active: !form.paused?.checked,
        due_on: form.due_on.value || null, due_repeat: !!form.due_repeat.checked, due_amount: parseMoney(form.due_amount.value) > 0 ? parseMoney(form.due_amount.value) : null };
      if (row.due_amount && !row.due_on) { toast('Coloque a data de vencimento'); form.due_on.focus(); return; }
      if (id) row.id = id;
      else { row.household_id = H().id; row.sort = Math.max(0, ...(S.data.bills || []).map((b) => b.sort)) + 1; }
      await S.store.saveBill(row);
      closeSheet(); toast(`Conta salva · ${money(amount * EVERY[row.every].perWeek)} por semana`); await refresh();
    }
    else if (kind === 'expense') {
      const amount = parseMoney(form.amount.value);
      if (!(amount > 0)) { toast('Digite um valor'); form.amount.focus(); return; }
      const who = form.who.value;
      const row = {
        amount, category_id: form.cat.value || null, spent_by: who === 'both' ? null : who,
        spent_on: form.date.value, note: form.note.value.trim(),
      };
      S.lastWho = who === me() ? 'me' : who;
      localStorage.setItem('fin-last-who', S.lastWho);
      const id = form.dataset.id;
      if (id) { await S.store.updateExpense(id, row); closeSheet(); toast('Gasto atualizado'); }
      else {
        const saved = await S.store.addExpense({ household_id: H().id, ...row });
        closeSheet();
        toast(`${money(amount)} lançado`, async () => { await S.store.deleteExpense(saved.id); await refresh(); });
        if (monthOf(row.spent_on) !== S.month) S.month = monthOf(row.spent_on);
      }
      await refresh();
    }
    else if (kind === 'usual') {
      const v = parseMoney(form.amount.value);
      await S.store.updateHousehold(H().id, { usual_pay: v > 0 ? v : null });
      toast(v > 0 ? `Salário normal: ${money(v)} por semana` : 'Salário normal apagado'); await refresh();
    }
    else if (kind === 'pct') {
      const w = Math.round(parseMoney(form.want.value));
      if (!(w >= 0 && w <= 100)) { toast('Use um número de 0 a 100'); return; }
      await S.store.updateHousehold(H().id, { pct_need: 0, pct_want: w, pct_save: 100 - w });
      toast(`Sobra: ${w}% desejos, ${100 - w}% poupança`); await refresh();
    }
    else if (kind === 'category') {
      const id = form.dataset.id;
      const row = {
        name: form.name.value.trim(), emoji: form.emoji.value.trim(), grp: form.grp.value,
        share: Math.max(0, Math.min(100, parseMoney(form.share.value) || 0)),
        archived: !!form.archived?.checked,
      };
      if (id) row.id = id;
      else { row.household_id = H().id; row.sort = Math.max(0, ...S.data.categories.map((c) => c.sort)) + 1; }
      await S.store.saveCategory(row);
      closeSheet(); toast('Categoria salva'); await refresh();
    }
    else if (kind === 'me') { await S.store.renameMe(H().id, form.name.value.trim()); toast('Nome salvo'); await refresh(); }
    else if (kind === 'login') await doLogin(form, ev.submitter?.value);
    else if (kind === 'onboard') await doOnboard(form, ev.submitter?.value);
  } catch (e) { fail(e); }
  finally { if (btn && btn.isConnected) btn.disabled = false; }
});

// Dica (tooltip) dos gráficos: toque ou passe o mouse.
const tip = () => $('#tip');
function showTip(el, x, y) {
  tip().textContent = el.dataset.tip.replace(/&#10;/g, '\n');
  tip().hidden = false;
  const w = tip().offsetWidth;
  tip().style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px';
  tip().style.top = Math.max(8, y - tip().offsetHeight - 14) + 'px';
  document.querySelectorAll('.hit.on').forEach((h) => h.classList.remove('on'));
  el.classList.add('on');
}
function hideTip() { tip().hidden = true; document.querySelectorAll('.hit.on').forEach((h) => h.classList.remove('on')); }
document.addEventListener('pointerover', (ev) => { const h = ev.target.closest?.('.hit'); if (h && ev.pointerType === 'mouse') showTip(h, ev.clientX, ev.clientY); });
document.addEventListener('pointerout', (ev) => { if (ev.target.closest?.('.hit') && ev.pointerType === 'mouse') hideTip(); });
document.addEventListener('pointerup', (ev) => { const h = ev.target.closest?.('.hit'); if (h) { ev.stopPropagation(); showTip(h, ev.clientX, ev.clientY); } });
addEventListener('scroll', hideTip, { passive: true });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !$('#sheetWrap').hidden) closeSheet(); });

// ── Login e casa ─────────────────────────────────────────────────────────
function shell(html) {
  $('#top').hidden = true; $('#nav').hidden = true;
  main().innerHTML = `<section class="auth">${html}</section>`;
}

function renderLogin(msg = '') {
  shell(`<div class="logo">💶</div><h1>Finanças do casal</h1>
    <p class="muted">Entre com seu nome e senha.</p>
    <form data-form="login" class="card">
      <label class="field"><span>Nome</span><input name="login" autocomplete="username" autocapitalize="words" required></label>
      <label class="field"><span>Senha</span><input name="password" type="password" autocomplete="current-password" minlength="6" required></label>
      <button class="btn primary" type="submit" name="mode" value="in">Entrar</button>
      ${msg ? `<p class="msg">${esc(msg)}</p>` : ''}
    </form>`);
}

async function doLogin(form, mode = 'in') {
  const email = loginEmail(form.login.value), pw = form.password.value;
  if (mode === 'up') {
    const signedIn = await S.store.signUp(email, pw);
    if (!signedIn) { renderLogin('Conta criada. Abra o link de confirmação que chegou no seu e-mail e depois entre aqui.'); return; }
  } else {
    try { await S.store.signIn(email, pw); }
    catch (e) { if (/invalid login/i.test(e?.message || '')) { renderLogin('Nome ou senha errados.'); return; } throw e; }
  }
  await start();
}

function renderOnboarding() {
  shell(`<div class="logo">🏡</div><h1>Bem-vindo!</h1>
    <form data-form="onboard" class="card">
      <label class="field"><span>Seu nome (aparece nos gastos)</span><input name="name" required maxlength="30" autocomplete="given-name" value="${esc(loginName(S.user?.email).split(' ')[0])}"></label>
      <p class="muted small">É o primeiro de vocês dois? Crie a casa. Se o outro já criou, peça o código.</p>
      <button class="btn primary" type="submit" value="create">Criar nossa casa</button>
      <div class="or">ou</div>
      <label class="field"><span>Código de convite</span><input name="code" maxlength="6" autocapitalize="characters" placeholder="ex.: A1B2C3"></label>
      <button class="btn" type="submit" value="join">Entrar com código</button>
    </form>
    <button class="link" data-act="logout">Sair</button>`);
}

async function doOnboard(form, mode) {
  const name = form.name.value.trim();
  if (mode === 'join') {
    if (!form.code.value.trim()) { toast('Digite o código'); return; }
    await S.store.joinHousehold(form.code.value.trim(), name);
  } else {
    await S.store.createHousehold(name);
  }
  await refresh();
  if (S.data) S.store.subscribe(H().id, scheduleReload);
}

let reloadTimer;
function scheduleReload() { clearTimeout(reloadTimer); reloadTimer = setTimeout(refresh, 300); }

async function start() {
  S.user = await S.store.user();
  if (!S.user) { renderLogin(); return; }
  await refresh();
  if (S.data) S.store.subscribe(H().id, scheduleReload);
}

// Volta ao app depois de um tempo: busca os dados de novo.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (S.data && Date.now() - hiddenAt > 20000) { refresh(); S.store.subscribe(H().id, scheduleReload); }
});

(async () => {
  try {
    S.store = DEMO ? demoStore() : await supaStore();
    S.store.onAuth((u) => { if (!u) { S.data = null; renderLogin(); } });
    await start();
  } catch (e) {
    main().innerHTML = `<p class="empty-msg">Não foi possível abrir: ${esc(e.message || e)}</p>`;
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
