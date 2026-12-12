-- ============================================================
-- HAMBÚRGUER DO GORDO — banco D1 (Cloudflare / SQLite)
-- NÃO precisa rodar este arquivo: o site cria as tabelas e o
-- cardápio sozinho no primeiro acesso (ensureSchema na API).
-- Este arquivo fica só como documentação/alternativa manual.
-- Atenção: o Console do D1 NÃO aceita colar o arquivo inteiro
-- de uma vez ("No SQL statements detected") — se for rodar na
-- mão, use wrangler d1 execute --file ou rode comando a comando.
-- Pode rodar de novo: não apaga nada e não duplica o cardápio.
-- ============================================================

CREATE TABLE IF NOT EXISTS store_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'Hambúrguer do Gordo',
  address TEXT NOT NULL DEFAULT 'Av. José Bonifácio, 326 — Arcoverde/PE (posto de gasolina Petrovia)',
  whatsapp TEXT NOT NULL DEFAULT '5587991666696',
  maps_url TEXT NOT NULL DEFAULT 'https://www.google.com/maps/search/?api=1&query=Hamb%C3%BArguer+do+Gordo+Av.+Jos%C3%A9+Bonif%C3%A1cio+326+Arcoverde+PE',
  logo_url TEXT NOT NULL DEFAULT '/logo.jpg',
  hero_image_url TEXT NOT NULL DEFAULT '/hero-burger.jpg',
  open_time TEXT NOT NULL DEFAULT '18:00',
  close_time TEXT NOT NULL DEFAULT '22:00',
  open_mode TEXT NOT NULL DEFAULT 'auto' CHECK (open_mode IN ('auto','open','closed')),
  min_order_cents INTEGER NOT NULL DEFAULT 1500,
  delivery_fee_cents INTEGER NOT NULL DEFAULT 0,
  pix_key TEXT NOT NULL DEFAULT '',
  prep_minutes INTEGER NOT NULL DEFAULT 30,
  delivery_minutes INTEGER NOT NULL DEFAULT 20,
  agent_enabled INTEGER NOT NULL DEFAULT 1,
  agent_name TEXT NOT NULL DEFAULT 'Gordinho',
  agent_welcome TEXT NOT NULL DEFAULT 'Oi! Eu sou o Gordinho, assistente da loja. Posso ajudar com cardápio, preços, horário e o status do seu pedido.',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  image_url TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  image_url TEXT NOT NULL DEFAULT '',
  badge TEXT NOT NULL DEFAULT '',
  available INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  UNIQUE (category_id, name)
);

-- Usuários: admin (dono) e motoboys. Senha guardada só como hash PBKDF2 + salt.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','courier')),
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  plate TEXT NOT NULL DEFAULT '',
  neighborhood TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','disabled')),
  per_delivery_cents INTEGER NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  fulfillment TEXT NOT NULL DEFAULT 'delivery' CHECK (fulfillment IN ('delivery','pickup')),
  address TEXT NOT NULL DEFAULT '',
  neighborhood TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  payment TEXT NOT NULL DEFAULT 'pix' CHECK (payment IN ('pix','dinheiro','debito','credito')),
  change_for_cents INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  delivery_fee_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'recebido' CHECK (status IN ('recebido','preparando','pronto','saiu','entregue','cancelado')),
  prep_minutes INTEGER,
  eta_at TEXT,
  courier_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  courier_fee_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_at TEXT,
  out_at TEXT,
  delivered_at TEXT,
  canceled_at TEXT
);
CREATE INDEX IF NOT EXISTS orders_created_idx ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS orders_courier_idx ON orders (courier_id, created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS order_messages (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sender TEXT NOT NULL DEFAULT 'agente',
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS order_messages_idx ON order_messages (order_id, created_at);

-- ---------- seed: loja ----------
INSERT OR IGNORE INTO store_settings (id) VALUES (1);

-- ---------- seed: categorias ----------
INSERT OR IGNORE INTO categories (id, name, image_url, sort) VALUES
  ('cat-smash', 'Smash', '/cat-smash.jpg', 1),
  ('cat-smash2', 'Smash 2.0', '/cat-smash2.jpg', 2),
  ('cat-burger120', 'Hambúrguer 120g', '/cat-burger120.jpg', 3),
  ('cat-burger170', 'Hambúrguer 170g', '/cat-burger170.jpg', 4),
  ('cat-bebidas', 'Refrigerantes', '/cat-bebidas.jpg', 5);

-- ---------- seed: produtos (31) ----------
INSERT OR IGNORE INTO products (id, category_id, name, description, price_cents, image_url, badge, sort) VALUES
  ('p-smash', 'cat-smash', 'Smash', 'Pão, carne artesanal, queijo cheddar, cebola caramelizada e molho da casa', 1399, '/produtos/p-smash.jpg', 'QUERIDINHO', 1),
  ('p-smash-bacon', 'cat-smash', 'Smash bacon', 'Pão, carne artesanal, bacon, queijo cheddar, cebola caramelizada e molho da casa', 1699, '/produtos/p-smash-bacon.jpg', 'MAIS SABOR', 2),
  ('p-smash-calabresa', 'cat-smash', 'Smash calabresa', 'Pão, carne artesanal, calabresa, queijo cheddar, cebola caramelizada e molho da casa', 1599, '/produtos/p-smash-calabresa.jpg', '', 3),
  ('p-smash-salada', 'cat-smash', 'Smash salada', 'Pão, carne artesanal, queijo cheddar, salada, cebola caramelizada, ovo e molho da casa', 1499, '/produtos/p-smash-salada.jpg', '', 4),
  ('p-smash20', 'cat-smash2', 'Smash 2.0', 'Pão, 2 carnes artesanais, cheddar e cebola caramelizada', 1899, '/produtos/p-smash20.jpg', 'DOBRO DE SABOR', 1),
  ('p-smash-bacon20', 'cat-smash2', 'Smash bacon 2.0', 'Pão, 2 carnes artesanais, bacon, cheddar e cebola caramelizada', 2099, '/produtos/p-smash-bacon20.jpg', '', 2),
  ('p-smash20-calabresa', 'cat-smash2', 'Smash 2.0 calabresa', 'Pão, 2 carnes artesanais, cheddar, cebola caramelizada e calabresa', 1999, '/produtos/p-smash20-calabresa.jpg', '', 3),
  ('p-smash-salada20', 'cat-smash2', 'Smash salada 2.0', 'Pão, 2 carnes artesanais, cheddar, cebola caramelizada, salada e ovo', 1999, '/produtos/p-smash-salada20.jpg', '', 4),
  ('p-bart', 'cat-burger120', 'Bart Burguer', 'Hambúrguer artesanal 120g, acelga, cheddar, cebola caramelizada e molho da casa', 1699, '/produtos/p-bart.jpg', '', 1),
  ('p-lisa', 'cat-burger120', 'Lisa Burguer', 'Pão, hambúrguer artesanal 120g, acelga, cheddar, bacon, cebola caramelizada e molho da casa', 1899, '/produtos/p-lisa.jpg', '', 2),
  ('p-maggie', 'cat-burger120', 'Maggie Burguer', 'Pão, hambúrguer artesanal 120g, acelga, cheddar, calabresa, cebola caramelizada e molho da casa', 1899, '/produtos/p-maggie.jpg', '', 3),
  ('p-homer', 'cat-burger120', 'Homer Burguer', 'Pão, hambúrguer artesanal 120g, bacon, calabresa, acelga, tomate, ovo, cheddar, cebola caramelizada e molho da casa', 2599, '/produtos/p-homer.jpg', 'O MAIOR', 4),
  ('p-burguer170', 'cat-burger170', 'Burguer', 'Pão, 170g de carne artesanal, cebola caramelizada, cheddar e molho da casa', 1999, '/produtos/p-burguer170.jpg', '', 1),
  ('p-burguer-bacon170', 'cat-burger170', 'Burguer Bacon', 'Pão, 170g de carne artesanal, bacon, cebola caramelizada, cheddar e molho da casa', 2399, '/produtos/p-burguer-bacon170.jpg', '', 2),
  ('p-burguer-calabresa170', 'cat-burger170', 'Burguer Calabresa', 'Pão, 170g de carne artesanal, calabresa, cebola caramelizada, cheddar e molho da casa', 2299, '/produtos/p-burguer-calabresa170.jpg', '', 3),
  ('p-doritos', 'cat-burger170', 'Doritos Burguer', 'Pão, 170g de carne artesanal, cebola caramelizada, cheddar, Doritos e molho da casa', 2199, '/produtos/p-doritos.jpg', 'CROCANTE', 4),
  ('p-coca350', 'cat-bebidas', 'Coca-Cola 350ml', '', 700, '/produtos/p-coca350.jpg', '', 1),
  ('p-delvalle', 'cat-bebidas', 'Suco Del Valle Uva 450ml', '', 500, '/produtos/p-delvalle.jpg', '', 2),
  ('p-sprite350', 'cat-bebidas', 'Sprite lata 350ml', '', 600, '/produtos/p-sprite350.jpg', '', 3),
  ('p-fanta350', 'cat-bebidas', 'Fanta lata 350ml', '', 600, '/produtos/p-fanta350.jpg', '', 4),
  ('p-coca1l', 'cat-bebidas', 'Coca-Cola 1 litro', '', 1200, '/produtos/p-coca1l.jpg', 'PRA GALERA', 5),
  ('p-guarana350', 'cat-bebidas', 'Guaraná Antarctica 350ml', '', 600, '/produtos/p-guarana350.jpg', '', 6),
  ('p-guarana1l', 'cat-bebidas', 'Guaraná 1L', '', 1200, '/produtos/p-guarana1l.jpg', '', 7),
  ('p-cocazero350', 'cat-bebidas', 'Coca-Cola 350ml Zero', '', 700, '/produtos/p-cocazero350.jpg', '', 8),
  ('p-cocazero1l', 'cat-bebidas', 'Coca-Cola Zero 1 litro', '', 1200, '/produtos/p-cocazero1l.jpg', '', 9),
  ('p-spritefresh', 'cat-bebidas', 'Sprite Fresh 510ml', '', 700, '/produtos/p-spritefresh.jpg', '', 10),
  ('p-kapo', 'cat-bebidas', 'Suco Kapo Uva 200ml', '', 400, '/produtos/p-kapo.jpg', '', 11),
  ('p-agua', 'cat-bebidas', 'Água mineral 500ml', '', 300, '/produtos/p-agua.jpg', '', 12),
  ('p-aguagas', 'cat-bebidas', 'Água com gás 500ml', '', 500, '/produtos/p-aguagas.jpg', '', 13),
  ('p-schweppes', 'cat-bebidas', 'Schweppes Citrus 350ml', '', 700, '/produtos/p-schweppes.jpg', '', 14),
  ('p-h2o', 'cat-bebidas', 'H2O Limoneto 500ml', '', 700, '/produtos/p-h2o.jpg', '', 15);

-- Migração das fotos: troca só os placeholders antigos /cat-*.svg pelas
-- fotos reais; foto customizada do admin não é sobrescrita. Idempotente.
UPDATE products SET image_url = '/produtos/' || id || '.jpg'
 WHERE image_url LIKE '/cat-%.svg' AND id IN ('p-smash', 'p-smash-bacon', 'p-smash-calabresa', 'p-smash-salada', 'p-smash20', 'p-smash-bacon20', 'p-smash20-calabresa', 'p-smash-salada20', 'p-bart', 'p-lisa', 'p-maggie', 'p-homer', 'p-burguer170', 'p-burguer-bacon170', 'p-burguer-calabresa170', 'p-doritos', 'p-coca350', 'p-delvalle', 'p-sprite350', 'p-fanta350', 'p-coca1l', 'p-guarana350', 'p-guarana1l', 'p-cocazero350', 'p-cocazero1l', 'p-spritefresh', 'p-kapo', 'p-agua', 'p-aguagas', 'p-schweppes', 'p-h2o');
UPDATE categories SET image_url = replace(image_url, '.svg', '.jpg')
 WHERE image_url LIKE '/cat-%.svg';

-- Hero: troca a logo grande do topo pelo hambúrguer, só onde ainda
-- está o padrão antigo; foto trocada pelo admin não é sobrescrita.
UPDATE store_settings SET hero_image_url = '/hero-burger.jpg'
 WHERE hero_image_url = '/logo.jpg';
