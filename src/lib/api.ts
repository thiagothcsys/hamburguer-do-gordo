// Camada de dados do site: conversa com as Pages Functions em /api (banco D1).
export type Store = {
  id: number; name: string; address: string; whatsapp: string; maps_url: string;
  logo_url: string; hero_image_url: string; open_time: string; close_time: string;
  open_mode: "auto" | "open" | "closed"; min_order: number; delivery_fee: number;
  pix_key: string; prep_minutes: number; delivery_minutes: number;
  agent_enabled: boolean; agent_name: string; agent_welcome: string;
};
export type Category = { id: string; name: string; image_url: string; sort: number; active: boolean };
export type Product = {
  id: string; category_id: string; name: string; description: string; price: number;
  image_url: string; badge: string; available: boolean; sort: number;
};
export type OrderStatus = "recebido" | "preparando" | "pronto" | "saiu" | "entregue" | "cancelado";
export type Order = {
  id: string; code: string; customer_name: string; phone: string;
  fulfillment: "delivery" | "pickup"; address: string; neighborhood: string; reference: string;
  payment: string; change_for: number | null; notes: string;
  subtotal: number; delivery_fee: number; total: number; status: OrderStatus;
  prep_minutes: number | null; eta_at: string | null; courier_id: string | null; courier_fee: number;
  created_at: string; confirmed_at: string | null; out_at: string | null;
  delivered_at: string | null; canceled_at: string | null;
  order_items?: { name: string; price: number; qty: number; note: string }[];
};
export type Courier = {
  id: string; name: string; phone: string; email: string; plate: string;
  neighborhood: string; status: "pending" | "approved" | "rejected" | "disabled";
  pay_per_delivery: number; created_at: string;
};
export type User = Courier & { role: "admin" | "courier" };

export const money = (v: number) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const digits = (v: string) => (v || "").replace(/\D/g, "");

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any)?.error || "Erro de conexão. Tente de novo.");
  return data as T;
}
export const post = <T = any>(path: string, body: unknown) =>
  api<T>(path, { method: "POST", body: JSON.stringify(body) });
export const patch = <T = any>(path: string, body: unknown) =>
  api<T>(path, { method: "PATCH", body: JSON.stringify(body) });

/** Comprime a foto no navegador (máx. 900px, JPEG) e devolve data URL p/ salvar no D1. */
export function compressPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, 900 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Não consegui processar a foto."));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let quality = 0.82;
      let data = canvas.toDataURL("image/jpeg", quality);
      while (data.length > 850000 && quality > 0.4) {
        quality -= 0.12;
        data = canvas.toDataURL("image/jpeg", quality);
      }
      if (data.length > 900000) return reject(new Error("Foto muito grande mesmo comprimida. Use uma foto menor."));
      resolve(data);
    };
    img.onerror = () => reject(new Error("Arquivo de foto inválido."));
    img.src = url;
  });
}

/** Aberto/fechado pelo relógio de Arcoverde (America/Sao_Paulo). */
export function openStatus(store: Store, now = new Date()) {
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(now);
  const [h, m] = parts.split(":").map(Number);
  const cur = (h % 24) * 60 + m;
  const [oh, om] = store.open_time.split(":").map(Number);
  const [ch, cm] = store.close_time.split(":").map(Number);
  const open = oh * 60 + om, close = ch * 60 + cm;
  let isOpen: boolean;
  if (store.open_mode === "open") isOpen = true;
  else if (store.open_mode === "closed") isOpen = false;
  else isOpen = close > open ? cur >= open && cur < close : cur >= open || cur < close;
  const openLabel = store.open_time.slice(0, 5);
  const closeLabel = store.close_time.slice(0, 5);
  const nextOpen = cur < open ? `abre hoje às ${openLabel}` : `abre amanhã às ${openLabel}`;
  return {
    isOpen,
    label: isOpen ? `Aberto agora · fecha às ${closeLabel}` : `Fechado agora · ${nextOpen}`,
    nextOpen,
  };
}

export const STATUS_LABEL: Record<string, string> = {
  recebido: "Recebido", preparando: "Preparando", pronto: "Pronto",
  saiu: "Saiu para entrega", entregue: "Entregue", cancelado: "Cancelado",
};
export const PAYMENT_LABEL: Record<string, string> = {
  pix: "Pix", dinheiro: "Dinheiro", debito: "Débito (maquininha)", credito: "Crédito (maquininha)",
};
