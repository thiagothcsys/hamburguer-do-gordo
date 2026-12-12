# Hambúrguer do Gordo — publicar na Cloudflare (sem Supabase, sem Vercel)

Esta versão roda **100% na Cloudflare, no plano grátis**:

- **Cloudflare Pages** = o site (vitrine, admin e área do motoboy)
- **Pages Functions** = o backend (pedidos, login, relatórios) — já vai dentro do código, na pasta `functions`
- **D1** = o banco de dados (cardápio, pedidos, usuários)

**Não precisa** de Supabase, Vercel, variável de ambiente nem chave secreta.
**Nunca mande senha no chat** — nem a da Cloudflare, nem a do admin do site.

> Os nomes dos botões da Cloudflare podem aparecer em inglês ou português,
> dependendo da sua conta. Abaixo estão os dois jeitos quando importa.

---

## Etapa 1 — Criar o banco D1

1. Entre em [dash.cloudflare.com](https://dash.cloudflare.com) e faça login.
2. No menu da esquerda, clique em **Workers & Pages**.
3. Clique em **D1 SQL Database** (em algumas contas fica em **Storage & Databases → D1**).
4. Clique em **Create database** (Criar banco de dados).
5. Nome do banco: `hamburguer-do-gordo` — exatamente assim, com hífens.
6. Clique em **Create** e espere o banco aparecer na lista.

## Etapa 2 — (não tem etapa 2: o banco se cria sozinho 🎉)

**Não precisa colar SQL nenhum.** O banco D1 pode ficar vazio do jeito que
foi criado: na primeira vez que alguém abrir o site (depois de ligar o
binding `DB`, na Etapa 5), o próprio site cria as tabelas e já cadastra a
loja e os **31 itens do cardápio** com os preços certos, automaticamente.

> O arquivo `hamburguer-do-gordo-d1.sql` (também em `d1/schema.sql` no ZIP)
> fica só como documentação/alternativa manual. Não tente colar ele inteiro
> no Console do D1: o Console não aceita arquivo com vários comandos de uma
> vez e responde "No SQL statements detected" — foi assim que descobrimos
> que era melhor o site fazer isso sozinho.

## Etapa 3 — Subir o código no GitHub

1. Extraia o ZIP `hamburguer-do-gordo-cloudflare.zip` no computador/celular.
2. Entre no GitHub com sua conta (**thiagothcsys**) → botão **+** (canto superior) → **New repository**.
3. Nome: `hamburguer-do-gordo`. Pode deixar **Public** ou **Private** (os dois funcionam). **Não** marque "Add a README". Clique em **Create repository**.
4. Na página do repositório vazio, clique em **uploading an existing file** (ou **Add file → Upload files**).
5. Arraste o **CONTEÚDO** da pasta extraída — ou seja, os arquivos e pastas de dentro dela (`package.json`, `index.html`, `src`, `functions`, `public`, `d1`, `tests`, `README.md` etc.).
   - ⚠️ **Não** suba a pasta pai nem o arquivo ZIP. Se dentro do repositório você não enxergar o `package.json` logo na primeira tela, subiu errado e o site dá erro (foi o que aconteceu na outra vez com o 404).
6. Clique em **Commit changes** e espere o upload terminar.

## Etapa 4 — Publicar na Cloudflare Pages

1. Volte para [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages**.
2. Clique em **Create** (Criar) → aba **Pages** → **Connect to Git** (Conectar ao Git).
3. Autorize a Cloudflare a acessar seu GitHub (botão **Connect GitHub** / **Authorize**; escolha sua conta e o repositório `hamburguer-do-gordo` — pode liberar só esse repositório).
4. Selecione o repositório **hamburguer-do-gordo** e clique em **Begin setup**.
5. Preencha:
   - **Project name:** `hamburguer-do-gordo` (o endereço fica `hamburguer-do-gordo.pages.dev`)
   - **Production branch:** `main`
   - **Framework preset:** `None` (ou Vite, se aparecer — confira os dois campos abaixo de qualquer jeito)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Root directory:** deixe vazio
6. Clique em **Save and Deploy** e espere terminar (1–3 minutos).
7. Abra o endereço `hamburguer-do-gordo.pages.dev`. Neste momento pode aparecer a tela "Quase lá!" — é normal: falta ligar o banco, que é a próxima etapa.

## Etapa 5 — Ligar o banco ao site (binding DB)

1. Na Cloudflare, abra o projeto **hamburguer-do-gordo** (Workers & Pages → clique nele).
2. Aba **Settings** (Configurações) → **Functions**.
3. Procure **D1 database bindings** e clique em **Add binding** (Adicionar).
4. Preencha:
   - **Variable name:** `DB` — exatamente assim, maiúsculo
   - **D1 database:** `hamburguer-do-gordo`
5. Clique em **Save**. Se aparecerem duas colunas (Production e Preview), adicione o mesmo binding nas duas.
6. Agora faça um novo deploy para valer: aba **Deployments** → no deploy mais recente, clique nos **três pontinhos (…)** → **Retry deployment**. (Ou faça qualquer alteraçãozinha no GitHub que ele republica sozinho.)
7. Abra de novo `hamburguer-do-gordo.pages.dev`: a vitrine tem que abrir com o cardápio completo — nessa primeira abertura o site cria as tabelas e cadastra os 31 itens sozinho no banco vazio, pode levar uns segundinhos a mais. 🎉

## Etapa 6 — Primeiro acesso e checklist de teste

1. Abra `hamburguer-do-gordo.pages.dev/admin`.
2. Como ainda não existe administrador, a tela pede para **criar o administrador**: seu nome, seu e-mail e uma senha forte (mín. 8 caracteres). Depois disso o cadastro trava — só entra com e-mail e senha. Na aba **Acesso** você troca o e-mail/senha depois, quando quiser.
3. Checklist rápido:
   - [ ] Aba **Loja / Localização**: conferir endereço, WhatsApp, horário 18:00–22:00, colocar **taxa de entrega** (começa R$ 0) e **chave Pix**, salvar.
   - [ ] Para testar fora do horário: na aba Loja, mude para **Forçar aberto** e salve. Depois do teste, volte para **Automático pelo horário**.
   - [ ] Fazer um **pedido de teste** no site (nome seu, WhatsApp seu) e ver ele cair na aba **Pedidos** com aviso sonoro (ative o som no botão do topo).
   - [ ] Confirmar o pedido tocando em **30 min** e acompanhar ao vivo na tela do cliente.
   - [ ] Cadastrar um motoboy de teste em **Área do motoboy → Quero ser motoboy**, aprovar no admin definindo o valor por entrega, atribuir o pedido e marcar **Saí para entrega → Entregue**.
   - [ ] Trocar as fotos dos produtos no admin, aba **Cardápio → Editar** (enviar do celular — a foto é comprimida sozinha — ou colar um link).
   - [ ] Cancelar/apagar o pedido de teste se quiser, e deixar o aberto/fechado no **Automático**.

## Domínio próprio (opcional, depois)

No projeto Pages → aba **Custom domains** → **Set up a custom domain** → digite o domínio (ex.: `hamburguerdogordo.com.br`) e siga as instruções. Se o domínio estiver na própria Cloudflare, é quase automático.

---

## Se der problema

| Sintoma | Causa provável | Conserto |
|---|---|---|
| Tela "Quase lá!" | Binding DB não ligado ou deploy antigo | Etapa 5 de novo + Retry deployment |
| Cardápio vazio / erro de banco | Binding DB ligado no banco errado, ou deploy antigo | Conferir Etapa 5 (binding `DB` = `hamburguer-do-gordo`) + Retry deployment, e recarregar a página |
| Build falhou na Pages | Subiu a pasta pai/ZIP no GitHub | `package.json` tem que estar na raiz do repositório (Etapa 3) |
| `/admin` dá 404 | Output directory errado | Build output tem que ser `dist` (Etapa 4) |
| "Loja fechada" no teste | Fora das 18h–22h | Admin → Loja → Forçar aberto (voltar ao Automático depois) |
| Esqueceu a senha do admin | — | Não há recuperação automática: guarde bem. Se travar, peça ajuda antes de apagar qualquer coisa no banco. |

## Limitações honestas desta versão

- **Pix por chave**, sem confirmação automática — o cliente paga e a loja confere no banco. Gateway (Asaas/Mercado Pago) é uma etapa futura.
- **Agente Gordinho** é um assistente simples dentro do site (responde status, tempo, horário, preços). Atendimento automático **no WhatsApp** precisa da API oficial da Meta, etapa separada.
- **Fotos** enviadas pelo admin são comprimidas no navegador e guardadas no banco (limite de ~675 KB por foto). Para fotos muito pesadas, use link externo.
- Plano grátis da Cloudflare é generoso para uma loja (Pages + D1), mas tem limites diários de leitura/escrita do banco — suficientes para o movimento normal de uma hamburgueria.

## Para quem for mexer no código

- `npm install` → `npm run build` (gera `dist/`) → `npm test` (testes da API com SQLite local).
- Backend em `functions/api/[[path]].js` + `functions/_lib/core.js`; schema/seed embutidos em `functions/_lib/schema.js` (gerado de `d1/schema.sql`) e aplicados sozinhos na primeira chamada à API (`ensureSchema`), com flag `schema_meta.seeded_v1` para nunca duplicar nem ressuscitar produto apagado.
- `wrangler.toml.example` é só para uso opcional via linha de comando — **não** renomeie para publicar pelo painel, senão ele pode sobrescrever o binding ligado no painel.
