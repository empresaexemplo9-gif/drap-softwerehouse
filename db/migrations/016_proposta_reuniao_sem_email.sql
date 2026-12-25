-- Proposta e reunião também podem ser pedidas só com WhatsApp/telefone:
-- o e-mail deixa de ser obrigatório, mas precisa haver ao menos um meio de contato.
alter table proposals alter column client_email drop not null;
alter table proposals add constraint proposals_contato_chk check (client_email is not null or client_phone is not null);
alter table meetings alter column email drop not null;
alter table meetings add constraint meetings_contato_chk check (email is not null or phone is not null);
create index proposals_phone_recent_idx on proposals (client_phone, created_at) where client_phone is not null;
