import { useCallback, useEffect, useState } from "react";
import {
  api, post, patch, money, digits, STATUS_LABEL, PAYMENT_LABEL,
  type Order, type Courier,
} from "../lib/api";
import { Loading } from "../lib/ui";

export default function Motoboy() {
  const [user, setUser] = useState<any>(null);
  const [courier, setCourier] = useState<Courier | null>(null);
  const [checked, setChecked] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ name: "", phone: "", email: "", password: "", confirm: "", plate: "", neighborhood: "" });
  const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [storeAddress, setStoreAddress] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");

  const loadCourier = useCallback(async () => {
    const data = await api("/api/courier/me");
    setCourier(data.courier); setOrders(data.orders); setStoreAddress(data.storeAddress);
    return data.courier;
  }, []);
  const loadOrders = useCallback(async () => { await loadCourier().catch(() => {}); }, [loadCourier]);

  useEffect(() => {
    api("/api/auth/me").then(async (data) => {
      setUser(data.user);
      if (data.user?.role === "courier") await loadCourier().catch(() => {});
      setChecked(true);
    }).catch(() => setChecked(true));
  }, [loadCourier]);
  useEffect(() => {
    if (courier?.status !== "approved") return;
    loadOrders();
    const t = setInterval(loadOrders, 15000);
    return () => clearInterval(t);
  }, [courier?.status, loadOrders]);

  async function register() {
    setError("");
    if (form.password.length < 8) { setError("A senha precisa de pelo menos 8 caracteres."); return; }
    if (form.password !== form.confirm) { setError("As senhas não conferem."); return; }
    if (!form.name.trim() || digits(form.phone).length < 10) { setError("Informe nome completo e WhatsApp válido."); return; }
    try {
      const data = await post("/api/auth/register-courier", {
        name: form.name.trim(), phone: digits(form.phone), email: form.email,
        password: form.password, plate: form.plate, neighborhood: form.neighborhood,
      });
      setUser(data.user); setCourier(data.user);
    } catch (e: any) { setError(e.message); }
  }

  async function login() {
    setError("");
    try {
      const data = await post("/api/auth/login", { email: form.email, password: form.password });
      if (data.user.role !== "courier") {
        await post("/api/auth/logout", {});
        setError("Este e-mail é do administrador. Use a Área do lojista."); return;
      }
      setUser(data.user); await loadCourier();
    } catch (e: any) { setError(e.message); }
  }
  async function logout() { await post("/api/auth/logout", {}).catch(() => {}); location.href = "/"; }
  async function setStatus(o: Order, status: string) {
    try { await patch(`/api/courier/orders/${o.id}`, { status }); loadOrders(); }
    catch (e: any) { alert(e.message); }
  }

  if (!checked) return <Loading />;

  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  if (!user) return (
    <main className="wrap" style={{ maxWidth: 460, padding: "44px 18px" }}>
      <div className="center"><img src="/logo.jpg" alt="" style={{ height: 140 }} />
        <h2>Área do <span className="amber">motoboy</span></h2></div>
      {notice && <div className="ok">{notice}</div>}
      {error && <div className="error">{error}</div>}
      {mode === "login" ? <>
        <label>E-mail</label><input value={form.email} onChange={set("email")} type="email" />
        <label>Senha</label><input value={form.password} onChange={set("password")} type="password"
          onKeyDown={(e) => e.key === "Enter" && login()} />
        <button className="btn mt" style={{ width: "100%" }} onClick={login}>Entrar</button>
        <button className="btn ghost mt" style={{ width: "100%" }} onClick={() => setMode("register")}>
          Quero ser motoboy — criar conta</button>
      </> : <>
        <label>Nome completo</label><input value={form.name} onChange={set("name")} />
        <label>WhatsApp</label><input value={form.phone} onChange={set("phone")} placeholder="(87) 99999-9999" inputMode="tel" />
        <label>E-mail</label><input value={form.email} onChange={set("email")} type="email" />
        <label>Senha</label><input value={form.password} onChange={set("password")} type="password" />
        <label>Confirmar senha</label><input value={form.confirm} onChange={set("confirm")} type="password" />
        <label>Placa da moto (opcional)</label><input value={form.plate} onChange={set("plate")} />
        <label>Bairro onde mora (opcional)</label><input value={form.neighborhood} onChange={set("neighborhood")} />
        <div className="warn">Seu cadastro passa pela aprovação da loja. Só depois de aprovado você começa a fazer entregas. 🛵</div>
        <button className="btn mt" style={{ width: "100%" }} onClick={register}>Criar conta</button>
        <button className="btn ghost mt" style={{ width: "100%" }} onClick={() => setMode("login")}>Já tenho conta</button>
      </>}
      <p className="center mt"><a href="/">← Voltar ao site</a></p>
    </main>
  );

  if (!courier) return (
    <main className="wrap center" style={{ maxWidth: 460, padding: "44px 18px" }}>
      <img src="/logo.jpg" alt="" style={{ height: 120 }} />
      <h2>Área do <span className="amber">motoboy</span></h2>
      <p className="lead" style={{ margin: "0 auto" }}>Você entrou com uma conta que não é de motoboy.</p>
      <button className="btn ghost mt" onClick={logout}>Sair</button>
    </main>
  );

  if (courier.status !== "approved") return (
    <main className="wrap center" style={{ maxWidth: 520, padding: "60px 18px" }}>
      <img src="/logo.jpg" alt="" style={{ height: 150 }} />
      {courier.status === "pending" ? <>
        <h2>Cadastro <span className="amber">em análise</span></h2>
        <p className="lead" style={{ margin: "0 auto" }}>
          Oi, {courier.name.split(" ")[0]}! A loja precisa aprovar seu cadastro para você começar a fazer entregas.
          Assim que aprovar, esta tela libera sozinha. 🛵</p>
      </> : <>
        <h2>Cadastro <span className="amber">não aprovado</span></h2>
        <p className="lead" style={{ margin: "0 auto" }}>Fale com a loja pelo WhatsApp para entender o motivo.</p>
      </>}
      <div className="panel mt" style={{ textAlign: "left" }}>
        <p><b>{courier.name}</b></p>
        <p className="muted small">{courier.email} · {courier.phone}{courier.plate ? ` · Placa ${courier.plate}` : ""}</p>
      </div>
      <button className="btn mt" onClick={() => loadCourier()}>Atualizar</button>{" "}
      <button className="btn ghost mt" onClick={logout}>Sair</button>
    </main>
  );

  const active = orders.filter((o) => !["entregue", "cancelado"].includes(o.status));
  const done = orders.filter((o) => o.status === "entregue");
  const today = done.filter((o) => new Date(o.delivered_at || o.created_at).toDateString() === new Date().toDateString());
  const totalEarn = done.reduce((a, o) => a + o.courier_fee, 0);

  return (
    <main className="wrap" style={{ paddingBottom: 60 }}>
      <header className="main">
        <img className="logo-img" src="/logo.jpg" alt="" />
        <div><div className="brand-text">Minhas <span>entregas</span></div>
          <p className="muted small">{courier.name} · {money(courier.pay_per_delivery)} por entrega</p></div>
        <button className="btn ghost small" style={{ marginLeft: "auto" }} onClick={logout}>Sair</button>
      </header>
      <div className="kpis">
        <div className="kpi"><span className="muted small">Entregas hoje</span><b>{today.length}</b></div>
        <div className="kpi"><span className="muted small">A receber hoje</span><b>{money(today.reduce((a, o) => a + o.courier_fee, 0))}</b></div>
        <div className="kpi"><span className="muted small">Entregas no total</span><b>{done.length}</b></div>
        <div className="kpi"><span className="muted small">Total acumulado</span><b>{money(totalEarn)}</b></div>
      </div>

      <h3>Entregas para fazer ({active.length})</h3>
      {active.length === 0 && <p className="muted mt">Nenhuma entrega no momento. Quando a loja atribuir um pedido a você, aparece aqui. 🛵</p>}
      {active.map((o) => (
        <div className="panel mt" key={o.id}>
          <div className="row between"><b style={{ fontSize: 18 }}>{o.code} · {o.customer_name}</b>
            <span className="pill active">{STATUS_LABEL[o.status]}</span></div>
          <p className="small">📍 {o.address}{o.neighborhood ? ` — ${o.neighborhood}` : ""}{o.reference ? ` (${o.reference})` : ""}</p>
          {(o.order_items || []).map((i, k) => (
            <div key={k} className="small">{i.qty}x {i.name}{i.note ? ` (${i.note})` : ""}</div>
          ))}
          <p className="small mt">💳 {PAYMENT_LABEL[o.payment] || o.payment} · Total do pedido: <b>{money(o.total)}</b>
            {o.payment === "dinheiro" && o.change_for ? ` · Troco para ${money(o.change_for)}` : ""}</p>
          <div className="row mt" style={{ flexWrap: "wrap" }}>
            <a className="btn small" target="_blank" rel="noreferrer"
              href={`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(storeAddress)}&destination=${encodeURIComponent(`${o.address}, ${o.neighborhood}, Arcoverde - PE`)}`}>
              🗺️ Abrir rota</a>
            <a className="btn small ghost" target="_blank" rel="noreferrer" href={`https://wa.me/55${digits(o.phone)}`}>WhatsApp do cliente</a>
            {o.status !== "saiu" && <button className="btn small" onClick={() => setStatus(o, "saiu")}>Saí para entrega</button>}
            {o.status === "saiu" && <button className="btn small green" onClick={() => setStatus(o, "entregue")}>Entregue ✅</button>}
          </div>
        </div>
      ))}

      <h3 className="mt">Histórico</h3>
      {done.slice(0, 20).map((o) => (
        <div className="row between panel" key={o.id} style={{ padding: 12 }}>
          <span>{o.code} · {o.customer_name}</span>
          <span className="muted small">{o.delivered_at ? new Date(o.delivered_at).toLocaleString("pt-BR") : ""} · {money(o.courier_fee)}</span>
        </div>
      ))}
      {done.length === 0 && <p className="muted small">Nenhuma entrega concluída ainda.</p>}

      <div className="panel mt" style={{ maxWidth: 460 }}>
        <h3>Trocar minha senha</h3>
        {notice && <div className="ok">{notice}</div>}
        {error && <div className="error">{error}</div>}
        <label>Senha atual</label>
        <input value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} type="password" />
        <label>Nova senha</label>
        <input value={newPassword} onChange={(e) => setNewPassword(e.target.value)} type="password" />
        <button className="btn small mt" onClick={async () => {
          if (newPassword.length < 8) { setError("A senha precisa de pelo menos 8 caracteres."); return; }
          try {
            await post("/api/auth/change-password", { currentPassword, newPassword });
            setNotice("Senha trocada! ✅"); setNewPassword(""); setCurrentPassword("");
          } catch (e: any) { setError(e.message); }
        }}>Trocar senha</button>
      </div>
    </main>
  );
}
