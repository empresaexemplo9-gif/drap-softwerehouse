-- Envio dos leads para o CRM da DRAP (Núcleo): registra se o lead chegou lá,
-- qual contato ele virou e o erro da última tentativa (para reenviar pelo painel).
alter table leads add column crm_id text;
alter table leads add column crm_synced_at timestamptz;
alter table leads add column crm_error text check (crm_error is null or char_length(crm_error) <= 200);
create index leads_crm_pending on leads (created_at) where crm_synced_at is null;
