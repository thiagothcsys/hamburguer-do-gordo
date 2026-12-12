import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { handle, __resetSchemaCacheForTests } from "../functions/_lib/core.js";

// Mock do D1 sobre SQLite local (prepare/bind/first/all/run + batch).
// seedManual=true simula o caminho antigo (SQL rodado na mão);
// seedManual=false é o banco NOVO e VAZIO, como o do Thiago.
function makeDb(seedManual = true) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  if (seedManual) {
    const schema = readFileSync(new URL("../d1/schema.sql", import.meta.url), "utf8");
    sqlite.exec(schema);
    sqlite.exec(schema); // rodar 2x não pode quebrar nem duplicar
  }
  const db = {
    prepare(sql) {
      let binds = [];
      const stmt = {
        bind(...args) { binds = args; return stmt; },
        async first() { return sqlite.prepare(sql).get(...binds) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...binds) }; },
        async run() { sqlite.prepare(sql).run(...binds); return { success: true }; },
        _exec() { sqlite.prepare(sql).run(...binds); },
      };
      return stmt;
    },
    async batch(stmts) {
      sqlite.exec("BEGIN");
      try {
        for (const s of stmts) s._exec();
        sqlite.exec("COMMIT");
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
      return stmts.map(() => ({ success: true }));
    },
  };
  return { db, sqlite };
}

async function callOn(env, method, path, body, cookie) {
  const res = await handle(new Request(`https://loja.pages.dev${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env);
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get("set-cookie");
  return { status: res.status, data, cookie: setCookie ? setCookie.split(";")[0] : cookie };
}

const { db, sqlite } = makeDb();
const env = { DB: db };

async function call(method, path, body, cookie) {
  const res = await handle(new Request(`https://loja.pages.dev${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env);
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get("set-cookie");
  return { status: res.status, data, cookie: setCookie ? setCookie.split(";")[0] : cookie };
}

test("schema 2x: 31 produtos, 5 categorias, sem duplicar", () => {
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM products").get().n, 31);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM categories").get().n, 5);
  assert.equal(sqlite.prepare("SELECT price_cents FROM products WHERE name='Homer Burguer'").get().price_cents, 2599);
});

test("fluxo completo: pedido, admin, motoboy, tracking", async () => {
  // vitrine
  let r = await call("GET", "/api/storefront");
  assert.equal(r.status, 200);
  assert.equal(r.data.products.length, 31);
  assert.equal(r.data.store.min_order, 15);

  // fechado recusa
  sqlite.exec("UPDATE store_settings SET open_mode='closed'");
  r = await call("POST", "/api/orders", {
    customer_name: "Cliente Teste", phone: "87999990000", fulfillment: "delivery",
    address: "Rua A, 10", neighborhood: "Centro", payment: "pix",
    items: [{ product_id: "p-homer", qty: 1 }],
  });
  assert.equal(r.status, 403);

  // aberto: abaixo do mínimo recusa; válido usa preço do banco (ignora preço enviado)
  sqlite.exec("UPDATE store_settings SET open_mode='open'");
  r = await call("POST", "/api/orders", {
    customer_name: "Cliente Teste", phone: "87999990000", fulfillment: "delivery",
    address: "Rua A, 10", payment: "pix", items: [{ product_id: "p-agua", qty: 1 }],
  });
  assert.equal(r.status, 400);
  r = await call("POST", "/api/orders", {
    customer_name: "Cliente Teste", phone: "(87) 99999-0000", fulfillment: "delivery",
    address: "Rua A, 10", neighborhood: "Centro", payment: "dinheiro", change_for: 50,
    total: 0.01, items: [{ product_id: "p-smash", qty: 1, price: 0.01 }, { product_id: "p-coca350", qty: 1 }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.total, 20.99);
  const code = r.data.code;

  // tracking: telefone errado não revela, certo revela
  r = await call("POST", "/api/track", { code, phone: "87000000000" });
  assert.equal(r.status, 404);
  r = await call("POST", "/api/track", { code, phone: "87999990000" });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, "recebido");
  assert.ok(r.data.messages.length >= 1);

  // primeiro admin cria e trava o segundo
  r = await call("POST", "/api/auth/setup-admin", { name: "Thiago", email: "dono@loja.com", password: "senha-forte-1" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const adminCookie = r.cookie;
  assert.ok(adminCookie.includes("hg_session="));
  r = await call("POST", "/api/auth/setup-admin", { email: "outro@loja.com", password: "senha-forte-2" });
  assert.equal(r.status, 403);

  // motoboy se cadastra pendente: sem entregas
  r = await call("POST", "/api/auth/register-courier", {
    name: "Motoboy Um", phone: "87988887777", email: "moto1@loja.com", password: "senha-moto-1", plate: "ABC1D23",
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.status, "pending");
  const motoCookie = r.cookie;
  const motoId = r.data.user.id;
  r = await call("GET", "/api/courier/me", undefined, motoCookie);
  assert.deepEqual(r.data.orders, []);

  // admin não atribui para pendente; aprova com R$7 e atribui
  r = await call("GET", "/api/admin/data", undefined, adminCookie);
  assert.equal(r.status, 200);
  const orderId = r.data.orders[0].id;
  r = await call("PATCH", `/api/admin/orders/${orderId}`, { courier_id: motoId }, adminCookie);
  assert.equal(r.status, 400);
  r = await call("PATCH", `/api/admin/couriers/${motoId}`, { status: "approved", pay_per_delivery: 7 }, adminCookie);
  assert.equal(r.status, 200);
  r = await call("PATCH", `/api/admin/orders/${orderId}`, { courier_id: motoId, status: "preparando", prep_minutes: 30 }, adminCookie);
  assert.equal(r.status, 200);

  // segundo motoboy aprovado não vê nem mexe no pedido do outro
  r = await call("POST", "/api/auth/register-courier", {
    name: "Motoboy Dois", phone: "87977776666", email: "moto2@loja.com", password: "senha-moto-2",
  });
  const moto2Cookie = r.cookie;
  await call("PATCH", `/api/admin/couriers/${r.data.user.id}`, { status: "approved", pay_per_delivery: 7 }, adminCookie);
  r = await call("GET", "/api/courier/me", undefined, moto2Cookie);
  assert.deepEqual(r.data.orders, []);
  r = await call("PATCH", `/api/courier/orders/${orderId}`, { status: "saiu" }, moto2Cookie);
  assert.equal(r.status, 404);

  // motoboy certo: saiu -> entregue, cliente vê, taxa gravada
  r = await call("GET", "/api/courier/me", undefined, motoCookie);
  assert.equal(r.data.orders.length, 1);
  assert.equal(r.data.orders[0].courier_fee, 7);
  r = await call("PATCH", `/api/courier/orders/${orderId}`, { status: "saiu" }, motoCookie);
  assert.equal(r.status, 200);
  r = await call("PATCH", `/api/courier/orders/${orderId}`, { status: "entregue" }, motoCookie);
  assert.equal(r.status, 200);
  r = await call("POST", "/api/track", { code, phone: "87999990000" });
  assert.equal(r.data.status, "entregue");
  assert.ok(r.data.messages.some((m) => m.body.includes("Saiu para entrega")));
  assert.ok(r.data.messages.some((m) => m.body.includes("Entregue")));

  // troca de e-mail do admin exige senha atual; e-mail antigo para de entrar
  r = await call("POST", "/api/auth/change-email", { currentPassword: "errada", newEmail: "novo@loja.com" }, adminCookie);
  assert.equal(r.status, 403);
  r = await call("POST", "/api/auth/change-email", { currentPassword: "senha-forte-1", newEmail: "novo@loja.com" }, adminCookie);
  assert.equal(r.status, 200);
  r = await call("POST", "/api/auth/login", { email: "dono@loja.com", password: "senha-forte-1" });
  assert.equal(r.status, 401);
  r = await call("POST", "/api/auth/login", { email: "novo@loja.com", password: "senha-forte-1" });
  assert.equal(r.status, 200);

  // sem login, admin é barrado
  r = await call("GET", "/api/admin/data");
  assert.equal(r.status, 401);
});

test("login errado 5x bloqueia temporariamente", async () => {
  let r = await call("POST", "/api/auth/register-courier", {
    name: "Motoboy Três", phone: "87966665555", email: "moto3@loja.com", password: "senha-moto-3",
  });
  assert.equal(r.status, 201);
  for (let i = 0; i < 5; i++) {
    r = await call("POST", "/api/auth/login", { email: "moto3@loja.com", password: "errada" });
  }
  assert.equal(r.status, 429);
  r = await call("POST", "/api/auth/login", { email: "moto3@loja.com", password: "senha-moto-3" });
  assert.equal(r.status, 429);
});

test("banco NOVO e VAZIO: API cria schema+seed sozinha, sem duplicar", async () => {
  __resetSchemaCacheForTests();
  const fresh = makeDb(false);
  const freshEnv = { DB: fresh.db };
  // duas primeiras chamadas simultâneas
  const [a, b] = await Promise.all([
    callOn(freshEnv, "GET", "/api/storefront"),
    callOn(freshEnv, "GET", "/api/storefront"),
  ]);
  assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.equal(b.status, 200, JSON.stringify(b.data));
  assert.equal(a.data.products.length, 31);
  assert.equal(a.data.categories.length, 5);
  assert.equal(a.data.store.name, "Hambúrguer do Gordo");
  // chamada seguinte não duplica
  const c = await callOn(freshEnv, "GET", "/api/storefront");
  assert.equal(c.data.products.length, 31);
  assert.equal(fresh.sqlite.prepare("SELECT COUNT(*) n FROM products").get().n, 31);
  // produto apagado pelo admin NÃO ressuscita num isolate novo
  fresh.sqlite.exec("DELETE FROM products WHERE id = 'p-agua'");
  __resetSchemaCacheForTests();
  const d = await callOn(freshEnv, "GET", "/api/storefront");
  assert.equal(d.data.products.length, 30);
});

test("banco vazio: admin, pedido e tracking funcionam sem SQL manual", async () => {
  __resetSchemaCacheForTests();
  const fresh = makeDb(false);
  const freshEnv = { DB: fresh.db };
  let r = await callOn(freshEnv, "GET", "/api/auth/status");
  assert.equal(r.status, 200);
  assert.equal(r.data.hasAdmin, false);
  r = await callOn(freshEnv, "POST", "/api/auth/setup-admin",
    { name: "Thiago", email: "dono@loja.com", password: "senha-forte-1" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  fresh.sqlite.exec("UPDATE store_settings SET open_mode='open'");
  r = await callOn(freshEnv, "POST", "/api/orders", {
    customer_name: "Cliente Teste", phone: "87999990000", fulfillment: "delivery",
    address: "Rua A, 10", payment: "pix", items: [{ product_id: "p-homer", qty: 1 }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.total, 25.99);
  r = await callOn(freshEnv, "POST", "/api/track", { code: r.data.code, phone: "87999990000" });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, "recebido");
});

test("banco já semeado na mão continua íntegro (sem re-seed)", async () => {
  __resetSchemaCacheForTests();
  const seeded = makeDb(true);
  // admin já tinha mexido: preço alterado e produto apagado
  seeded.sqlite.exec("UPDATE products SET price_cents = 999 WHERE id = 'p-smash'");
  seeded.sqlite.exec("DELETE FROM products WHERE id = 'p-agua'");
  const r = await callOn({ DB: seeded.db }, "GET", "/api/storefront");
  assert.equal(r.status, 200);
  assert.equal(r.data.products.length, 30);
  assert.equal(r.data.products.find((p) => p.id === "p-smash").price, 9.99);
});

test("fotos: placeholder antigo migra, foto customizada do admin fica", async () => {
  __resetSchemaCacheForTests();
  const seeded = makeDb(true);
  // simula o banco já publicado: placeholders /cat-*.svg de volta
  seeded.sqlite.exec("UPDATE products SET image_url = '/cat-smash.svg'");
  seeded.sqlite.exec("UPDATE categories SET image_url = '/cat-bebidas.svg'");
  // ...mas um produto já tem foto própria do admin
  seeded.sqlite.exec("UPDATE products SET image_url = 'data:image/jpeg;base64,AAAA' WHERE id = 'p-homer'");
  let r = await callOn({ DB: seeded.db }, "GET", "/api/storefront");
  assert.equal(r.status, 200);
  assert.equal(r.data.products.find((p) => p.id === "p-smash").image_url, "/produtos/p-smash.jpg");
  assert.equal(r.data.products.find((p) => p.id === "p-coca350").image_url, "/produtos/p-coca350.jpg");
  assert.equal(r.data.products.find((p) => p.id === "p-homer").image_url, "data:image/jpeg;base64,AAAA");
  assert.ok(r.data.categories.every((c) => c.image_url.endsWith(".jpg")));
  // rodar de novo (isolate novo) não reverte nem duplica
  __resetSchemaCacheForTests();
  r = await callOn({ DB: seeded.db }, "GET", "/api/storefront");
  assert.equal(r.data.products.length, 31);
  assert.equal(r.data.products.find((p) => p.id === "p-homer").image_url, "data:image/jpeg;base64,AAAA");
  assert.ok(r.data.products.filter((p) => p.id !== "p-homer").every((p) => p.image_url.startsWith("/produtos/")));
});

test("hero: padrão antigo (logo) migra p/ hambúrguer, foto do admin fica", async () => {
  // banco novo e vazio já nasce com o hambúrguer no hero
  __resetSchemaCacheForTests();
  const fresh = makeDb(false);
  let r = await callOn({ DB: fresh.db }, "GET", "/api/storefront");
  assert.equal(r.status, 200);
  assert.equal(r.data.store.hero_image_url, "/hero-burger.jpg");
  assert.equal(r.data.store.logo_url, "/logo.jpg");

  // banco já publicado com a logo no hero: migra na primeira chamada
  __resetSchemaCacheForTests();
  const seeded = makeDb(true);
  seeded.sqlite.exec("UPDATE store_settings SET hero_image_url = '/logo.jpg'");
  r = await callOn({ DB: seeded.db }, "GET", "/api/storefront");
  assert.equal(r.data.store.hero_image_url, "/hero-burger.jpg");
  assert.equal(r.data.store.logo_url, "/logo.jpg");

  // admin trocou a foto principal: migração não sobrescreve, nem rodando 2x
  seeded.sqlite.exec("UPDATE store_settings SET hero_image_url = 'data:image/jpeg;base64,BBBB'");
  __resetSchemaCacheForTests();
  r = await callOn({ DB: seeded.db }, "GET", "/api/storefront");
  assert.equal(r.data.store.hero_image_url, "data:image/jpeg;base64,BBBB");
  __resetSchemaCacheForTests();
  r = await callOn({ DB: seeded.db }, "GET", "/api/storefront");
  assert.equal(r.data.store.hero_image_url, "data:image/jpeg;base64,BBBB");
});
