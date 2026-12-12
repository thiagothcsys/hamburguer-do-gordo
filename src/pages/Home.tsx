import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api, post, money, digits, openStatus,
  STATUS_LABEL, PAYMENT_LABEL, type Store, type Category, type Product,
} from "../lib/api";
import { ConfigPending, Loading } from "../lib/ui";

type CartItem = { product: Product; qty: number; note: string };
type Track = any;
type ChatMsg = { from: "agent" | "me"; text: string };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export default function Home() {
  const [store, setStore] = useState<Store | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [filter, setFilter] = useState("todos");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [selected, setSelected] = useState<Product | null>(null);
  const [selQty, setSelQty] = useState(1);
  const [selNote, setSelNote] = useState("");
  const [checkout, setCheckout] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", fulfillment: "delivery", address: "", neighborhood: "", reference: "", payment: "pix", change: "", notes: "" });
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [trackCode, setTrackCode] = useState("");
  const [trackPhone, setTrackPhone] = useState("");
  const [track, setTrack] = useState<Track>(null);
  const [trackError, setTrackError] = useState("");
  const [now, setNow] = useState(new Date());
  const [chatOpen, setChatOpen] = useState(false);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [loadError, setLoadError] = useState("");
  const chatEnd = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const data = await api("/api/storefront");
      setStore(data.store); setCats(data.categories); setProducts(data.products);
    } catch (e: any) { setLoadError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [chat, chatOpen]);

  const status = store ? openStatus(store, now) : null;
  const visible = useMemo(
    () => products.filter((p) => filter === "todos" || p.category_id === filter),
    [products, filter]
  );
  // Cardápio agrupado por categoria: hambúrgueres primeiro, bebidas sempre por último.
  const isDrinkCat = (c: Category) =>
    c.id === "cat-bebidas" || /refrigerante|bebida/.test(norm(c.name));
  const orderedCats = useMemo(
    () => [...cats].sort((a, b) =>
      Number(isDrinkCat(a)) - Number(isDrinkCat(b)) || (a.sort ?? 0) - (b.sort ?? 0)),
    [cats]
  );
  const menuGroups = useMemo(() => {
    const groups = orderedCats
      .filter((c) => filter === "todos" || c.id === filter)
      .map((c) => ({ cat: c, items: products.filter((p) => p.category_id === c.id) }))
      .filter((g) => g.items.length > 0);
    if (filter === "todos") {
      const known = new Set(cats.map((c) => c.id));
      const orphans = products.filter((p) => !known.has(p.category_id));
      if (orphans.length) groups.push({ cat: { id: "outros", name: "Outros" } as Category, items: orphans });
    }
    return groups;
  }, [orderedCats, cats, products, filter]);
  const subtotal = cart.reduce((a, i) => a + i.product.price * i.qty, 0);
  const fee = store && form.fulfillment === "delivery" ? store.delivery_fee : 0;
  const cartCount = cart.reduce((a, i) => a + i.qty, 0);

  const fetchTrack = useCallback(async (code: string, phone: string) => {
    try {
      const data = await post("/api/track", { code, phone: digits(phone) });
      setTrackError(""); setTrack(data); return data;
    } catch {
      setTrackError("Pedido não encontrado. Confira o código e o WhatsApp usado no pedido."); return null;
    }
  }, []);

  // Acompanhamento ao vivo: atualiza sozinho a cada 10s.
  useEffect(() => {
    if (!track?.code) return;
    const t = setInterval(() => fetchTrack(track.code, trackPhone), 10000);
    return () => clearInterval(t);
  }, [track?.code, trackPhone, fetchTrack]);

  function addToCart() {
    if (!selected) return;
    setCart((prev) => {
      const i = prev.findIndex((x) => x.product.id === selected.id && x.note === selNote);
      if (i >= 0) { const c = [...prev]; c[i] = { ...c[i], qty: c[i].qty + selQty }; return c; }
      return [...prev, { product: selected, qty: selQty, note: selNote }];
    });
    setSelected(null); setCartOpen(true);
  }

  async function placeOrder() {
    if (!store || !status?.isOpen) return;
    setSending(true); setError("");
    let data: any;
    try {
      data = await post("/api/orders", {
        customer_name: form.name, phone: digits(form.phone), fulfillment: form.fulfillment,
        address: form.address, neighborhood: form.neighborhood, reference: form.reference,
        payment: form.payment, change_for: form.payment === "dinheiro" && form.change ? Number(form.change.replace(",", ".")) : null,
        notes: form.notes,
        items: cart.map((i) => ({ product_id: i.product.id, qty: i.qty, note: i.note })),
      });
    } catch (e: any) { setSending(false); setError(e.message); return; }
    setSending(false);
    const code = data.code;
    setCart([]); setCheckout(false); setCartOpen(false);
    setTrackCode(code); setTrackPhone(form.phone);
    const t = await fetchTrack(code, form.phone);
    document.getElementById("acompanhar")?.scrollIntoView({ behavior: "smooth" });
    if (store.agent_enabled) {
      setChatOpen(true);
      setChat((c) => [...c, { from: "agent", text: `Pedido ${code} recebido, ${form.name.split(" ")[0]}! 🍔 Total ${money(data.total)}. Preparo estimado: ${data.prep_minutes} min. Vou te avisando por aqui a cada etapa. Quer saber alguma coisa?` }]);
    }
    return t;
  }

  function whatsappSummary() {
    if (!store || !track) return "#";
    const lines = (track.items || []).map((i: any) => `• ${i.qty}x ${i.name} — ${money(i.price * i.qty)}${i.note ? ` (${i.note})` : ""}`).join("\n");
    const text = `Olá, Hambúrguer do Gordo! Fiz o pedido ${track.code} pelo site:\n${lines}\nTotal: ${money(track.total)} (${PAYMENT_LABEL[track.payment] || track.payment})`;
    return `https://wa.me/${store.whatsapp}?text=${encodeURIComponent(text)}`;
  }

  // ---------- agente simples ----------
  function agentReply(raw: string): string {
    if (!store || !status) return "Um instante…";
    const q = norm(raw);
    const has = (...ws: string[]) => ws.some((w) => q.includes(w));
    const parts: string[] = [];
    // preço de item pelo nome
    const found = products
      .filter((p) => norm(p.name).split(" ").filter((w) => w.length > 3).some((w) => q.includes(w)) && (has("custa", "preco", "valor", "quanto") || q.includes(norm(p.name))))
      .slice(0, 3);
    if (found.length && has("custa", "preco", "valor", "quanto", "cardapio", "tem")) {
      parts.push(found.map((p) => `${p.name}: ${money(p.price)}${p.description ? ` — ${p.description}` : ""}${p.available ? "" : " (esgotado no momento)"}`).join("\n"));
    }
    if (has("status", "cade", "meu pedido", "andamento", "chegou", "saiu")) {
      if (track) parts.push(`Seu pedido ${track.code} está: ${STATUS_LABEL[track.status]}.${track.eta_at && track.status !== "entregue" ? ` Previsão: ${new Date(track.eta_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.` : ""}`);
      else parts.push("Me passa o código do pedido e o WhatsApp usado na compra aqui na seção Acompanhar pedido, que eu te mostro o status na hora. 🔎");
    }
    if (has("quanto tempo", "demora", "tempo de preparo", "preparo")) {
      parts.push(track && track.status !== "entregue"
        ? `O preparo estimado do seu pedido é de ${track.prep_minutes} min${track.eta_at ? `, previsão de chegada até ${new Date(track.eta_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}.`
        : `Nosso tempo médio é ${store.prep_minutes} min de preparo + ${store.delivery_minutes} min de entrega. ⏱️`);
    }
    if (has("horario", "abre", "fecha", "aberto", "fechado", "funciona")) {
      parts.push(`Funcionamos todos os dias das ${store.open_time.slice(0, 5)} às ${store.close_time.slice(0, 5)}. Agora estamos ${status.isOpen ? "abertos! 🟢" : `fechados — ${status.nextOpen}. 🔴`}`);
    }
    if (has("endereco", "onde", "localizacao", "fica", "chegar")) {
      parts.push(`Estamos na ${store.address}. Na seção "Onde estamos" tem o mapa e o botão Como chegar. 📍`);
    }
    if (has("pagamento", "pix", "cartao", "dinheiro", "troco", "pagar")) {
      parts.push(`Aceitamos Pix${store.pix_key ? ` (chave: ${store.pix_key})` : " (chave enviada após o pedido)"}, dinheiro, débito e crédito na maquininha. 💳`);
    }
    if (has("taxa", "entrega", "frete", "minimo")) {
      parts.push(`Pedido mínimo: ${money(store.min_order)}. Taxa de entrega: ${store.delivery_fee > 0 ? money(store.delivery_fee) : "grátis no momento"}. 🛵`);
    }
    if (has("cancelar", "trocar endereco", "mudar", "errado", "reclam", "problema")) {
      parts.push(`Isso eu passo direto pra loja resolver rapidinho pelo WhatsApp${track ? ` (já vai com o número do seu pedido ${track.code})` : ""}. Toca em "Falar com a loja" aqui embaixo. 🙏`);
    }
    if (has("oi", "ola", "bom dia", "boa noite", "boa tarde") && !parts.length) {
      parts.push(store.agent_welcome);
    }
    if (!parts.length) {
      parts.push("Posso ajudar com cardápio e preços, horário, endereço, pagamento, taxa de entrega e status do seu pedido. Se preferir falar com a loja, toca em \"Falar com a loja\" aqui embaixo. 🍔");
    }
    return parts.join("\n\n");
  }
  function sendChat(text?: string) {
    const value = (text ?? chatInput).trim();
    if (!value) return;
    setChat((c) => [...c, { from: "me", text: value }, { from: "agent", text: agentReply(value) }]);
    setChatInput("");
  }
  function openChat() {
    setChatOpen(true);
    if (chat.length === 0 && store) setChat([{ from: "agent", text: store.agent_welcome }]);
  }

  if (loadError) return <ConfigPending message={loadError} />;
  if (!store || !status) return <Loading />;

  const eta = track?.eta_at ? new Date(track.eta_at) : null;
  const minsLeft = eta ? Math.max(0, Math.round((eta.getTime() - now.getTime()) / 60000)) : null;
  const steps = track?.fulfillment === "pickup"
    ? ["recebido", "preparando", "pronto", "entregue"]
    : ["recebido", "preparando", "saiu", "entregue"];
  const stepTime = (s: string) =>
    s === "recebido" ? track?.created_at : s === "preparando" ? track?.confirmed_at
    : s === "saiu" ? track?.out_at : s === "entregue" ? track?.delivered_at : null;
  const featured = (() => {
    // Destaques são de hambúrguer: bebida só entra se faltar item.
    const drinkIds = new Set(cats.filter(isDrinkCat).map((c) => c.id));
    const food = products.filter((p) => p.available && !drinkIds.has(p.category_id));
    const withBadge = food.filter((p) => p.badge);
    const picks = withBadge.length >= 4 ? withBadge : food;
    return [...picks, ...products.filter((p) => p.available && drinkIds.has(p.category_id))].slice(0, 4);
  })();
  const openProduct = (p: Product) => { setSelected(p); setSelQty(1); setSelNote(""); };
  const goCategory = (id: string) => {
    setFilter(id);
    document.getElementById("cardapio")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <>
      <div className="topbar">Feito em Arcoverde, PE ✦ O sabor que reúne a galera</div>
      {!status.isOpen && <div className="closedbar">🔴 {status.label} — você pode ver o cardápio e montar a sacola.</div>}
      <div className="wrap">
        <header className="main">
          <a href="#inicio" className="row">
            <img className="logo-img" src={store.logo_url || "/logo.jpg"} alt="Hambúrguer do Gordo" />
            <span className="brand-text">Hambúrguer<br /><span>do Gordo</span></span>
          </a>
          <nav className="main">
            <a href="#inicio">Início</a><a href="#cardapio">Cardápio</a>
            <a href="#acompanhar">Acompanhar pedido</a><a href="#sobre">Sobre nós</a>
          </nav>
          <button className="icon-btn" aria-label="Sacola" onClick={() => setCartOpen(true)}>
            🛍️{cartCount > 0 && <span className="badge-count">{cartCount}</span>}
          </button>
          <a className="btn" href="#cardapio">Fazer pedido</a>
        </header>

      </div>

      <section className="hero" id="inicio"
        style={{ backgroundImage: `linear-gradient(90deg, rgba(10,10,10,.94) 0%, rgba(10,10,10,.82) 42%, rgba(10,10,10,.35) 72%, rgba(10,10,10,.55) 100%), url(${store.hero_image_url || "/hero-burger.jpg"})` }}>
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <div className="eyebrow">O sabor mora aqui</div>
            <h1><span className="h1-line">Seu próximo</span><span className="h1-line amber">hambúrguer</span><span className="h1-line">favorito está <span className="amber">aqui!</span></span></h1>
            <p className="lead">Preparado com qualidade, sabor e aquele capricho que você merece.</p>
            <div className={`status-pill ${status.isOpen ? "open" : "closed"}`}>
              <span className="dot" /> {status.label}
            </div>
            <div className="hero-ctas">
              <a className="btn" href="#cardapio">Ver cardápio</a>
              <a className="btn ghost" href="#acompanhar">Acompanhar pedido</a>
            </div>
            <div className="seals">
              <span className="seal">Feito com muito sabor</span>
              <span className="seal">Arcoverde — PE</span>
            </div>
          </div>
          <aside className="hero-card">
            <div className="hero-card-title">Hoje no Gordo</div>
            <div className="hero-fact"><span>🕕 Horário</span><b>{store.open_time.slice(0, 5)} às {store.close_time.slice(0, 5)}</b></div>
            <div className="hero-fact"><span>🧾 Pedido mínimo</span><b>{money(store.min_order)}</b></div>
            <div className="hero-fact"><span>🛵 Entrega</span><b>{store.delivery_fee > 0 ? money(store.delivery_fee) : "Grátis"}</b></div>
            <div className="hero-fact"><span>⏱️ Preparo + entrega</span><b>~{store.prep_minutes + store.delivery_minutes} min</b></div>
            <a className="btn hero-card-btn" href="#cardapio">Fazer meu pedido</a>
          </aside>
        </div>
      </section>

      <div className="wrap">
        <section className="tight">
          <div className="section-head">
            <div>
              <div className="eyebrow">✦ Feito pra você</div>
              <h2>Matou a fome? <span className="amber">Ainda não.</span></h2>
            </div>
            <p className="lead">Os queridinhos da casa, direto do cardápio. Toca num deles para montar seu pedido.</p>
          </div>
          <div className="featured-grid">
            {featured.map((p) => (
              <button key={p.id} className="featured-card" onClick={() => openProduct(p)}>
                <img src={p.image_url || "/logo.jpg"} alt={p.name} loading="lazy" />
                <span className="featured-shade" />
                {p.badge && <span className="prod-badge">{p.badge}</span>}
                <span className="featured-info">
                  <b>{p.name}</b>
                  <span className="featured-price">{money(p.price)} <i>+ adicionar</i></span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="tight">
          <div className="section-head">
            <div>
              <div className="eyebrow">✦ Por onde começar</div>
              <h2>Escolha sua <span className="amber">categoria.</span></h2>
            </div>
          </div>
          <div className="cat-grid">
            {orderedCats.map((c) => (
              <button key={c.id} className="cat-card" onClick={() => goCategory(c.id)}>
                <img src={c.image_url || "/logo.jpg"} alt={c.name} loading="lazy" />
                <span className="featured-shade" />
                <span className="cat-info">
                  <b>{c.name}</b>
                  <small>{products.filter((p) => p.category_id === c.id).length} itens →</small>
                </span>
              </button>
            ))}
          </div>
          <div className="how-grid">
            <div className="how-card"><span className="how-num">1</span><div><b>Escolha no cardápio</b><p>Monte sua sacola com seus favoritos.</p></div></div>
            <div className="how-card"><span className="how-num">2</span><div><b>Finalize pelo site</b><p>Entrega ou retirada, Pix, dinheiro ou cartão.</p></div></div>
            <div className="how-card"><span className="how-num">3</span><div><b>Acompanhe ao vivo</b><p>Receba o código e siga cada etapa do pedido.</p></div></div>
          </div>
        </section>

        <section id="cardapio">
          <div className="eyebrow">✦ Escolha seu favorito</div>
          <h2>O melhor do <span className="amber">cardápio.</span></h2>
          <p className="muted">Pedido mínimo {money(store.min_order)} · {store.delivery_fee > 0 ? `Entrega ${money(store.delivery_fee)}` : "Entrega grátis"}</p>
          <div className="filters">
            <button className={`pill ${filter === "todos" ? "active" : ""}`} onClick={() => setFilter("todos")}>Todos</button>
            {orderedCats.map((c) => (
              <button key={c.id} className={`pill ${filter === c.id ? "active" : ""}`} onClick={() => setFilter(c.id)}>{c.name}</button>
            ))}
          </div>
          {menuGroups.map(({ cat, items }) => (
            <div className="menu-group" key={cat.id}>
              <div className="menu-group-head">
                <h3>{cat.name}</h3>
                <span>{items.length} {items.length === 1 ? "item" : "itens"}</span>
              </div>
              <div className="grid">
                {items.map((p) => (
                  <article className="card" key={p.id}>
                    <div className="img-wrap">
                      <img className="ph" src={p.image_url || "/logo.jpg"} alt={p.name} loading="lazy" />
                      {p.badge && <span className="prod-badge">{p.badge}</span>}
                      {!p.available && <div className="soldout">Esgotado</div>}
                    </div>
                    <div className="body">
                      <div className="cat"><span>{cat.name}</span><b>★</b></div>
                      <h3>{p.name}</h3>
                      <p>{p.description}</p>
                      <div className="price-row">
                        <span className="price"><small>A partir de</small>{money(p.price)}</span>
                        <button className="plus" disabled={!p.available} aria-label={`Adicionar ${p.name}`}
                          onClick={() => openProduct(p)}>+</button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ))}
          {visible.length === 0 && <p className="muted center mt">Em breve por aqui. Esta categoria ainda não tem produtos.</p>}
        </section>

        <section id="sobre">
          <div className="banner">
            <div className="eyebrow">✦ Hambúrguer do Gordo</div>
            <h2>O sabor é grande. <span className="amber">A vontade também.</span></h2>
            <p className="lead">Seu próximo momento favorito começa com uma boa mordida.</p>
            <p className="mt"><a className="btn" href="#cardapio">Explorar cardápio</a></p>
          </div>
        </section>

        <div className="duo">
        <section id="acompanhar" className="duo-col">
          <div className="eyebrow">✦ Seu pedido</div>
          <h2>Acompanhe <span className="amber">cada etapa.</span></h2>
          <div className="panel" style={{ maxWidth: 640 }}>
            <label>Código do pedido</label>
            <input value={trackCode} onChange={(e) => setTrackCode(e.target.value)} placeholder="Ex.: HG-ABC123" />
            <label>WhatsApp usado no pedido</label>
            <input value={trackPhone} onChange={(e) => setTrackPhone(e.target.value)} placeholder="(87) 99999-9999" inputMode="tel" />
            {trackError && <div className="error">{trackError}</div>}
            <button className="btn mt" onClick={() => fetchTrack(trackCode, trackPhone)}>Acompanhar pedido</button>
            {track && (
              <div className="mt">
                <div className="row between">
                  <b style={{ fontSize: 20 }}>Pedido {track.code}</b>
                  <span className={`status-pill ${track.status === "cancelado" ? "closed" : "open"}`} style={{ margin: 0 }}>{STATUS_LABEL[track.status]}</span>
                </div>
                {track.status !== "entregue" && track.status !== "cancelado" && eta && (
                  <p className="mt">⏱️ Preparo estimado: <b>{track.prep_minutes} min</b> · {track.fulfillment === "pickup" ? "pronto" : "chega"} até aprox. <b>{eta.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</b>
                    {minsLeft !== null && minsLeft > 0 ? ` (faltam ~${minsLeft} min)` : " — está demorando um pouquinho mais, já estamos finalizando!"}</p>
                )}
                <div className="timeline">
                  {steps.map((s) => {
                    const idx = steps.indexOf(track.status === "pronto" && track.fulfillment !== "pickup" ? "preparando" : track.status);
                    const my = steps.indexOf(s);
                    const t = stepTime(s);
                    return (
                      <div key={s} className={`step ${my < idx || track.status === "entregue" ? "done" : my === idx ? "now" : ""}`}>
                        <span className="ball">{my < idx || track.status === "entregue" ? "✓" : my + 1}</span>
                        <div><b>{s === "entregue" && track.fulfillment === "pickup" ? "Retirado" : STATUS_LABEL[s]}</b>
                          {t && <div className="muted small">{new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</div>}</div>
                      </div>
                    );
                  })}
                </div>
                {(track.items || []).map((i: any, k: number) => (
                  <div key={k} className="row between small"><span>{i.qty}x {i.name}{i.note ? ` (${i.note})` : ""}</span><span>{money(i.price * i.qty)}</span></div>
                ))}
                <div className="row between mt"><b>Total</b><b className="price">{money(track.total)}</b></div>
                <p className="muted small">Pagamento: {PAYMENT_LABEL[track.payment] || track.payment} · Atualiza sozinho a cada 10 segundos.</p>
                {(track.messages || []).length > 0 && (
                  <div className="mt">
                    <b>💬 {store.agent_name} te avisando:</b>
                    {track.messages.map((m: any, k: number) => <div key={k} className="msg agent" style={{ marginTop: 8 }}>{m.body}</div>)}
                  </div>
                )}
                <p className="mt"><a className="btn ghost" href={whatsappSummary()} target="_blank" rel="noreferrer">Enviar resumo no WhatsApp da loja</a></p>
              </div>
            )}
          </div>
        </section>

        <section id="onde-estamos" className="duo-col">
          <div className="eyebrow">✦ Onde estamos</div>
          <h2>Vem <span className="amber">buscar o seu.</span></h2>
          <p className="lead">{store.address}</p>
          <p className="muted">Todos os dias das {store.open_time.slice(0, 5)} às {store.close_time.slice(0, 5)} · {status.label}</p>
          <div className="mt">
            <iframe className="map-frame" loading="lazy" title="Mapa — Hambúrguer do Gordo"
              src={`https://www.google.com/maps?q=${encodeURIComponent(store.address)}&output=embed`} />
          </div>
          <p className="mt"><a className="btn" href={store.maps_url} target="_blank" rel="noreferrer">📍 Como chegar no Google Maps</a></p>
        </section>
        </div>
      </div>

      <footer>
        <div className="wrap cols">
          <div>
            <img src={store.logo_url || "/logo.jpg"} alt="Hambúrguer do Gordo" />
            <p>Mais sabor para os seus melhores momentos.</p>
            <p>Arcoverde, Pernambuco. · {status.label}</p>
          </div>
          <div>
            <p><a href="#cardapio">Cardápio</a> · <a href="#acompanhar">Acompanhar pedido</a> · <a href="#onde-estamos">Onde estamos</a></p>
            <p className="mt"><a href={`https://wa.me/${store.whatsapp}`} target="_blank" rel="noreferrer">WhatsApp da loja</a></p>
            <p className="mt"><a href="/admin">Área do lojista</a> · <a href="/motoboy">Área do motoboy</a></p>
          </div>
          <div>
            <p><b>FEITO PRA QUEM AMA BURGER.</b></p>
            <p>© Hambúrguer do Gordo</p>
          </div>
        </div>
      </footer>

      {selected && (
        <div className="modal" onClick={() => setSelected(null)}>
          <div className="box" onClick={(e) => e.stopPropagation()}>
            <img src={selected.image_url || "/logo.jpg"} alt={selected.name} style={{ width: "100%", height: 220, objectFit: "cover", borderRadius: 14 }} />
            <h3 style={{ fontSize: 24, marginTop: 14 }}>{selected.name}</h3>
            <p className="muted">{selected.description}</p>
            <p className="price mt">{money(selected.price)}</p>
            <label>Alguma observação?</label>
            <input value={selNote} onChange={(e) => setSelNote(e.target.value)} placeholder="Ex.: sem cebola, maionese à parte" />
            <div className="row between mt">
              <span className="qty">
                <button onClick={() => setSelQty(Math.max(1, selQty - 1))}>−</button>{selQty}
                <button onClick={() => setSelQty(selQty + 1)}>+</button>
              </span>
              <button className="btn" onClick={addToCart}>Adicionar {money(selected.price * selQty)}</button>
            </div>
            <button className="btn ghost mt" style={{ width: "100%" }} onClick={() => setSelected(null)}>Voltar</button>
          </div>
        </div>
      )}

      {cartOpen && (
        <>
          <div className="drawer-bg" onClick={() => setCartOpen(false)} />
          <aside className="drawer">
            <div className="row between"><h3 style={{ fontSize: 24 }}>Sua sacola</h3>
              <button className="icon-btn" onClick={() => setCartOpen(false)}>✕</button></div>
            <p className="muted small">Confira seus itens antes de finalizar.</p>
            {cart.length === 0 && <div className="center mt"><p style={{ fontSize: 40 }}>🛍️</p><p>Sua sacola está vazia.</p>
              <button className="btn mt" onClick={() => setCartOpen(false)}>Ver cardápio</button></div>}
            {cart.map((i, k) => (
              <div className="cart-item" key={k}>
                <img src={i.product.image_url || "/logo.jpg"} alt="" />
                <div style={{ flex: 1 }}>
                  <b>{i.product.name}</b>
                  {i.note && <div className="muted small">{i.note}</div>}
                  <div className="price" style={{ fontSize: 16 }}>{money(i.product.price * i.qty)}</div>
                </div>
                <span className="qty">
                  <button onClick={() => setCart(cart.map((x, j) => j === k ? { ...x, qty: x.qty - 1 } : x).filter((x) => x.qty > 0))}>−</button>
                  {i.qty}
                  <button onClick={() => setCart(cart.map((x, j) => j === k ? { ...x, qty: x.qty + 1 } : x))}>+</button>
                </span>
              </div>
            ))}
            {cart.length > 0 && !checkout && (
              <>
                <div className="row between mt"><span>Subtotal</span><b>{money(subtotal)}</b></div>
                {subtotal < store.min_order && <div className="warn">Pedido mínimo de {money(store.min_order)} — faltam {money(store.min_order - subtotal)}.</div>}
                <button className="btn mt" style={{ width: "100%" }} disabled={subtotal < store.min_order}
                  onClick={() => setCheckout(true)}>Continuar para finalizar</button>
                <button className="btn ghost mt" style={{ width: "100%" }} onClick={() => setCartOpen(false)}>Continuar escolhendo</button>
              </>
            )}
            {checkout && cart.length > 0 && (
              <div>
                <label>Seu nome</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <label>Seu WhatsApp</label>
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="(87) 99999-9999" inputMode="tel" />
                <label>Entrega ou retirada?</label>
                <select value={form.fulfillment} onChange={(e) => setForm({ ...form, fulfillment: e.target.value })}>
                  <option value="delivery">Entrega</option><option value="pickup">Retirada no local</option>
                </select>
                {form.fulfillment === "delivery" && <>
                  <label>Endereço (rua e número)</label>
                  <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                  <label>Bairro</label>
                  <input value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} />
                  <label>Ponto de referência</label>
                  <input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
                </>}
                <label>Forma de pagamento</label>
                <select value={form.payment} onChange={(e) => setForm({ ...form, payment: e.target.value })}>
                  <option value="pix">Pix</option><option value="dinheiro">Dinheiro</option>
                  <option value="debito">Débito (maquininha)</option><option value="credito">Crédito (maquininha)</option>
                </select>
                {form.payment === "pix" && store.pix_key && <div className="ok">Chave Pix: <b>{store.pix_key}</b></div>}
                {form.payment === "dinheiro" && <>
                  <label>Troco para quanto?</label>
                  <input value={form.change} onChange={(e) => setForm({ ...form, change: e.target.value })} placeholder="Ex.: 50" inputMode="decimal" />
                </>}
                <label>Observação do pedido</label>
                <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                <div className="row between mt"><span>Subtotal</span><span>{money(subtotal)}</span></div>
                <div className="row between"><span>Entrega</span><span>{fee > 0 ? money(fee) : "Grátis"}</span></div>
                <div className="row between"><b>Total</b><b className="price">{money(subtotal + fee)}</b></div>
                {error && <div className="error">{error}</div>}
                <button className="btn mt" style={{ width: "100%" }} disabled={!status.isOpen || sending} onClick={placeOrder}>
                  {status.isOpen ? (sending ? "Enviando…" : "Fazer pedido") : `Loja fechada — ${status.nextOpen}`}
                </button>
              </div>
            )}
          </aside>
        </>
      )}

      {store.agent_enabled && !chatOpen && (
        <button className="chat-fab" onClick={openChat}>💬 Falar com o {store.agent_name}</button>
      )}
      {store.agent_enabled && chatOpen && (
        <div className="chat-box">
          <div className="chat-head">
            <img src={store.logo_url || "/logo.jpg"} alt="" />
            <div style={{ flex: 1 }}><b>{store.agent_name}</b><div className="muted small">Assistente automático da loja</div></div>
            <button className="icon-btn" onClick={() => setChatOpen(false)}>✕</button>
          </div>
          <div className="chat-msgs">
            {chat.map((m, k) => <div key={k} className={`msg ${m.from}`}>{m.text}</div>)}
            <div ref={chatEnd} />
          </div>
          <div className="quick">
            {["Status do meu pedido", "Quanto tempo falta?", "Horário", "Endereço", "Formas de pagamento"].map((q) => (
              <button key={q} onClick={() => sendChat(q)}>{q}</button>
            ))}
            <a href={`https://wa.me/${store.whatsapp}?text=${encodeURIComponent(track ? `Olá! Preciso de ajuda com o pedido ${track.code}.` : "Olá, Hambúrguer do Gordo!")}`}
              target="_blank" rel="noreferrer"><button>Falar com a loja</button></a>
          </div>
          <div className="chat-input">
            <input value={chatInput} onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && sendChat()} placeholder="Pergunta aí…" />
            <button className="btn small" onClick={() => sendChat()}>Enviar</button>
          </div>
        </div>
      )}
    </>
  );
}
