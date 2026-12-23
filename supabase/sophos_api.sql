-- supabase/sophos_api.sql
-- Validación de misiones con la API de Sophos Fusion (consola trial de cada participante).

-- 1) Conexiones: una por participante y laboratorio. La credencial va cifrada (AES-256-GCM)
--    por el servidor; aquí nunca se guarda el secreto en claro.
create table if not exists public.lab_sophos_connections (
  id uuid primary key default gen_random_uuid(),
  lab text not null check (lab in ('sc','ep','fw')),
  participant_id uuid not null,
  cohort text not null,
  cred_enc text not null,
  tenant_id uuid not null,
  data_region text not null,
  status text not null default 'ok',
  last_error text,
  results jsonb not null default '{}'::jsonb,
  connected_at timestamptz not null default now(),
  last_check_at timestamptz,
  unique (lab, participant_id)
);
create index if not exists lab_sophos_connections_tenant_idx
  on public.lab_sophos_connections (lab, cohort, tenant_id);

alter table public.lab_sophos_connections enable row level security;
-- Mientras el backend use la clave anon (fase 2 de seguridad pendiente) necesita estas
-- políticas; supabase/lockdown.sql las retira cuando exista SUPABASE_SERVICE_ROLE_KEY.
drop policy if exists lab_sophos_connections_all on public.lab_sophos_connections;
create policy lab_sophos_connections_all on public.lab_sophos_connections
  for all using (true) with check (true);

-- 2) Modo de validación y comprobaciones por misión
alter table public.sc_challenges
  add column if not exists validation_mode text not null default 'evidence'
    check (validation_mode in ('evidence','api','api+evidence')),
  add column if not exists api_checks jsonb not null default '[]'::jsonb;
alter table public.ep_challenges
  add column if not exists validation_mode text not null default 'evidence'
    check (validation_mode in ('evidence','api','api+evidence')),
  add column if not exists api_checks jsonb not null default '[]'::jsonb;

-- 3) Resultado de la API guardado junto a la evidencia (queda como registro aunque
--    la credencial se borre al terminar)
alter table public.sc_evidence add column if not exists api_result jsonb;
alter table public.ep_evidence add column if not exists api_result jsonb;

-- 4) Al terminar o detener el laboratorio se borra la credencial del participante
create or replace function public.lab_drop_sophos_connection()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('finished','stopped') and (old.status is distinct from new.status) then
    delete from public.lab_sophos_connections
     where lab = tg_argv[0] and participant_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.lab_drop_sophos_connection() from public, anon, authenticated;

drop trigger if exists sc_drop_sophos_connection on public.sc_participants;
create trigger sc_drop_sophos_connection after update of status on public.sc_participants
  for each row execute function public.lab_drop_sophos_connection('sc');

drop trigger if exists ep_drop_sophos_connection on public.ep_participants;
create trigger ep_drop_sophos_connection after update of status on public.ep_participants
  for each row execute function public.lab_drop_sophos_connection('ep');
