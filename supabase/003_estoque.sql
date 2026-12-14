-- ═════════════════════════════════════════════════════════════
--  CONTROLE DE ESTOQUE (contagem por turno × saídas do estoque × vendas pelas fichas)
--  Fontes:
--   est_contagens   ← formulário de contagem (planilha "Contagem por turno", aba Contagens)
--   est_movimentos  ← planilha "CONTAGEM DIARIA - SUSHI" (SALDO INICIAL / ENTRADA / SAÍDA dos freezers)
--   est_mapa        ← liga cada item contado, cada item de movimento e cada código vendido a um insumo
--   est_insumos     ← lista de insumos controlados (proteínas e bebidas), unidade e tolerância
--  As duas planilhas sobem por Apps Script pela função est_ingerir (token de integração).
-- ═════════════════════════════════════════════════════════════

create table if not exists public.est_contagens (
  id bigserial primary key,
  loja smallint not null default 1,
  data date not null,
  hora text,
  turno text not null,
  setor text not null,
  responsavel text,
  grupo text,
  produto text not null,
  unidade text,
  qtd numeric,
  obs text,
  recebido_em timestamptz default now()
);
create index if not exists est_contagens_data on public.est_contagens (loja, data);

create table if not exists public.est_movimentos (
  id bigserial primary key,
  loja smallint not null default 1,
  data date not null,
  registrado text,
  responsavel text,
  tipo text not null,          -- SALDO INICIAL | ENTRADA | SAÍDA
  local text,
  produto text not null,
  qtd numeric,
  recebido_em timestamptz default now()
);
create index if not exists est_movimentos_data on public.est_movimentos (loja, data);

create table if not exists public.est_insumos (
  insumo text primary key,
  grupo text not null,          -- Proteína | Bebida
  unidade text not null,        -- kg | un | garrafa
  tolerancia numeric not null default 0.1,   -- fração aceita antes de alertar (0,1 = 10%)
  ordem int default 100,
  obs text
);

create table if not exists public.est_mapa (
  origem text not null,         -- contagem | movimento | venda
  chave text not null,          -- contagem: SETOR|Produto · movimento: Produto · venda: código do produto
  insumo text not null references public.est_insumos(insumo) on update cascade on delete cascade,
  fator numeric not null,       -- quanto de insumo (na unidade dele) vale 1 unidade da origem
  conferir boolean default false,
  obs text,
  primary key (origem, chave, insumo)
);

create table if not exists public.est_sync (
  fonte text primary key,
  ultimo timestamptz,
  linhas int,
  de date,
  ate date
);

-- RLS no mesmo padrão das tabelas adm_ (o site não tem login): todos leem;
-- insumos e mapa podem ser editados pelo site; contagens/movimentos só entram por est_ingerir.
do $$
declare t text;
begin
  foreach t in array array['est_contagens','est_movimentos','est_insumos','est_mapa','est_sync'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists adm_ler on public.%I', t);
    execute format('create policy adm_ler on public.%I for select to anon, authenticated using (true)', t);
  end loop;
  foreach t in array array['est_insumos','est_mapa'] loop
    execute format('drop policy if exists adm_inserir on public.%I', t);
    execute format('drop policy if exists adm_alterar on public.%I', t);
    execute format('drop policy if exists adm_apagar on public.%I', t);
    execute format('create policy adm_inserir on public.%I for insert to anon, authenticated with check (true)', t);
    execute format('create policy adm_alterar on public.%I for update to anon, authenticated using (true) with check (true)', t);
    execute format('create policy adm_apagar on public.%I for delete to anon, authenticated using (true)', t);
  end loop;
end $$;

-- Recebe as linhas das planilhas. Substitui tudo da loja a partir da menor data enviada
-- (a planilha é a fonte da verdade: correções e apagamentos lá aparecem aqui).
create or replace function public.est_ingerir(p_token text, p_fonte text, p_loja smallint, p_linhas jsonb)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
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
           x->>'local', x->>'produto', nullif(x->>'qtd','')::numeric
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

-- Vendas por dia e código.
-- Desde 08/11/2026 as vendas que chegam pela API ("fonte = API") vêm com quantidade e valor
-- trocados entre os itens da mesma conta. Aqui cada par (quantidade, valor) volta para o item
-- cujo preço unitário bate (ordena os dois lados pelo preço dentro da conta).
create or replace function public.est_vendas_dia(p_loja smallint, p_ini date, p_fim date)
returns table (dia date, codigo integer, produto text, qtd numeric, valor numeric)
language sql stable
set search_path to ''
as $$
  with b as (
    select i.chave_item, i.chave_venda, i.dia, i.codigo_produto, i.produto, i.valor_unitario pu,
           i.quantidade q, i.valor_total vt, i.desconto, i.acrescimo, (v.fonte = 'API') api
    from public.adm_itens i join public.adm_vendas v using (chave_venda)
    where i.loja = p_loja and i.status_venda = 2 and i.dia between p_ini and p_fim
  ),
  a as (select chave_venda, dia, codigo_produto, produto,
               row_number() over (partition by chave_venda order by pu, chave_item) rk from b where api),
  p as (select chave_venda, q, vt,
               row_number() over (partition by chave_venda order by (vt - acrescimo + desconto) / nullif(q, 0), chave_item) rk
        from b where api),
  u as (
    select a.dia, a.codigo_produto, a.produto, p.q, p.vt from a join p using (chave_venda, rk)
    union all
    select dia, codigo_produto, produto, q, vt from b where not api
  )
  select dia, codigo_produto::integer, max(produto), sum(q), sum(vt) from u group by dia, codigo_produto
$$;
grant execute on function public.est_vendas_dia(smallint, date, date) to anon, authenticated;
