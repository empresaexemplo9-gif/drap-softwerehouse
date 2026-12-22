// Envia os leads do site para o CRM da DRAP (Núcleo), de servidor para servidor.
// No Núcleo todos caem em UMA empresa, fixada lá por variável de ambiente (LEADS_INTAKE_ORG):
// este site só conhece o endereço e o segredo.
//
//   CRM_URL    endereço do Núcleo, ex.: https://nucleo.suaempresa.com.br
//   CRM_TOKEN  o mesmo valor de LEADS_INTAKE_TOKEN no Núcleo (32 caracteres ou mais)
//
// Sem as duas variáveis nada é enviado e o site funciona como antes. O lead é sempre gravado
// aqui primeiro: se o CRM estiver fora do ar, o erro fica no lead e o painel reenvia depois.
// O Núcleo reconhece o identificador do envio e não grava a mesma entrada duas vezes.
import { query } from "./db.js";

const base = () => String(process.env.CRM_URL || "").trim().replace(/\/+$/, "");
const token = () => String(process.env.CRM_TOKEN || "").trim();
export const crmConfigured = () => /^https?:\/\/[^/]+/.test(base()) && token().length >= 32;

// Vai para o CRM quem deixou algum meio de contato: e-mail, telefone ou WhatsApp.
const reachable = (l) => !!(l.email || String(l.phone || "").replace(/\D/g, "").length >= 8);

const INTEREST = { reuniao: "Reunião", "sob-medida": "Plataforma sob medida" };

/** Envia uma entrada ao CRM. Nunca lança: devolve { ok, id?, detail? }. */
export async function pushEntry(entry, { timeout = 4_000 } = {}) {
  if (!crmConfigured()) return { ok: false, skipped: true, detail: "CRM não configurado" };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(`${base()}/api/public/leads`, {
      method: "POST", signal: ctrl.signal, redirect: "error",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
      body: JSON.stringify(entry),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.contactId) return { ok: true, id: String(data.contactId) };
    return { ok: false, detail: String(data.error || `HTTP ${res.status}`).slice(0, 200) };
  } catch (e) {
    return { ok: false, detail: e.name === "AbortError" ? "tempo esgotado" : String(e.cause?.code || e.message).slice(0, 200) };
  } finally { clearTimeout(t); }
}

/** Envia um lead já gravado e registra o resultado nele. `extra` entra no começo da mensagem (ex.: reunião marcada). */
export async function syncLead(id, { extra, timeout } = {}) {
  if (!crmConfigured()) return { ok: false, skipped: true };
  try {
    const { rows: [l] } = await query(
      `select l.id, l.name, l.email, l.phone, l.company, l.interest, l.message, l.source, p.name as platform
         from leads l left join platforms p on p.id = l.platform_id where l.id = $1`, [id]);
    if (!l) return { ok: false, detail: "lead não encontrado" };
    const r = reachable(l)
      ? await pushEntry({
          externalId: `lead:${l.id}`, name: l.name, email: l.email, whatsapp: l.phone, company: l.company,
          interest: l.platform || INTEREST[l.interest] || l.interest, message: [extra, l.message].filter(Boolean).join("\n\n") || null, source: l.source,
        }, { timeout })
      : { ok: false, detail: "sem meio de contato" };
    await query("update leads set crm_id = coalesce($2, crm_id), crm_synced_at = $3, crm_error = $4 where id = $1",
      [l.id, r.id || null, r.ok ? new Date() : null, r.ok ? null : (r.detail || "falhou").slice(0, 200)]);
    if (!r.ok) console.error("crm: lead não enviado", l.id, r.detail);
    return r;
  } catch (e) {
    console.error("crm: falha ao enviar lead", id, e.message);
    return { ok: false, detail: String(e.message).slice(0, 200) };
  }
}

/** Reenvia os leads que ainda não chegaram ao CRM (os mais antigos primeiro). */
export async function syncPending(limit = 20) {
  const { rows } = await query("select id from leads where crm_synced_at is null order by created_at asc limit $1", [limit]);
  let sent = 0, failed = 0, lastError = null;
  for (let i = 0; i < rows.length; i += 5) {
    const out = await Promise.all(rows.slice(i, i + 5).map((r) => syncLead(r.id, { timeout: 8_000 })));
    for (const r of out) { if (r.ok) sent++; else { failed++; lastError = r.detail || lastError; } }
  }
  const { rows: [c] } = await query("select count(*)::int as n from leads where crm_synced_at is null");
  return { sent, failed, remaining: c.n, lastError };
}
