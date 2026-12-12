import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api, post, patch, compressPhoto, money, digits, openStatus,
  STATUS_LABEL, PAYMENT_LABEL, type Store, type Category, type Product, type Order, type Courier,
} from "../lib/api";
import { Loading } from "../lib/ui";

export default function Admin() {
  const [user, setUser] = useState<any>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [setup, setSetup] = useState({ name: "", email: "", password: "", confirm: "" });
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [tab, setTab] = useState("pedidos");
  const [store, setStore] = useState<Store | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [soundOn, setSoundOn] = useState(false);
  const knownOrders = useRef<Set<string>>(new Set());
  const firstLoad = useRef(true);

  const load = useCallback(async () => {
    try {
      const data = await api("/api/admin/data");
      setStore(data.store); setCats(data.categories); setProducts(data.products);
      setCouriers(data.couriers);
      const list: Order[] = data.orders;
      if (!firstLoad.current && soundOn) {
        const fresh = list.filter((x) => x.status === "recebido" && !knownOrders.current.has(x.id));
        if (fresh.length) beep();
      }
      firstLoad.current = false;
      knownOrders.current = new Set(list.map((x) => x.id));
      setOrders(list);
    } catch { /* sessão expirada: próximo clique pede login */ }
  }, [soundOn]);

  useEffect(() => {
    api("/api/auth/me").then((data) => {
      setHasAdmin(data.hasAdmin);
      setUser(data.user);
      setIsAdmin(data.user?.role === "admin");
    }).catch(() => setIsAdmin(false));
  }, []);
  useEffect(() => {
    if (!isAdmin) return;
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [isAdmin, load]);

  function beep() {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      [0, 0.35, 0.7].forEach((d) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.25, ctx.currentTime + d);
        o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + 0.28);
      });
      navigator.vibrate?.([200, 100, 200]);
    } catch { /* sem som */ }
  }

  async function login() {
    setError("");
    try {
      const data = await post("/api/auth/login", { email, password });
      if (data.user.role !== "admin") {
        await post("/api/auth/logout", {});
        setError("Este e-mail é de motoboy, não de administrador."); return;
      }
      setUser(data.user); setIsAdmin(true);
    } catch (e: any) { setError(e.message); }
  }
  async function createAdmin() {
    setError("");
    if (setup.password.length < 8) { setError("A senha precisa de pelo menos 8 caracteres."); return; }
    if (setup.password !== setup.confirm) { setError("As senhas não conferem."); return; }
    try {
      const data = await post("/api/auth/setup-admin", setup);
      setUser(data.user); setHasAdmin(true); setIsAdmin(true);
    } catch (e: any) { setError(e.message); }
  }
  async function logout() { await post("/api/auth/logout", {}).catch(() => {}); location.href = "/"; }

  async function setStatus(o: Order, status: string, prep?: number) {
    try { await patch(`/api/admin/orders/${o.id}`, { status, prep_minutes: prep }); load(); }
    catch (e: any) { alert(e.message); }
  }
  async function assignCourier(o: Order, courierId: string) {
    try { await patch(`/api/admin/orders/${o.id}`, { courier_id: courierId || null }); load(); }
    catch (e: any) { alert(e.message); }
  }

  const pending = couriers.filter((c) => c.status === "pending");
  const approved = couriers.filter((c) => c.status === "approved");

  if (isAdmin === null) return <Loading />;
  if (!isAdmin) return (
    <main className="wrap" style={{ maxWidth: 440, padding: "50px 18px" }}>
      <div className="center"><img src="/logo.jpg" alt="" style={{ height: 150 }} />
        <h2>Área do <span className="amber">lojista</span></h2></div>
      {!hasAdmin ? <>
        <div className="warn">Primeiro acesso: crie agora o administrador da loja. Depois disso, este cadastro trava e só entra quem tiver e-mail e senha.</div>
        <label>Seu nome</label><input value={setup.name} onChange={(e) => setSetup({ ...setup, name: e.target.value })} />
        <label>E-mail</label><input value={setup.email} onChange={(e) => setSetup({ ...setup, email: e.target.value })} type="email" />
        <label>Senha (mín. 8 caracteres)</label><input value={setup.password} onChange={(e) => setSetup({ ...setup, password: e.target.value })} type="password" />
        <label>Confirmar senha</label><input value={setup.confirm} onChange={(e) => setSetup({ ...setup, confirm: e.target.value })} type="password"
          onKeyDown={(e) => e.key === "Enter" && createAdmin()} />
        {error && <div className="error">{error}</div>}
        <button className="btn mt" style={{ width: "100%" }} onClick={createAdmin}>Criar administrador e entrar</button>
      </> : <>
        <label>E-mail</label><input value={email} onChange={(e) => setEmail(e.target.value)} type="email" />
        <label>Senha</label><input value={password} onChange={(e) => setPassword(e.target.value)} type="password"
          onKeyDown={(e) => e.key === "Enter" && login()} />
        {error && <div className="error">{error}</div>}
        <button className="btn mt" style={{ width: "100%" }} onClick={login}>Entrar</button>
      </>}
      <p className="center mt"><a href="/">← Voltar ao site</a></p>
    </main>
  );
  if (!store) return <Loading />;
  const st = openStatus(store);

  return (
    <main className="wrap" style={{ paddingBottom: 60 }}>
      <header className="main">
        <img className="logo-img" src={store.logo_url || "/logo.jpg"} alt="" />
        <div><div className="brand-text">Painel do <span>lojista</span></div>
          <span className={`status-pill ${st.isOpen ? "open" : "closed"}`} style={{ margin: "4px 0" }}><span className="dot" />{st.label}</span></div>
        <div style={{ marginLeft: "auto" }} className="row">
          <button className="btn ghost small" onClick={() => { setSoundOn(!soundOn); if (!soundOn) beep(); }}>
            {soundOn ? "🔔 Som ligado" : "🔕 Ativar aviso sonoro"}</button>
          <a className="btn ghost small" href="/">Ver site</a>
          <button className="btn ghost small" onClick={logout}>Sair</button>
        </div>
      </header>
      {notice && <div className="ok">{notice}</div>}
      <div className="tabs no-print">
        {[["pedidos", "Pedidos"], ["cardapio", "Cardápio"], ["relatorios", "Relatórios"],
          ["motoboys", `Motoboys${pending.length ? ` (${pending.length} aguardando)` : ""}`],
          ["loja", "Loja / Localização"], ["acesso", "Acesso"]].map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === "pedidos" && (
        <OrdersTab orders={orders} approved={approved} setStatus={setStatus} assignCourier={assignCourier} store={store} />
      )}
      {tab === "cardapio" && <MenuTab cats={cats} products={products} reload={load} />}
      {tab === "relatorios" && <ReportsTab orders={orders} couriers={couriers} cats={cats} products={products} />}
      {tab === "motoboys" && <CouriersTab couriers={couriers} orders={orders} reload={load} />}
      {tab === "loja" && <StoreTab store={store} reload={load} setNotice={setNotice} />}
      {tab === "acesso" && <AccessTab user={user} setNotice={setNotice} />}
    </main>
  );
}

function OrdersTab({ orders, approved, setStatus, assignCourier, store }: any) {
  const [filter, setFilter] = useState("ativos");
  const list = orders.filter((o: Order) =>
    filter === "todos" ? true : filter === "ativos" ? !["entregue", "cancelado"].includes(o.status) : o.status === filter);
  return (
    <div>
      <div className="filters">
        {[["ativos", "Ativos"], ["recebido", "Recebidos"], ["preparando", "Preparando"], ["saiu", "Saiu"], ["entregue", "Entregues"], ["todos", "Todos"]].map(([id, l]) => (
          <button key={id} className={`pill ${filter === id ? "active" : ""}`} onClick={() => setFilter(id)}>{l}</button>
        ))}
      </div>
      {list.length === 0 && <p className="muted">Nenhum pedido aqui ainda.</p>}
      {list.map((o: Order) => (
        <div className="panel" key={o.id} style={o.status === "recebido" ? { borderColor: "var(--amber)" } : {}}>
          <div className="row between">
            <b style={{ fontSize: 18 }}>{o.code} · {o.customer_name}</b>
            <span className="pill active">{STATUS_LABEL[o.status]}</span>
          </div>
          <p className="muted small">
            {new Date(o.created_at).toLocaleString("pt-BR")} · {o.fulfillment === "delivery" ? "Entrega" : "Retirada"} ·
            {" "}{PAYMENT_LABEL[o.payment] || o.payment}{o.change_for ? ` (troco para ${money(o.change_for)})` : ""} ·
            {" "}<a href={`https://wa.me/55${digits(o.phone)}`} target="_blank" rel="noreferrer" style={{ color: "var(--amber)" }}>WhatsApp {o.phone}</a>
          </p>
          {o.fulfillment === "delivery" && <p className="small">📍 {o.address}{o.neighborhood ? ` — ${o.neighborhood}` : ""}{o.reference ? ` (${o.reference})` : ""}</p>}
          {(o.order_items || []).map((i, k) => (
            <div key={k} className="row between small"><span>{i.qty}x {i.name}{i.note ? ` (${i.note})` : ""}</span><span>{money(i.price * i.qty)}</span></div>
          ))}
          {o.notes && <p className="small">📝 {o.notes}</p>}
          <div className="row between mt"><span className="muted small">Entrega {money(o.delivery_fee)}</span><b className="price">{money(o.total)}</b></div>
          <div className="row mt" style={{ flexWrap: "wrap" }}>
            {o.status === "recebido" && <>
              <span className="small muted">Confirmar em:</span>
              {[20, 30, 40, 50].map((m) => (
                <button key={m} className="btn small" onClick={() => setStatus(o, "preparando", m)}>{m} min</button>
              ))}
              <button className="btn small ghost" onClick={() => {
                const m = Number(prompt("Tempo de preparo (minutos):", String(store.prep_minutes)));
                if (m > 0) setStatus(o, "preparando", m);
              }}>Outro tempo</button>
            </>}
            {o.status === "preparando" && <>
              <button className="btn small" onClick={() => setStatus(o, o.fulfillment === "delivery" ? "saiu" : "pronto")}>
                {o.fulfillment === "delivery" ? "Saiu para entrega" : "Pronto p/ retirada"}</button>
              {[20, 30, 40].map((m) => (
                <button key={m} className="btn small ghost" onClick={() => setStatus(o, "preparando", m)}>Ajustar p/ {m} min</button>
              ))}
            </>}
            {(o.status === "saiu" || o.status === "pronto") && (
              <button className="btn small green" onClick={() => setStatus(o, "entregue")}>Entregue</button>
            )}
            {!["entregue", "cancelado"].includes(o.status) && (
              <button className="btn small red" onClick={() => confirm(`Cancelar o pedido ${o.code}?`) && setStatus(o, "cancelado")}>Cancelar</button>
            )}
            <button className="btn small ghost no-print" onClick={() => window.print()}>Imprimir</button>
          </div>
          {o.fulfillment === "delivery" && !["entregue", "cancelado"].includes(o.status) && (
            <div className="row mt">
              <span className="small muted">Motoboy:</span>
              <select style={{ width: 260 }} value={o.courier_id || ""} onChange={(e) => assignCourier(o, e.target.value)}>
                <option value="">— selecionar (só aprovados) —</option>
                {approved.map((c: Courier) => <option key={c.id} value={c.id}>{c.name} ({money(c.pay_per_delivery)}/entrega)</option>)}
              </select>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function MenuTab({ cats, products, reload }: any) {
  const [editing, setEditing] = useState<any>(null);
  const [newCat, setNewCat] = useState("");
  async function saveProduct() {
    const p = editing;
    const payload = {
      category_id: p.category_id, name: p.name, description: p.description || "",
      price: Number(String(p.price).replace(",", ".")), image_url: p.image_url || "",
      badge: p.badge || "", available: p.available !== false, sort: Number(p.sort || 0),
    };
    try {
      if (p.id) await patch(`/api/admin/products/${p.id}`, payload);
      else await post("/api/admin/products", payload);
      setEditing(null); reload();
    } catch (e: any) { alert(e.message); }
  }
  async function uploadPhoto(file: File) {
    try { setEditing({ ...editing, image_url: await compressPhoto(file) }); }
    catch (e: any) { alert(e.message); }
  }
  return (
    <div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn small" onClick={() => setEditing({ category_id: cats[0]?.id, name: "", description: "", price: "", image_url: "", badge: "", available: true, sort: 99 })}>+ Novo produto</button>
        <input style={{ width: 220 }} placeholder="Nova categoria" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
        <button className="btn small ghost" onClick={async () => {
          if (!newCat.trim()) return;
          try { await post("/api/admin/categories", { name: newCat.trim(), sort: cats.length + 1 }); setNewCat(""); reload(); }
          catch (e: any) { alert(e.message); }
        }}>+ Categoria</button>
      </div>
      {cats.map((c: Category) => (
        <div key={c.id} className="mt">
          <div className="row between"><h3>{c.name}</h3>
            <button className="btn small ghost" onClick={async () => {
              const name = prompt("Nome da categoria:", c.name);
              if (name) { await patch(`/api/admin/categories/${c.id}`, { name }).catch((e: any) => alert(e.message)); reload(); }
            }}>Renomear</button></div>
          <table><thead><tr><th>Foto</th><th>Produto</th><th>Preço</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {products.filter((p: Product) => p.category_id === c.id).map((p: Product) => (
                <tr key={p.id}>
                  <td><img src={p.image_url || "/logo.jpg"} alt="" style={{ width: 52, height: 40, objectFit: "cover", borderRadius: 8 }} /></td>
                  <td><b>{p.name}</b><div className="muted small">{p.description}</div></td>
                  <td>{money(p.price)}</td>
                  <td>{p.available ? "✅ Disponível" : "🚫 Esgotado"}</td>
                  <td><div className="row">
                    <button className="btn small" onClick={() => setEditing({ ...p })}>Editar</button>
                    <button className="btn small ghost" onClick={async () => {
                      await patch(`/api/admin/products/${p.id}`, { ...p, available: !p.available }); reload();
                    }}>{p.available ? "Esgotar" : "Voltar"}</button>
                    <button className="btn small red" onClick={async () => {
                      if (confirm(`Apagar ${p.name}?`)) { await api(`/api/admin/products/${p.id}`, { method: "DELETE" }); reload(); }
                    }}>Apagar</button>
                  </div></td>
                </tr>
              ))}
            </tbody></table>
        </div>
      ))}
      {editing && (
        <div className="modal" onClick={() => setEditing(null)}>
          <div className="box" onClick={(e) => e.stopPropagation()}>
            <h3>{editing.id ? "Editar produto" : "Novo produto"}</h3>
            {editing.image_url && <img src={editing.image_url} alt="" style={{ width: "100%", height: 180, objectFit: "cover", borderRadius: 12, marginTop: 10 }} />}
            <label>Foto (enviar do celular/computador — é comprimida automaticamente)</label>
            <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && uploadPhoto(e.target.files[0])} />
            <label>…ou link da foto</label>
            <input value={editing.image_url || ""} onChange={(e) => setEditing({ ...editing, image_url: e.target.value })} />
            <label>Nome</label>
            <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            <label>Descrição</label>
            <textarea value={editing.description || ""} onChange={(e) => setEditing({ ...editing, description: e.target.value })} rows={2} />
            <label>Preço (R$)</label>
            <input value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} inputMode="decimal" />
            <label>Categoria</label>
            <select value={editing.category_id} onChange={(e) => setEditing({ ...editing, category_id: e.target.value })}>
              {cats.map((c: Category) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <label>Selo (ex.: QUERIDINHO) — opcional</label>
            <input value={editing.badge || ""} onChange={(e) => setEditing({ ...editing, badge: e.target.value })} />
            <label>Ordem na lista</label>
            <input value={editing.sort ?? 0} onChange={(e) => setEditing({ ...editing, sort: e.target.value })} inputMode="numeric" />
            <div className="row mt">
              <button className="btn" onClick={saveProduct}>Salvar</button>
              <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ReportsTab({ orders, couriers, cats, products }: any) {
  const [period, setPeriod] = useState("7");
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const list = useMemo(() => {
    const now = new Date();
    let start: Date, end = new Date(now.getTime() + 86400000);
    if (period === "custom") {
      start = from ? new Date(from + "T00:00:00") : new Date(0);
      end = to ? new Date(to + "T23:59:59") : end;
    } else {
      start = new Date(now); start.setHours(0, 0, 0, 0);
      if (period !== "hoje") start.setDate(start.getDate() - (Number(period) - 1));
    }
    return orders.filter((o: Order) => {
      const d = new Date(o.created_at);
      return d >= start && d <= end && o.status !== "cancelado";
    });
  }, [orders, period, from, to]);
  const total = list.reduce((a: number, o: Order) => a + o.total, 0);
  const byDay = useMemo(() => {
    const map = new Map<string, number>();
    list.forEach((o: Order) => {
      const k = new Date(o.created_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
      map.set(k, (map.get(k) || 0) + o.total);
    });
    return [...map.entries()].slice(-14);
  }, [list]);
  const maxDay = Math.max(1, ...byDay.map(([, v]) => v));
  const topProducts = useMemo(() => {
    const map = new Map<string, { qty: number; total: number }>();
    list.forEach((o: Order) => (o.order_items || []).forEach((i) => {
      const cur = map.get(i.name) || { qty: 0, total: 0 };
      cur.qty += i.qty; cur.total += i.price * i.qty; map.set(i.name, cur);
    }));
    return [...map.entries()].sort((a, b) => b[1].qty - a[1].qty).slice(0, 10);
  }, [list]);
  const byPayment = useMemo(() => {
    const map = new Map<string, number>();
    list.forEach((o: Order) => map.set(o.payment, (map.get(o.payment) || 0) + o.total));
    return [...map.entries()];
  }, [list]);
  const byCourier = couriers.map((c: Courier) => {
    const mine = list.filter((o: Order) => o.courier_id === c.id && o.status === "entregue");
    return { c, n: mine.length, total: mine.reduce((a: number, o: Order) => a + o.courier_fee, 0) };
  }).filter((x: any) => x.n > 0);

  function exportCsv() {
    const rows = [["codigo", "data", "cliente", "telefone", "tipo", "pagamento", "status", "total"],
      ...list.map((o: Order) => [o.code, new Date(o.created_at).toLocaleString("pt-BR"), o.customer_name, o.phone,
        o.fulfillment, o.payment, o.status, String(o.total).replace(".", ",")])];
    const csv = rows.map((r: string[]) => r.map((v: string) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = "relatorio-hamburguer-do-gordo.csv"; a.click();
  }
  return (
    <div>
      <div className="row no-print" style={{ flexWrap: "wrap" }}>
        {[["hoje", "Hoje"], ["7", "7 dias"], ["30", "30 dias"], ["custom", "Personalizado"]].map(([id, l]) => (
          <button key={id} className={`pill ${period === id ? "active" : ""}`} onClick={() => setPeriod(id)}>{l}</button>
        ))}
        {period === "custom" && <>
          <input type="date" style={{ width: 170 }} value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" style={{ width: 170 }} value={to} onChange={(e) => setTo(e.target.value)} />
        </>}
        <button className="btn small ghost" onClick={exportCsv}>Exportar CSV</button>
        <button className="btn small ghost" onClick={() => window.print()}>Imprimir</button>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="muted small">Vendas no período</span><b>{money(total)}</b></div>
        <div className="kpi"><span className="muted small">Pedidos</span><b>{list.length}</b></div>
        <div className="kpi"><span className="muted small">Ticket médio</span><b>{money(list.length ? total / list.length : 0)}</b></div>
        <div className="kpi"><span className="muted small">Entregues</span><b>{list.filter((o: Order) => o.status === "entregue").length}</b></div>
      </div>
      <div className="panel">
        <h3>Vendas por dia</h3>
        {byDay.length === 0 && <p className="muted small">Sem vendas no período.</p>}
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end", height: 150, marginTop: 14 }}>
          {byDay.map(([d, v]) => (
            <div key={d} style={{ flex: 1, textAlign: "center" }}>
              <div className="small" style={{ color: "var(--amber)", fontWeight: 800 }}>{Math.round(v)}</div>
              <div style={{ background: "var(--amber)", borderRadius: "6px 6px 0 0", height: Math.max(4, (v / maxDay) * 110) }} />
              <div className="muted small">{d}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="panel"><h3>Produtos mais vendidos</h3>
        <table><tbody>{topProducts.map(([name, v]: any) => (
          <tr key={name}><td>{name}</td><td>{v.qty} un.</td><td>{money(v.total)}</td></tr>))}</tbody></table>
        {topProducts.length === 0 && <p className="muted small">Sem dados.</p>}
      </div>
      <div className="panel"><h3>Por forma de pagamento</h3>
        <table><tbody>{byPayment.map(([p, v]: any) => (
          <tr key={p}><td>{PAYMENT_LABEL[p] || p}</td><td>{money(v)}</td></tr>))}</tbody></table>
      </div>
      <div className="panel"><h3>Entregas por motoboy</h3>
        <table><tbody>{byCourier.map(({ c, n, total: t }: any) => (
          <tr key={c.id}><td>{c.name}</td><td>{n} entregas</td><td>{money(t)} a receber</td></tr>))}</tbody></table>
        {byCourier.length === 0 && <p className="muted small">Nenhuma entrega concluída no período.</p>}
      </div>
    </div>
  );
}

function CouriersTab({ couriers, orders, reload }: any) {
  const [pay, setPay] = useState<Record<string, string>>({});
  async function setCourier(c: Courier, status: string) {
    const payload: any = { status };
    if (status === "approved") payload.pay_per_delivery = Number((pay[c.id] || String(c.pay_per_delivery)).replace(",", "."));
    try { await patch(`/api/admin/couriers/${c.id}`, payload); reload(); }
    catch (e: any) { alert(e.message); }
  }
  const pending = couriers.filter((c: Courier) => c.status === "pending");
  const others = couriers.filter((c: Courier) => c.status !== "pending");
  const card = (c: Courier) => {
    const mine = orders.filter((o: Order) => o.courier_id === c.id && o.status === "entregue");
    return (
      <div className="panel" key={c.id} style={c.status === "pending" ? { borderColor: "var(--amber)" } : {}}>
        <div className="row between"><b>{c.name}</b>
          <span className="pill">{c.status === "pending" ? "⏳ Aguardando aprovação" : c.status === "approved" ? "✅ Aprovado" : c.status === "rejected" ? "🚫 Recusado" : "⏸️ Desativado"}</span></div>
        <p className="muted small">{c.email} · {c.phone}{c.plate ? ` · Placa ${c.plate}` : ""}{c.neighborhood ? ` · ${c.neighborhood}` : ""} ·
          cadastro em {new Date(c.created_at).toLocaleDateString("pt-BR")}</p>
        <p className="small">{mine.length} entregas concluídas · {money(mine.reduce((a: number, o: Order) => a + o.courier_fee, 0))} em taxas</p>
        <div className="row mt" style={{ flexWrap: "wrap" }}>
          <a className="btn small ghost" target="_blank" rel="noreferrer"
            href={`https://wa.me/55${digits(c.phone)}`}>WhatsApp</a>
          <span className="small muted">R$/entrega:</span>
          <input style={{ width: 90 }} inputMode="decimal" defaultValue={c.pay_per_delivery}
            onChange={(e) => setPay({ ...pay, [c.id]: e.target.value })} />
          {c.status !== "approved" && <button className="btn small green" onClick={() => setCourier(c, "approved")}>Aprovar</button>}
          {c.status === "pending" && <button className="btn small red" onClick={() => setCourier(c, "rejected")}>Recusar</button>}
          {c.status === "approved" && <button className="btn small ghost" onClick={() => setCourier(c, "disabled")}>Desativar</button>}
          {c.status === "approved" && <button className="btn small" onClick={() => setCourier(c, "approved")}>Salvar valor</button>}
        </div>
      </div>
    );
  };
  return (
    <div>
      <h3>Aguardando aprovação ({pending.length})</h3>
      {pending.length === 0 && <p className="muted small mt">Nenhum motoboy aguardando. Eles se cadastram em "Área do motoboy" no site.</p>}
      <div className="mt">{pending.map(card)}</div>
      <h3 className="mt">Motoboys</h3>
      <div className="mt">{others.map(card)}</div>
      {others.length === 0 && <p className="muted small">Nenhum ainda.</p>}
    </div>
  );
}

function StoreTab({ store, reload, setNotice }: any) {
  const [f, setF] = useState<any>({ ...store });
  const st = openStatus({ ...store, ...f });
  async function save() {
    const payload = {
      name: f.name, address: f.address, whatsapp: digits(f.whatsapp), maps_url: f.maps_url,
      logo_url: f.logo_url, hero_image_url: f.hero_image_url,
      open_time: f.open_time, close_time: f.close_time, open_mode: f.open_mode,
      min_order: Number(String(f.min_order).replace(",", ".")),
      delivery_fee: Number(String(f.delivery_fee).replace(",", ".")),
      pix_key: f.pix_key, prep_minutes: Number(f.prep_minutes), delivery_minutes: Number(f.delivery_minutes),
      agent_enabled: Boolean(f.agent_enabled), agent_name: f.agent_name, agent_welcome: f.agent_welcome,
    };
    try { await patch("/api/admin/store", payload); setNotice("Configurações da loja salvas! ✅"); reload(); }
    catch (e: any) { alert(e.message); }
  }
  async function upload(file: File, field: string) {
    try { setF({ ...f, [field]: await compressPhoto(file) }); }
    catch (e: any) { alert(e.message); }
  }
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="panel" style={{ maxWidth: 720 }}>
      <span className={`status-pill ${st.isOpen ? "open" : "closed"}`}><span className="dot" />{st.label}</span>
      {Number(f.delivery_fee) === 0 && <div className="warn">⚠️ A taxa de entrega está R$ 0,00. Configure abaixo se a loja cobra entrega.</div>}
      <label>Nome da loja</label><input value={f.name} onChange={set("name")} />
      <label>Endereço</label><input value={f.address} onChange={set("address")} />
      <label>Link do Google Maps (Como chegar)</label><input value={f.maps_url} onChange={set("maps_url")} />
      <label>WhatsApp da loja (com DDD)</label><input value={f.whatsapp} onChange={set("whatsapp")} />
      <label>Logo (enviar arquivo)</label>
      <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], "logo_url")} />
      <label>Link da logo</label><input value={f.logo_url} onChange={set("logo_url")} />
      <label>Foto principal do topo (link)</label><input value={f.hero_image_url} onChange={set("hero_image_url")} />
      <div className="row">
        <div style={{ flex: 1 }}><label>Abre às</label><input type="time" value={String(f.open_time).slice(0, 5)} onChange={set("open_time")} /></div>
        <div style={{ flex: 1 }}><label>Fecha às</label><input type="time" value={String(f.close_time).slice(0, 5)} onChange={set("close_time")} /></div>
      </div>
      <label>Aberto/fechado</label>
      <select value={f.open_mode} onChange={set("open_mode")}>
        <option value="auto">Automático pelo horário</option>
        <option value="open">Forçar aberto</option>
        <option value="closed">Forçar fechado (feriado/imprevisto)</option>
      </select>
      <div className="row">
        <div style={{ flex: 1 }}><label>Pedido mínimo (R$)</label><input value={f.min_order} onChange={set("min_order")} inputMode="decimal" /></div>
        <div style={{ flex: 1 }}><label>Taxa de entrega (R$)</label><input value={f.delivery_fee} onChange={set("delivery_fee")} inputMode="decimal" /></div>
      </div>
      <label>Chave Pix (aparece no checkout)</label><input value={f.pix_key} onChange={set("pix_key")} />
      <div className="row">
        <div style={{ flex: 1 }}><label>Preparo padrão (min)</label><input value={f.prep_minutes} onChange={set("prep_minutes")} inputMode="numeric" /></div>
        <div style={{ flex: 1 }}><label>Entrega padrão (min)</label><input value={f.delivery_minutes} onChange={set("delivery_minutes")} inputMode="numeric" /></div>
      </div>
      <label>Agente simples do site</label>
      <select value={f.agent_enabled ? "sim" : "nao"} onChange={(e) => setF({ ...f, agent_enabled: e.target.value === "sim" })}>
        <option value="sim">Ligado</option><option value="nao">Desligado</option>
      </select>
      <label>Nome do agente</label><input value={f.agent_name} onChange={set("agent_name")} />
      <label>Mensagem de boas-vindas do agente</label>
      <textarea value={f.agent_welcome} onChange={set("agent_welcome")} rows={2} />
      <button className="btn mt" onClick={save}>Salvar configurações</button>
    </div>
  );
}

function AccessTab({ user, setNotice }: any) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  async function changeEmail() {
    setError("");
    try {
      await post("/api/auth/change-email", { currentPassword, newEmail });
      setNotice("E-mail trocado! ✅ No próximo login, entre com o novo e-mail. Outras sessões foram encerradas.");
      setNewEmail(""); setCurrentPassword("");
    } catch (e: any) { setError(e.message); }
  }
  async function changePassword() {
    setError("");
    if (newPassword.length < 8) { setError("A nova senha precisa de pelo menos 8 caracteres."); return; }
    try {
      await post("/api/auth/change-password", { currentPassword, newPassword });
      setNotice("Senha trocada! ✅ Outras sessões foram encerradas.");
      setNewPassword(""); setCurrentPassword("");
    } catch (e: any) { setError(e.message); }
  }
  return (
    <div className="panel" style={{ maxWidth: 560 }}>
      <p>E-mail atual do administrador: <b>{user?.email}</b></p>
      {error && <div className="error">{error}</div>}
      <label>Sua senha atual (para confirmar)</label>
      <input value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} type="password" />
      <label>Trocar para outro e-mail</label>
      <input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} type="email" placeholder="novo@email.com" />
      <button className="btn mt" onClick={changeEmail}>Trocar e-mail</button>
      <label>Nova senha</label>
      <input value={newPassword} onChange={(e) => setNewPassword(e.target.value)} type="password" />
      <button className="btn mt" onClick={changePassword}>Trocar senha</button>
      <p className="muted small mt">Trocando o e-mail aqui, o acesso de administrador continua o mesmo — só muda o e-mail de entrada.</p>
    </div>
  );
}
