-- Requisições do site comandas-admin (requisicoes-five.vercel.app, banco Neon do Lume).
-- O Apps Script de contagem busca os pedidos pelo admin do site e grava aqui (uma linha por item pedido).
create table if not exists public.est_requisicoes (
  id bigserial primary key, loja smallint not null default 1, data date not null, pedido text, setor text, solicitante text,
  item text not null, qtd numeric, impresso text, recebido_em timestamptz default now());
create index if not exists est_requisicoes_data on public.est_requisicoes (loja, data);
alter table public.est_requisicoes enable row level security;
drop policy if exists adm_ler on public.est_requisicoes;
create policy adm_ler on public.est_requisicoes for select to anon, authenticated using (true);

-- est_ingerir passa a aceitar a fonte 'requisicoes' (substitui a versão de 003_estoque.sql)
create or replace function public.est_ingerir(p_token text, p_fonte text, p_loja smallint, p_linhas jsonb)
returns integer language plpgsql security definer set search_path to '' as $$
declare n integer := 0; d0 date; d1 date;
begin
  if not exists (select 1 from privado.tokens_integracao t
                 where t.hash = encode(extensions.digest(p_token, 'sha256'), 'hex')) then
    raise exception 'token inválido';
  end if;
  select min((x->>'data')::date), max((x->>'data')::date) into d0, d1 from jsonb_array_elements(p_linhas) x;
  if d0 is null then return 0; end if;
  if p_fonte = 'contagens' then
    delete from public.est_contagens where loja = p_loja and data >= d0;
    insert into public.est_contagens (loja, data, hora, turno, setor, responsavel, grupo, produto, unidade, qtd, obs)
    select p_loja, (x->>'data')::date, x->>'hora', x->>'turno', x->>'setor', nullif(trim(x->>'responsavel'),''),
           x->>'grupo', x->>'produto', x->>'unidade', nullif(x->>'qtd','')::numeric, nullif(x->>'obs','')
    from jsonb_array_elements(p_linhas) x;
  elsif p_fonte = 'movimentos' then
    delete from public.est_movimentos where loja = p_loja and data >= d0;
    insert into public.est_movimentos (loja, data, registrado, responsavel, tipo, local, produto, qtd)
    select p_loja, (x->>'data')::date, x->>'registrado', nullif(trim(x->>'responsavel'),''), upper(trim(x->>'tipo')),
           x->>'local', trim(x->>'produto'), nullif(x->>'qtd','')::numeric
    from jsonb_array_elements(p_linhas) x;
  elsif p_fonte = 'requisicoes' then
    delete from public.est_requisicoes where loja = p_loja and data >= d0;
    insert into public.est_requisicoes (loja, data, pedido, setor, solicitante, item, qtd, impresso)
    select p_loja, (x->>'data')::date, x->>'pedido', x->>'setor', nullif(trim(x->>'solicitante'),''), trim(x->>'item'),
           nullif(x->>'qtd','')::numeric, x->>'impresso'
    from jsonb_array_elements(p_linhas) x;
  else
    raise exception 'fonte desconhecida: %', p_fonte;
  end if;
  get diagnostics n = row_count;
  insert into public.est_sync (fonte, ultimo, linhas, de, ate) values (p_fonte, now(), n, d0, d1)
  on conflict (fonte) do update set ultimo = excluded.ultimo, linhas = excluded.linhas, de = excluded.de, ate = excluded.ate;
  return n;
end $$;
revoke all on function public.est_ingerir(text, text, smallint, jsonb) from public;
grant execute on function public.est_ingerir(text, text, smallint, jsonb) to anon, authenticated;
