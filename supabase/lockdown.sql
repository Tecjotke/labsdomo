-- supabase/lockdown.sql — Fase 2 de seguridad
-- Aplicar SOLO cuando SUPABASE_SERVICE_ROLE_KEY esté configurada en Vercel y desplegada:
-- el backend pasa a usar la service role (que ignora RLS) y la llave pública queda sin acceso
-- a las tablas de los labs y del analizador de pliegos.
--
-- Lo que la llave pública (anon) conserva:
--   · Subir capturas a los buckets fw-evidence, ep-evidence y sc-evidence (políticas de storage, sin cambios)
--   · Leer esas capturas (los buckets son públicos)
-- No se tocan: capturas, mundial_*, sophos_products (los usan otras aplicaciones).

do $$
declare r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and (tablename ~ '^(fw|ep|sc)_' or tablename in ('lab_participants', 'lab_surveys', 'rfp_banco', 'rfp_proyectos', 'lab_sophos_connections'))
  loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- RLS activo y sin políticas = sin acceso para anon/authenticated
alter table public.lab_participants enable row level security;
alter table public.lab_surveys enable row level security;
alter table public.rfp_banco enable row level security;
alter table public.rfp_proyectos enable row level security;

-- La función de cierre por tiempo solo la llama el backend
revoke execute on function public.lab_stop_overdue(text, text) from anon, authenticated, public;
