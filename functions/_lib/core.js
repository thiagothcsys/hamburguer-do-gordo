// Backend do Hambúrguer do Gordo — Cloudflare Pages Functions + D1.
// Sem Supabase, sem segredos no código: o banco entra pelo binding DB.
// O banco pode começar VAZIO: a primeira chamada à API cria tabelas,
// índices e o seed (loja, categorias e os 31 produtos) sozinha —
// ninguém precisa colar SQL no Console do D1 (ele não aceita o
// arquivo multi-statement inteiro: "No SQL statements detected").

import { DDL_STATEMENTS, SEED_STATEMENTS, PHOTO_MIGRATION_STATEMENTS } from "./schema.js";

// Cache por isolate: depois que o schema é garantido uma vez, as
// próximas chamadas neste isolate nem consultam o banco para isso.
let schemaPromise = null;

export function ensureSchema(db) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      // 1) Tabelas e índices (idempotente) + tabela de controle do seed.
      await db.batch([
        ...DDL_STATEMENTS.map((sql) => db.prepare(sql)),
        // Fotos: troca placeholders antigos /cat-*.svg pelas fotos reais
        // (só onde ainda é placeholder; foto do admin fica intacta).
        ...PHOTO_MIGRATION_STATEMENTS.map((sql) => db.prepare(sql)),
        db.prepare(
          "CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      ]);
      // 2) Seed já aplicado antes? (flag gravada na primeira vez)
      const flag = await db.prepare("SELECT value FROM schema_meta WHERE key = 'seeded_v1'").first();
      if (flag) return;
      // 3) Banco que já tinha dados (ex.: SQL rodado manualmente numa
      //    versão anterior): não semeia de novo, só marca a flag —
      //    assim produto apagado pelo admin nunca "ressuscita".
      const existing = await db.prepare(
        `SELECT (SELECT COUNT(*) FROM products) + (SELECT COUNT(*) FROM categories)
              + (SELECT COUNT(*) FROM store_settings) AS n`).first();
      if (existing && existing.n > 0) {
        await db.prepare("INSERT OR IGNORE INTO store_settings (id) VALUES (1)").run();
        await db.prepare("INSERT OR IGNORE INTO schema_meta (key, value) VALUES ('seeded_v1', 'existing')").run();
        return;
      }
      // 4) Banco novo e vazio: seed completo + flag, numa transação só.
      //    INSERT OR IGNORE protege contra duas primeiras chamadas
      //    simultâneas em isolates diferentes (sem duplicar nada).
      await db.batch([
        ...SEED_STATEMENTS.map((sql) => db.prepare(sql)),
        db.prepare("INSERT OR IGNORE INTO schema_meta (key, value) VALUES ('seeded_v1', 'auto')"),
      ]);
    })().catch((e) => {
      schemaPromise = null; // falhou: próxima chamada tenta de novo
      throw e;
    });
  }
  return schemaPromise;
}

// Só para os testes trocarem de banco em memória entre cenários.
export function __resetSchemaCacheForTests() {
  schemaPromise = null;
}

const enc = new TextEncoder();
const SESSION_COOKIE = "hg_session";
const SESSION_DAYS = 30;
const MAX_IMAGE_CHARS = 900000; // foto comprimida no navegador (~675 KB)

const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders },
  });
const fail = (msg, status = 400) => json({ error: msg }, status);
const digits = (v) => String(v || "").replace(/\D/g, "");
const reais = (cents) => Math.round(Number(cents || 0)) / 100;
const cents = (v) => Math.round(Number(String(v ?? 0).replace(",", ".")) * 100);
const nowIso = () => new Date().toISOString();
const uid = () => crypto.randomUUID();

function b64url(bytes) {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s) {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hashPassword(password, saltB64) {
  const salt = saltB64 ? fromB64url(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
  return { hash: b64url(new Uint8Array(bits)), salt: b64url(salt) };
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || "").trim());

// Aberto/fechado pelo relógio de Arcoverde (America/Sao_Paulo).
export function storeOpen(store, now = new Date()) {
  if (store.open_mode === "open") return true;
  if (store.open_mode === "closed") return false;
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(now);
  const [h, m] = parts.split(":").map(Number);
  const cur = (h % 24) * 60 + m;
  const [oh, om] = String(store.open_time).split(":").map(Number);
  const [ch, cm] = String(store.close_time).split(":").map(Number);
  const open = oh * 60 + om, close = ch * 60 + cm;
  return close > open ? cur >= open && cur < close : cur >= open || cur < close;
}

function publicStore(s) {
  return {
    id: 1, name: s.name, address: s.address, whatsapp: s.whatsapp, maps_url: s.maps_url,
    logo_url: s.logo_url, hero_image_url: s.hero_image_url,
    open_time: s.open_time, close_time: s.close_time, open_mode: s.open_mode,
    min_order: reais(s.min_order_cents), delivery_fee: reais(s.delivery_fee_cents),
    pix_key: s.pix_key, prep_minutes: s.prep_minutes, delivery_minutes: s.delivery_minutes,
    agent_enabled: Boolean(s.agent_enabled), agent_name: s.agent_name, agent_welcome: s.agent_welcome,
  };
}
const publicCategory = (c) => ({ id: c.id, name: c.name, image_url: c.image_url, sort: c.sort, active: Boolean(c.active) });
const publicProduct = (p) => ({
  id: p.id, category_id: p.category_id, name: p.name, description: p.description,
  price: reais(p.price_cents), image_url: p.image_url, badge: p.badge,
  available: Boolean(p.available), sort: p.sort,
});
const publicUser = (u) => u && ({
  id: u.id, email: u.email, role: u.role, name: u.name, phone: u.phone,
  plate: u.plate, neighborhood: u.neighborhood, status: u.status,
  pay_per_delivery: reais(u.per_delivery_cents), created_at: u.created_at,
});
function publicOrder(o, items = []) {
  return {
    id: o.id, code: o.code, customer_name: o.customer_name, phone: o.phone,
    fulfillment: o.fulfillment, address: o.address, neighborhood: o.neighborhood,
    reference: o.reference, payment: o.payment,
    change_for: o.change_for_cents === null ? null : reais(o.change_for_cents),
    notes: o.notes, subtotal: reais(o.subtotal_cents), delivery_fee: reais(o.delivery_fee_cents),
    total: reais(o.total_cents), status: o.status, prep_minutes: o.prep_minutes,
    eta_at: o.eta_at, courier_id: o.courier_id, courier_fee: reais(o.courier_fee_cents),
    created_at: o.created_at, confirmed_at: o.confirmed_at, out_at: o.out_at,
    delivered_at: o.delivered_at, canceled_at: o.canceled_at,
    order_items: items.map((i) => ({ name: i.name, price: reais(i.price_cents), qty: i.qty, note: i.note })),
  };
}

async function getStore(db) {
  return db.prepare("SELECT * FROM store_settings WHERE id = 1").first();
}
async function ordersWithItems(db, where = "", binds = [], limit = 300) {
  const { results: orders } = await db.prepare(
    `SELECT * FROM orders ${where} ORDER BY created_at DESC LIMIT ?`).bind(...binds, limit).all();
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const { results: items } = await db.prepare(
    `SELECT * FROM order_items WHERE order_id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
  const byOrder = new Map();
  items.forEach((i) => byOrder.set(i.order_id, [...(byOrder.get(i.order_id) || []), i]));
  return orders.map((o) => publicOrder(o, byOrder.get(o.id) || []));
}

async function createSession(db, userId) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256Hex(token), userId, expires).run();
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}
const clearCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
function sessionToken(request) {
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return m ? m[1] : null;
}
async function currentUser(db, request) {
  const token = sessionToken(request);
  if (!token) return null;
  const row = await db.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`).bind(await sha256Hex(token), nowIso()).first();
  return row || null;
}
async function addAgentMessage(db, orderId, body) {
  await db.prepare("INSERT INTO order_messages (id, order_id, sender, body, created_at) VALUES (?, ?, 'agente', ?, ?)")
    .bind(uid(), orderId, body, nowIso()).run();
}
const STATUS_MSG = {
  preparando: "Seu pedido entrou na chapa! 🔥 Já estamos preparando.",
  pronto: "Seu pedido ficou pronto! ✅",
  saiu: "Saiu para entrega! 🛵 Já já chega aí.",
  entregue: "Entregue! Bom apetite e obrigado pela preferência! 🍔",
  cancelado: "Seu pedido foi cancelado. Qualquer dúvida, chama a loja no WhatsApp.",
};
async function applyStatus(db, order, status, prepMinutes, store) {
  const now = nowIso();
  const sets = ["status = ?"], binds = [status];
  if (status === "preparando") {
    if (!order.confirmed_at) { sets.push("confirmed_at = ?"); binds.push(now); }
    if (prepMinutes > 0) {
      sets.push("prep_minutes = ?", "eta_at = ?");
      binds.push(prepMinutes, new Date(Date.now() +
        (prepMinutes + (order.fulfillment === "delivery" ? store.delivery_minutes : 0)) * 60000).toISOString());
    }
  }
  if (status === "saiu") {
    if (!order.out_at) { sets.push("out_at = ?"); binds.push(now); }
    sets.push("eta_at = ?");
    binds.push(new Date(Date.now() + store.delivery_minutes * 60000).toISOString());
  }
  if (status === "entregue" && !order.delivered_at) { sets.push("delivered_at = ?"); binds.push(now); }
  if (status === "cancelado" && !order.canceled_at) { sets.push("canceled_at = ?"); binds.push(now); }
  await db.prepare(`UPDATE orders SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, order.id).run();
  if (status !== order.status && STATUS_MSG[status]) await addAgentMessage(db, order.id, STATUS_MSG[status]);
}

export async function handle(request, env) {
  const db = env?.DB;
  if (!db) return fail("Banco D1 não ligado. No painel da Cloudflare: Pages → Settings → Functions → D1 database bindings → variável DB.", 503);
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;
  let body = {};
  if (method !== "GET") {
    try { body = await request.json(); } catch { body = {}; }
  }
  try {
    // Banco vazio se cria sozinho aqui (tabelas + cardápio), antes de
    // qualquer rota que usa o banco.
    await ensureSchema(db);
    // ---------- público ----------
    if (path === "/api/storefront" && method === "GET") {
      const [store, cats, prods] = await Promise.all([
        getStore(db),
        db.prepare("SELECT * FROM categories WHERE active = 1 ORDER BY sort").all(),
        db.prepare("SELECT * FROM products ORDER BY sort").all(),
      ]);
      if (!store) return fail("A loja ainda está sendo preparada. Recarregue a página em alguns segundos.", 503);
      return json({
        store: publicStore(store),
        categories: cats.results.map(publicCategory),
        products: prods.results.map(publicProduct),
      });
    }

    if (path === "/api/orders" && method === "POST") {
      const store = await getStore(db);
      if (!store) return fail("Loja ainda não configurada.", 503);
      if (!storeOpen(store)) {
        return fail(`A loja está fechada agora. Abrimos às ${String(store.open_time).slice(0, 5)}.`, 403);
      }
      const name = String(body.customer_name || "").trim();
      const phone = digits(body.phone);
      const fulfillment = body.fulfillment === "pickup" ? "pickup" : "delivery";
      if (!name || phone.length < 10) return fail("Informe nome e WhatsApp válidos.");
      if (fulfillment === "delivery" && !String(body.address || "").trim())
        return fail("Informe o endereço de entrega.");
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) return fail("A sacola está vazia.");
      let subtotal = 0;
      const lines = [];
      for (const item of items) {
        const p = await db.prepare("SELECT * FROM products WHERE id = ? AND available = 1")
          .bind(String(item.product_id || "")).first();
        if (!p) return fail("Um item da sacola não está disponível.");
        const qty = Math.min(99, Math.max(1, parseInt(item.qty, 10) || 1));
        subtotal += p.price_cents * qty;
        lines.push({ p, qty, note: String(item.note || "").slice(0, 200) });
      }
      if (subtotal < store.min_order_cents) {
        return fail(`Pedido mínimo de ${reais(store.min_order_cents).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.`);
      }
      const fee = fulfillment === "delivery" ? store.delivery_fee_cents : 0;
      const total = subtotal + fee;
      const prep = store.prep_minutes;
      const payment = ["pix", "dinheiro", "debito", "credito"].includes(body.payment) ? body.payment : "pix";
      const id = uid();
      let code = "";
      for (let attempt = 0; attempt < 8 && !code; attempt++) {
        const candidate = "HG-" + b64url(crypto.getRandomValues(new Uint8Array(5)))
          .replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 6).padEnd(6, "X");
        const exists = await db.prepare("SELECT id FROM orders WHERE code = ?").bind(candidate).first();
        if (!exists) code = candidate;
      }
      const eta = new Date(Date.now() +
        (prep + (fulfillment === "delivery" ? store.delivery_minutes : 0)) * 60000).toISOString();
      await db.prepare(
        `INSERT INTO orders (id, code, customer_name, phone, fulfillment, address, neighborhood, reference,
           payment, change_for_cents, notes, subtotal_cents, delivery_fee_cents, total_cents,
           prep_minutes, eta_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, code, name, phone, fulfillment,
          String(body.address || "").slice(0, 300), String(body.neighborhood || "").slice(0, 120),
          String(body.reference || "").slice(0, 200), payment,
          payment === "dinheiro" && body.change_for ? cents(body.change_for) : null,
          String(body.notes || "").slice(0, 400), subtotal, fee, total, prep, eta, nowIso()).run();
      for (const { p, qty, note } of lines) {
        await db.prepare(
          "INSERT INTO order_items (id, order_id, product_id, name, price_cents, qty, note) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .bind(uid(), id, p.id, p.name, p.price_cents, qty, note).run();
      }
      await addAgentMessage(db, id,
        `Pedido ${code} recebido, ${name.split(" ")[0]}! 🍔 Total ${reais(total).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}. Tempo estimado de preparo: ${prep} min. Eu te aviso por aqui a cada etapa.`);
      return json({ code, total: reais(total), prep_minutes: prep }, 201);
    }

    if (path === "/api/track" && method === "POST") {
      const order = await db.prepare("SELECT * FROM orders WHERE upper(code) = upper(?) AND phone = ?")
        .bind(String(body.code || "").trim(), digits(body.phone)).first();
      if (!order) return fail("Pedido não encontrado. Confira o código e o WhatsApp usado no pedido.", 404);
      const [items, msgs] = await Promise.all([
        db.prepare("SELECT * FROM order_items WHERE order_id = ?").bind(order.id).all(),
        db.prepare("SELECT sender, body, created_at FROM order_messages WHERE order_id = ? ORDER BY created_at").bind(order.id).all(),
      ]);
      const o = publicOrder(order, items.results);
      return json({
        code: o.code, customer_name: o.customer_name, status: o.status, fulfillment: o.fulfillment,
        payment: o.payment, subtotal: o.subtotal, delivery_fee: o.delivery_fee, total: o.total,
        prep_minutes: o.prep_minutes, eta_at: o.eta_at, created_at: o.created_at,
        confirmed_at: o.confirmed_at, out_at: o.out_at, delivered_at: o.delivered_at,
        items: o.order_items, messages: msgs.results,
      });
    }

    // ---------- autenticação ----------
    if (path === "/api/auth/status" && method === "GET") {
      const admin = await db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
      return json({ hasAdmin: Boolean(admin) });
    }
    if (path === "/api/auth/me" && method === "GET") {
      const user = await currentUser(db, request);
      const admin = await db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
      return json({ user: publicUser(user), hasAdmin: Boolean(admin) });
    }
    if (path === "/api/auth/setup-admin" && method === "POST") {
      const existing = await db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
      if (existing) return fail("O administrador já foi criado. Faça login com e-mail e senha.", 403);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!validEmail(email)) return fail("Informe um e-mail válido.");
      if (password.length < 8) return fail("A senha precisa de pelo menos 8 caracteres.");
      const dup = await db.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
      if (dup) return fail("Já existe conta com este e-mail. Faça login.");
      const { hash, salt } = await hashPassword(password);
      const id = uid();
      await db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, role, name, status, created_at)
         VALUES (?, ?, ?, ?, 'admin', ?, 'approved', ?)`)
        .bind(id, email, hash, salt, String(body.name || "Dono da loja").slice(0, 120), nowIso()).run();
      const user = await db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
      return json({ user: publicUser(user) }, 201, { "set-cookie": await createSession(db, id) });
    }
    if (path === "/api/auth/register-courier" && method === "POST") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const name = String(body.name || "").trim();
      const phone = digits(body.phone);
      if (!name || phone.length < 10) return fail("Informe nome completo e WhatsApp válido.");
      if (!validEmail(email)) return fail("Informe um e-mail válido.");
      if (password.length < 8) return fail("A senha precisa de pelo menos 8 caracteres.");
      const dup = await db.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
      if (dup) return fail("Já existe conta com este e-mail. Faça login.");
      const { hash, salt } = await hashPassword(password);
      const id = uid();
      await db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, role, name, phone, plate, neighborhood, status, created_at)
         VALUES (?, ?, ?, ?, 'courier', ?, ?, ?, ?, 'pending', ?)`)
        .bind(id, email, hash, salt, name.slice(0, 120), phone,
          String(body.plate || "").slice(0, 20), String(body.neighborhood || "").slice(0, 120), nowIso()).run();
      const user = await db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
      return json({ user: publicUser(user) }, 201, { "set-cookie": await createSession(db, id) });
    }
    if (path === "/api/auth/login" && method === "POST") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const user = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
      if (!user) return fail("E-mail ou senha incorretos.", 401);
      if (user.locked_until && user.locked_until > nowIso()) {
        return fail("Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.", 429);
      }
      const { hash } = await hashPassword(password, user.password_salt);
      if (!timingSafeEqual(hash, user.password_hash)) {
        const attempts = (user.failed_attempts || 0) + 1;
        const locked = attempts >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : null;
        await db.prepare("UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?")
          .bind(locked ? 0 : attempts, locked, user.id).run();
        return fail(locked
          ? "Muitas tentativas erradas. Aguarde 15 minutos e tente de novo."
          : "E-mail ou senha incorretos.", locked ? 429 : 401);
      }
      await db.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?").bind(user.id).run();
      return json({ user: publicUser(user) }, 200, { "set-cookie": await createSession(db, user.id) });
    }
    if (path === "/api/auth/logout" && method === "POST") {
      const token = sessionToken(request);
      if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
      return json({ ok: true }, 200, { "set-cookie": clearCookie });
    }
    if ((path === "/api/auth/change-email" || path === "/api/auth/change-password") && method === "POST") {
      const user = await currentUser(db, request);
      if (!user) return fail("Faça login para continuar.", 401);
      const { hash } = await hashPassword(String(body.currentPassword || ""), user.password_salt);
      if (!timingSafeEqual(hash, user.password_hash)) return fail("Senha atual incorreta.", 403);
      if (path.endsWith("change-email")) {
        const email = String(body.newEmail || "").trim().toLowerCase();
        if (!validEmail(email)) return fail("Informe um e-mail válido.");
        const dup = await db.prepare("SELECT id FROM users WHERE email = ? AND id != ?").bind(email, user.id).first();
        if (dup) return fail("Já existe conta com este e-mail.");
        await db.prepare("UPDATE users SET email = ? WHERE id = ?").bind(email, user.id).run();
      } else {
        const password = String(body.newPassword || "");
        if (password.length < 8) return fail("A nova senha precisa de pelo menos 8 caracteres.");
        const fresh = await hashPassword(password);
        await db.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?")
          .bind(fresh.hash, fresh.salt, user.id).run();
      }
      // Invalida as outras sessões, mantém a atual.
      const token = sessionToken(request);
      await db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?")
        .bind(user.id, await sha256Hex(token)).run();
      const updated = await db.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
      return json({ user: publicUser(updated) });
    }

    // ---------- admin ----------
    if (path.startsWith("/api/admin/")) {
      const user = await currentUser(db, request);
      if (!user || user.role !== "admin") return fail("Acesso de administrador necessário.", 401);

      if (path === "/api/admin/data" && method === "GET") {
        const [store, cats, prods, couriers, orders] = await Promise.all([
          getStore(db),
          db.prepare("SELECT * FROM categories ORDER BY sort").all(),
          db.prepare("SELECT * FROM products ORDER BY sort").all(),
          db.prepare("SELECT * FROM users WHERE role = 'courier' ORDER BY created_at DESC").all(),
          ordersWithItems(db),
        ]);
        return json({
          store: publicStore(store),
          categories: cats.results.map(publicCategory),
          products: prods.results.map(publicProduct),
          couriers: couriers.results.map(publicUser),
          orders,
        });
      }
      const orderMatch = path.match(/^\/api\/admin\/orders\/([^/]+)$/);
      if (orderMatch && method === "PATCH") {
        const order = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(orderMatch[1]).first();
        if (!order) return fail("Pedido não encontrado.", 404);
        const store = await getStore(db);
        if (body.courier_id !== undefined) {
          if (!body.courier_id) {
            await db.prepare("UPDATE orders SET courier_id = NULL, courier_fee_cents = 0 WHERE id = ?")
              .bind(order.id).run();
          } else {
            const courier = await db.prepare(
              "SELECT * FROM users WHERE id = ? AND role = 'courier' AND status = 'approved'")
              .bind(String(body.courier_id)).first();
            if (!courier) return fail("Só motoboy aprovado pode receber entrega.");
            await db.prepare("UPDATE orders SET courier_id = ?, courier_fee_cents = ? WHERE id = ?")
              .bind(courier.id, courier.per_delivery_cents, order.id).run();
          }
        }
        if (body.status) {
          const status = String(body.status);
          if (!["recebido", "preparando", "pronto", "saiu", "entregue", "cancelado"].includes(status))
            return fail("Status inválido.");
          const fresh = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(order.id).first();
          await applyStatus(db, fresh, status, parseInt(body.prep_minutes, 10) || 0, store);
        }
        return json({ ok: true });
      }
      if (path === "/api/admin/products" && method === "POST") {
        const err = validateProduct(body);
        if (err) return fail(err);
        const id = uid();
        await db.prepare(
          `INSERT INTO products (id, category_id, name, description, price_cents, image_url, badge, available, sort)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, body.category_id, String(body.name).trim(), String(body.description || ""),
            cents(body.price), String(body.image_url || ""), String(body.badge || ""),
            body.available === false ? 0 : 1, parseInt(body.sort, 10) || 0).run();
        return json({ id }, 201);
      }
      const productMatch = path.match(/^\/api\/admin\/products\/([^/]+)$/);
      if (productMatch && method === "PATCH") {
        const err = validateProduct(body);
        if (err) return fail(err);
        await db.prepare(
          `UPDATE products SET category_id = ?, name = ?, description = ?, price_cents = ?,
             image_url = ?, badge = ?, available = ?, sort = ? WHERE id = ?`)
          .bind(body.category_id, String(body.name).trim(), String(body.description || ""),
            cents(body.price), String(body.image_url || ""), String(body.badge || ""),
            body.available === false ? 0 : 1, parseInt(body.sort, 10) || 0, productMatch[1]).run();
        return json({ ok: true });
      }
      if (productMatch && method === "DELETE") {
        await db.prepare("DELETE FROM products WHERE id = ?").bind(productMatch[1]).run();
        return json({ ok: true });
      }
      if (path === "/api/admin/categories" && method === "POST") {
        const name = String(body.name || "").trim();
        if (!name) return fail("Informe o nome da categoria.");
        const id = uid();
        try {
          await db.prepare("INSERT INTO categories (id, name, sort) VALUES (?, ?, ?)")
            .bind(id, name, parseInt(body.sort, 10) || 99).run();
        } catch { return fail("Já existe uma categoria com esse nome."); }
        return json({ id }, 201);
      }
      const catMatch = path.match(/^\/api\/admin\/categories\/([^/]+)$/);
      if (catMatch && method === "PATCH") {
        const name = String(body.name || "").trim();
        if (!name) return fail("Informe o nome da categoria.");
        try {
          await db.prepare("UPDATE categories SET name = ? WHERE id = ?").bind(name, catMatch[1]).run();
        } catch { return fail("Já existe uma categoria com esse nome."); }
        return json({ ok: true });
      }
      const courierMatch = path.match(/^\/api\/admin\/couriers\/([^/]+)$/);
      if (courierMatch && method === "PATCH") {
        const status = String(body.status || "");
        if (!["pending", "approved", "rejected", "disabled"].includes(status)) return fail("Status inválido.");
        await db.prepare("UPDATE users SET status = ?, per_delivery_cents = ? WHERE id = ? AND role = 'courier'")
          .bind(status, cents(body.pay_per_delivery), courierMatch[1]).run();
        return json({ ok: true });
      }
      if (path === "/api/admin/store" && method === "PATCH") {
        const imageErr = [body.logo_url, body.hero_image_url]
          .some((v) => v && String(v).length > MAX_IMAGE_CHARS);
        if (imageErr) return fail("Foto muito grande. Use uma imagem menor (a foto é comprimida no navegador).");
        await db.prepare(
          `UPDATE store_settings SET name = ?, address = ?, whatsapp = ?, maps_url = ?, logo_url = ?,
             hero_image_url = ?, open_time = ?, close_time = ?, open_mode = ?, min_order_cents = ?,
             delivery_fee_cents = ?, pix_key = ?, prep_minutes = ?, delivery_minutes = ?,
             agent_enabled = ?, agent_name = ?, agent_welcome = ?, updated_at = ? WHERE id = 1`)
          .bind(String(body.name || "Hambúrguer do Gordo"), String(body.address || ""),
            digits(body.whatsapp), String(body.maps_url || ""), String(body.logo_url || "/logo.jpg"),
            String(body.hero_image_url || "/hero-burger.jpg"),
            String(body.open_time || "18:00").slice(0, 5), String(body.close_time || "22:00").slice(0, 5),
            ["auto", "open", "closed"].includes(body.open_mode) ? body.open_mode : "auto",
            cents(body.min_order), cents(body.delivery_fee), String(body.pix_key || ""),
            Math.max(1, parseInt(body.prep_minutes, 10) || 30),
            Math.max(0, parseInt(body.delivery_minutes, 10) || 0),
            body.agent_enabled ? 1 : 0, String(body.agent_name || "Gordinho"),
            String(body.agent_welcome || ""), nowIso()).run();
        return json({ ok: true });
      }
      return fail("Rota não encontrada.", 404);
    }

    // ---------- motoboy ----------
    if (path.startsWith("/api/courier/")) {
      const user = await currentUser(db, request);
      if (!user || user.role !== "courier") return fail("Faça login como motoboy.", 401);
      if (path === "/api/courier/me" && method === "GET") {
        const store = await getStore(db);
        const orders = user.status === "approved"
          ? await ordersWithItems(db, "WHERE courier_id = ?", [user.id], 100)
          : [];
        return json({ courier: publicUser(user), orders, storeAddress: store?.address || "" });
      }
      const m = path.match(/^\/api\/courier\/orders\/([^/]+)$/);
      if (m && method === "PATCH") {
        if (user.status !== "approved")
          return fail("Seu cadastro ainda não foi aprovado pela loja.", 403);
        const status = String(body.status || "");
        if (!["saiu", "entregue"].includes(status))
          return fail("Motoboy só pode marcar saiu para entrega ou entregue.");
        const order = await db.prepare("SELECT * FROM orders WHERE id = ? AND courier_id = ?")
          .bind(m[1], user.id).first();
        if (!order) return fail("Entrega não encontrada para você.", 404);
        const store = await getStore(db);
        await applyStatus(db, order, status, 0, store);
        return json({ ok: true });
      }
      return fail("Rota não encontrada.", 404);
    }

    return fail("Rota não encontrada.", 404);
  } catch (e) {
    console.error(e);
    return fail("Erro no servidor. Confira se o binding DB está ligado ao banco hamburguer-do-gordo e faça Retry deployment.", 500);
  }
}

function validateProduct(body) {
  if (!body.category_id) return "Escolha a categoria.";
  if (!String(body.name || "").trim()) return "Informe o nome do produto.";
  if (!(Number(String(body.price).replace(",", ".")) >= 0)) return "Informe um preço válido.";
  const img = String(body.image_url || "");
  if (img.length > MAX_IMAGE_CHARS)
    return "Foto muito grande (limite de ~675 KB depois de comprimida). Use uma foto menor ou um link.";
  if (img && !/^(data:image\/|https?:\/\/|\/)/.test(img)) return "Link de foto inválido.";
  return null;
}
