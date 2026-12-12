export function Loading() {
  return (
    <main className="wrap center" style={{ padding: "80px 18px" }}>
      <img src="/logo.jpg" alt="Hambúrguer do Gordo" style={{ height: 160 }} />
      <p className="lead" style={{ margin: "12px auto" }}>Carregando… 🍔</p>
    </main>
  );
}

export function ConfigPending({ message }: { message?: string }) {
  return (
    <main className="wrap center" style={{ maxWidth: 560, padding: "70px 18px" }}>
      <img src="/logo.jpg" alt="Hambúrguer do Gordo" style={{ height: 170 }} />
      <h2>Quase <span className="amber">lá!</span></h2>
      <p className="lead" style={{ margin: "0 auto" }}>
        O site foi publicado, mas o banco de dados ainda não respondeu.
      </p>
      {message && <div className="warn">{message}</div>}
      <div className="panel mt" style={{ textAlign: "left" }}>
        <p><b>Confira no painel da Cloudflare:</b></p>
        <p className="small mt">1. O banco D1 <b>hamburguer-do-gordo</b> existe e o SQL foi executado no Console dele.</p>
        <p className="small">2. Em Pages → Settings → Functions → D1 database bindings, a variável <b>DB</b> aponta para esse banco.</p>
        <p className="small">3. Depois de ligar o binding, faça um novo deploy (Deployments → Retry deployment).</p>
      </div>
    </main>
  );
}
