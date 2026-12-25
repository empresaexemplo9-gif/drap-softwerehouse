-- Lead pode chegar só com WhatsApp/telefone: o e-mail deixa de ser obrigatório,
-- mas todo lead precisa de ao menos um meio de contato.
alter table leads alter column email drop not null;
alter table leads add constraint leads_contato_chk check (email is not null or phone is not null);
create index leads_phone_recent_idx on leads (phone, created_at) where phone is not null;
