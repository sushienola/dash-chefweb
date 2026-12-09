import { useMemo, useState } from 'react'
import { ResponsiveContainer, ComposedChart, BarChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts'
import { R0, N, N2, COR_GRADE } from '../lib'
import { useDados, Estado, Card, Tabela, Kpi, Abas, Aviso, tooltipStyle } from '../ui'

// Auditoria do Sushi (09/10 a 09/12/2026). Os dados ficam num projeto Supabase separado
// (auditoria-sushi); a página só lê por duas funções: o painel (compactado) e as listas.
const URL = 'https://bxaogbxizxhwpphdisri.supabase.co/rest/v1/rpc/'
const KEY = 'sb_publishable_v8zJHokeUnRsdBt6UiOdjw_4-A9SZyU'
async function rpc(fn, body) {
  const r = await fetch(URL + fn, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error('erro ' + r.status)
  return r.json()
}
// todos os dados vêm de um arquivo compactado publicado junto com o site
let _base = null
function base() {
  if (!_base) _base = fetch('/auditoria/dados.bin?v=' + Date.now()).then((r) => { if (!r.ok) throw new Error('erro ' + r.status); return r.arrayBuffer() })
    .then((b) => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text()).then(JSON.parse)
  return _base
}
async function gunzip(b64) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const s = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))
  return JSON.parse(await new Response(s).text())
}

const COR = { sushi: '#8e5bd6', nola: '#f3b48f', susp: '#c94a3d', resto: '#e6d8fb', cinza: '#d9cfc2', verde: '#3d8f5f' }
const pct = (v, d = 1) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d).replace('.', ',') + '%')
const B = ({ children }) => <b style={{ fontWeight: 600 }}>{children}</b>
const M = ({ children }) => <span className="muted">{children}</span>
const comId = (arr) => (arr || []).map((x, i) => ({ id: i, ...x }))

const ABAS = [
  { id: 'resumo', nome: 'Resumo' }, { id: 'canc', nome: 'Cancelamentos' }, { id: 'susp', nome: 'Suspeitos' },
  { id: 'caixa', nome: 'Caixa e reaberturas' }, { id: 'compras', nome: 'Compras' }, { id: 'peixe', nome: 'Peixe e sushi bar' },
  { id: 'listas', nome: 'Listas completas' },
]

export default function Auditoria() {
  const [aba, setAba] = useState('resumo')
  const st = useDados(async () => {
    const b = await base()
    return gunzip(b.__painel)
  }, [])
  const D = st.dados

  return (
    <div className="sem-pg">
      <header className="sem-topo">
        <div>
          <div className="sem-marca">✦ Auditoria · confidencial · <a href="/semanal/" style={{ color: 'inherit' }}>← CMV semanal</a></div>
          <h1>Auditoria <em>Sushi Leblon</em></h1>
          <p className="sem-sub">09/10 a 09/12/2026 · Nola como referência de “erro normal” · indícios para apuração, não conclusões</p>
        </div>
      </header>
      <Abas ativa={aba} onChange={setAba} abas={ABAS} />
      <Estado st={st}>
        {D && (
          <>
            {aba === 'resumo' && <Resumo D={D} />}
            {aba === 'canc' && <Cancelamentos D={D} />}
            {aba === 'susp' && <Suspeitos D={D} />}
            {aba === 'caixa' && <Caixa D={D} />}
            {aba === 'compras' && <Compras D={D} />}
            {aba === 'peixe' && <Peixe D={D} />}
            {aba === 'listas' && <Listas />}
          </>
        )}
      </Estado>
    </div>
  )
}

function Resumo({ D }) {
  const s = D.R['1'], n = D.R['2']
  const taxa = [{ id: 'Sushi', loja: 'Sushi', v: D.R.taxa_sushi / 100 }, { id: 'Nola', loja: 'Nola', v: D.R.taxa_nola / 100 }]
  const linhas = [
    ['Vendas no período', R0(s.vendas), '', R0(n.vendas), ''],
    ['Contas pagas em dinheiro', N(s.contas_din), pct(s.contas_din / s.contas), N(n.contas_din), pct(n.contas_din / n.contas)],
    ['Cancelado no salão', R0(s.salao_v), pct(s.salao_v / s.vendas, 2), R0(n.salao_v), pct(n.salao_v / n.vendas, 2)],
    ['Sem motivo', N(s.salao_sem_mot_n) + ' itens', pct(s.salao_sem_mot_n / s.salao_n), N(n.sem_mot_n) + ' itens', pct(n.sem_mot_n / n.salao_n)],
    ['Depois de emitir o cupom', N(s.cup_sal_n) + ' itens', pct(s.cup_sal_n / s.salao_n), N(n.cup_sal_n) + ' itens', pct(n.cup_sal_n / n.salao_n)],
    ['Com a conta já recebida', N(s.receb_n) + ' itens', pct(s.receb_n / s.salao_n), N(n.receb_n) + ' itens', pct(n.receb_n / n.salao_n)],
    ['Após cupom, em conta paga em dinheiro', N(s.cup_din) + ' de ' + N(s.cup_casados), pct(s.cup_din / s.cup_casados), N(n.cup_din) + ' de ' + N(n.cup_casados), pct(n.cup_din / n.cup_casados)],
    ['Bebidas canceladas', R0(s.bebida_v), pct(s.bebida_v / s.salao_v), R0(n.bebida_v), pct(n.bebida_v / n.salao_v)],
    ['Suspeitos (sem motivo + após cupom/conta recebida)', R0(s.susp_v), pct(s.susp_v / s.salao_v), R0(n.susp_v), pct(n.susp_v / n.salao_v)],
    ['Mediana entre lançar e cancelar', s.med_min + ' min', '', n.med_min + ' min', ''],
  ].map((l, i) => ({ id: i, ind: l[0], s: l[1], ps: l[2], n: l[3], pn: l[4] }))
  return (
    <>
      <div className="kpis">
        <Kpi titulo="Cancelado no salão (Sushi)" valor={R0(s.salao_v)} sub={pct(s.salao_v / s.vendas, 2) + ' das vendas · Nola ' + pct(n.salao_v / n.vendas, 2)} />
        <Kpi titulo="Excesso estimado vs. Nola" valor={R0(D.R.excesso)} sub="se o Sushi cancelasse na taxa do Nola" />
        <Kpi titulo="Sem motivo" valor={pct(s.salao_sem_mot_n / s.salao_n, 0)} sub={N(s.salao_sem_mot_n) + ' itens · Nola: 0'} />
        <Kpi titulo="Dinheiro nos cancelamentos após cupom" valor={pct(s.cup_din / s.cup_casados, 0)} sub={'só ' + pct(s.contas_din / s.contas) + ' das contas são em dinheiro'} />
      </div>
      <div className="grade2">
        <Card titulo="% das vendas do salão que foi cancelado" ico="↗">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={taxa} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COR_GRADE} />
              <XAxis dataKey="loja" fontSize={12} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(v) => pct(v)} fontSize={11} width={50} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} formatter={(v) => pct(v, 2)} />
              <Bar dataKey="v" name="Cancelado ÷ vendas" radius={[6, 6, 0, 0]} fill={COR.sushi} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <Card titulo="Cancelamento por dia (R$, salão)" ico="↗">
          <ResponsiveContainer width="100%" height={260}>
            <ComposedChart data={D.diario} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COR_GRADE} />
              <XAxis dataKey="data" fontSize={11} tickLine={false} axisLine={false} minTickGap={20} />
              <YAxis tickFormatter={(v) => R0(v)} fontSize={11} width={70} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} formatter={(v) => R0(v)} />
              <Legend iconType="circle" />
              <Line dataKey="Sushi" stroke={COR.sushi} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="Nola" stroke={COR.nola} strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </Card>
      </div>
      <Card titulo="Sushi × Nola" extra={<M>% sobre o que foi cancelado no salão de cada casa</M>}>
        <Tabela colunas={[
          { k: 'ind', t: 'Indicador', f: (v) => <B>{v}</B> },
          { k: 's', t: 'Sushi', num: true }, { k: 'ps', t: '%', num: true, f: (v) => <M>{v}</M> },
          { k: 'n', t: 'Nola', num: true }, { k: 'pn', t: '%', num: true, f: (v) => <M>{v}</M> },
        ]} linhas={linhas} />
        <Aviso>Delivery e orçamentos F8 (cancelados para orçar viagens) ficam fora: {R0(s.valor - s.salao_v)} no Sushi. Sangrias e diferenças de caixa: nenhuma registrada nas duas casas.</Aviso>
      </Card>
      <Card titulo="Principais achados" ico="✦">
        <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
          {(D.achados || []).map((a, i) => <li key={i} dangerouslySetInnerHTML={{ __html: a }} />)}
        </ol>
      </Card>
    </>
  )
}

function Empilhada({ dados, rot, altura = 300 }) {
  const d = dados.map((x) => ({ ...x, nome: x[rot] || '(sem nome)', resto: (x.valor || 0) - (x.suspeitos_valor || 0) }))
  return (
    <ResponsiveContainer width="100%" height={altura}>
      <BarChart data={d} layout="vertical" margin={{ top: 4, right: 10, left: 10, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke={COR_GRADE} />
        <XAxis type="number" tickFormatter={(v) => R0(v)} fontSize={11} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="nome" width={150} fontSize={11} tickLine={false} axisLine={false} />
        <Tooltip {...tooltipStyle} formatter={(v) => R0(v)} />
        <Legend iconType="circle" />
        <Bar dataKey="suspeitos_valor" name="Suspeito" stackId="a" fill={COR.susp} />
        <Bar dataKey="resto" name="Demais" stackId="a" fill={COR.resto} radius={[0, 6, 6, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

const colOp = (k, t) => [
  { k, t, f: (v) => <B>{v || '(sem nome)'}</B> },
  { k: 'itens', t: 'Itens', num: true, f: N },
  { k: 'valor', t: 'Cancelado', num: true, f: R0 },
  { k: 'pct_sem_motivo', t: '% sem motivo', num: true, f: (v) => v + '%' },
  { k: 'apos_cupom', t: 'Após cupom', num: true, f: N },
  { k: 'conta_paga_dinheiro', t: 'Conta em dinheiro', num: true, f: N },
  { k: 'mediana_min_lanc_cancel', t: 'Mediana min', num: true, f: N },
  { k: 'suspeitos_valor', t: 'Suspeito', num: true, f: R0 },
]

function Cancelamentos({ D }) {
  const fs = D.R['1'].faixas, fn = D.R['2'].faixas
  const ts = fs.reduce((a, b) => a + b.n, 0), tn = fn.reduce((a, b) => a + b.n, 0)
  const tempo = fs.map((f, i) => ({ faixa: f.faixa, sem: f.n_sem / ts, com: (f.n - f.n_sem) / ts, nola: fn[i].n / tn }))
  return (
    <>
      <div className="grade2">
        <Card titulo="Quem cancelou (Sushi)" ico="✕"><Empilhada dados={D.op} rot="quem_cancelou" /></Card>
        <Card titulo="Hora do cancelamento (R$, salão)" ico="◷">
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={D.hora} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COR_GRADE} />
              <XAxis dataKey="hora" tickFormatter={(h) => h + 'h'} fontSize={11} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(v) => R0(v)} fontSize={11} width={70} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} formatter={(v) => R0(v)} labelFormatter={(h) => h + 'h'} />
              <Legend iconType="circle" />
              <Bar dataKey="Sushi" fill={COR.sushi} radius={[6, 6, 0, 0]} />
              <Bar dataKey="Nola" fill={COR.nola} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <Card titulo="Mesas com mais cancelamento suspeito (Sushi)" ico="▦"><Empilhada dados={D.mesa.map((m) => ({ ...m, mesa: 'Mesa ' + m.mesa }))} rot="mesa" /></Card>
        <Card titulo="Tempo entre lançar e cancelar" ico="◷" extra={<M>% dos itens do salão</M>}>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={tempo} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COR_GRADE} />
              <XAxis dataKey="faixa" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(v) => pct(v, 0)} fontSize={11} width={44} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} formatter={(v) => pct(v)} />
              <Legend iconType="circle" />
              <Bar dataKey="sem" name="Sushi sem motivo" stackId="s" fill={COR.susp} />
              <Bar dataKey="com" name="Sushi com motivo" stackId="s" fill={COR.resto} radius={[6, 6, 0, 0]} />
              <Bar dataKey="nola" name="Nola" fill={COR.nola} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
          <Aviso>A distribuição do tempo é parecida nas duas casas; o que diferencia é a falta de motivo.</Aviso>
        </Card>
      </div>
      <Card titulo="Garçom que lançou o item cancelado (Sushi)"><Empilhada dados={D.garc} rot="atendente_que_lancou" altura={340} /></Card>
      <Card titulo="Operadores — Sushi × Nola"><Tabela colunas={[{ k: 'Loja', t: 'Loja', f: (v) => <M>{v}</M> }, ...colOp('quem_cancelou', 'Quem cancelou')]} linhas={comId([...D.op, ...D.opn])} /></Card>
      <div className="grade2">
        <Card titulo="Duplas garçom → operador (Sushi)">
          <Tabela colunas={[
            { k: 'atendente_que_lancou', t: 'Lançou', f: (v) => <B>{v}</B> }, { k: 'quem_cancelou', t: 'Cancelou' },
            { k: 'itens', t: 'Itens', num: true, f: N }, { k: 'valor', t: 'Cancelado', num: true, f: R0 }, { k: 'suspeitos_valor', t: 'Suspeito', num: true, f: R0 },
          ]} linhas={comId(D.par)} />
        </Card>
        <Card titulo="Produtos mais cancelados (Sushi, salão)">
          <Tabela colunas={[
            { k: 'produto', t: 'Produto', f: (v) => <B>{v}</B> }, { k: 'itens', t: 'Qtd', num: true, f: N },
            { k: 'valor', t: 'Valor', num: true, f: R0 }, { k: 'sem_motivo', t: 'Sem motivo', num: true, f: N },
          ]} linhas={comId(D.prod)} />
        </Card>
      </div>
    </>
  )
}

const colItem = [
  { k: 'data_caixa', t: 'Data' }, { k: 'mesa', t: 'Mesa' }, { k: 'cupom', t: 'Cupom', f: (v) => <M>{v}</M> },
  { k: 'produto', t: 'Produto', f: (v) => <B>{v}</B> }, { k: 'total', t: 'R$', num: true, f: R0 },
  { k: 'atendente_que_lancou', t: 'Lançou' }, { k: 'hora_lancamento', t: 'Lançado', num: true },
  { k: 'quem_cancelou', t: 'Cancelou' }, { k: 'hora_cancelamento', t: 'Cancelado', num: true },
  { k: 'min_ate_cancelar', t: 'Min', num: true, f: N }, { k: 'situacao', t: 'Situação', f: (v) => <M>{v}</M> },
  { k: 'formas', t: 'Pagamento', f: (v) => <M>{v || '—'}</M> },
]

function Busca({ linhas, children }) {
  const [q, setQ] = useState('')
  const f = useMemo(() => (q ? linhas.filter((l) => JSON.stringify(l).toLowerCase().includes(q.toLowerCase())) : linhas), [q, linhas])
  return (
    <>
      <input className="aud-busca" placeholder="Filtrar por operador, mesa, produto, data…" value={q} onChange={(e) => setQ(e.target.value)} />
      {children(f)}
    </>
  )
}

function Suspeitos({ D }) {
  const susp = useMemo(() => comId(D.susp), [D]), din = useMemo(() => comId(D.din), [D])
  return (
    <>
      <Card titulo="Cancelamentos suspeitos" extra={<span className="tag">{susp.length} itens</span>}>
        <p className="muted pequeno" style={{ marginTop: 0 }}>Sem motivo e (depois do cupom emitido ou com a conta já recebida). “Min” é o tempo entre lançar e cancelar. Conferir com câmera e comanda.</p>
        <Busca linhas={susp}>{(l) => <Tabela colunas={colItem} linhas={l} />}</Busca>
      </Card>
      <Card titulo="Cancelados em conta paga em dinheiro (Sushi)" extra={<span className="tag">{din.length} itens</span>}>
        <Busca linhas={din}>{(l) => <Tabela colunas={colItem} linhas={l} />}</Busca>
      </Card>
    </>
  )
}

function Caixa({ D }) {
  const reab = comId(D.reab)
  return (
    <>
      <div className="grade2">
        <Card titulo="Reaberturas de conta por operador" ico="↺">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={reab.map((r) => ({ ...r, nome: r.operador + ' (' + r.Loja + ')' }))} layout="vertical" margin={{ top: 4, right: 10, left: 10, bottom: 0 }}>
              <CartesianGrid horizontal={false} stroke={COR_GRADE} />
              <XAxis type="number" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="nome" width={170} fontSize={11} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} />
              <Bar dataKey="reaberturas" name="Reaberturas" fill={COR.sushi} radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer>
          <Aviso>Reabrir uma conta fechada permite tirar item e fechar de novo com valor menor.</Aviso>
        </Card>
        <Card titulo="Caixa" ico="R$">
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
            <li><B>Nenhuma sangria</B> registrada em 2 meses, nas duas casas.</li>
            <li><B>Nenhuma diferença de caixa</B> registrada.</li>
            <li>Vendas em dinheiro no Sushi: <B>{R0(D.R['1'].cash_vendas)}</B>.</li>
            <li>Pagamentos feitos com dinheiro do cofre no Sushi: <B>R$ 106 mil</B> (extras, férias, VT, “emprestado Nola”).</li>
          </ul>
        </Card>
      </div>
      <Card titulo="Maiores saídas do cofre (Sushi)">
        <Tabela colunas={[{ k: 'credor', t: 'Credor', f: (v) => <B>{v}</B> }, { k: 'plano1', t: 'Plano', f: (v) => <M>{v}</M> }, { k: 'count', t: 'Lançamentos', num: true, f: N }, { k: 'sum', t: 'Valor', num: true, f: R0 }]} linhas={comId(D.cof)} />
      </Card>
    </>
  )
}

function Compras({ D }) {
  return (
    <Card titulo="Contas lançadas à mão com nome parecido com fornecedor" ico="!">
      <p className="muted pequeno" style={{ marginTop: 0 }}>“G E P PESCADO / PESCADOR / PESGADOR” no meio da sequência de notas da G C P PESCADO LTDA, sem pedido de compra. Conferir as notas 183, 188 e 189.</p>
      <Tabela colunas={[
        { k: 'credor', t: 'Credor', f: (v) => <B>{v}</B> }, { k: 'doc', t: 'NF' }, { k: 'plano2', t: 'Plano', f: (v) => <M>{v}</M> },
        { k: 'valor', t: 'Valor', num: true, f: R0 }, { k: 'emissao', t: 'Emissão', f: (v) => String(v || '').slice(0, 10) },
        { k: 'data_pgto', t: 'Pago em', f: (v) => String(v || '').slice(0, 10) }, { k: 'historico', t: 'Histórico', f: (v) => <M>{v}</M> },
      ]} linhas={comId(D.gep)} />
      <Aviso>Contas a pagar completas, compras do R016, descontos e reaberturas estão em “Listas completas”.</Aviso>
    </Card>
  )
}

function Peixe({ D }) {
  const P = D.P, b = P.bal, est = P.est || []
  const mens = (P.mens || []).map((m) => ({ ...m, sal_usado: m.salmao_vendido_limpo_kg / P.rend_s }))
  return (
    <>
      <div className="kpis">
        <Kpi titulo="Salmão comprado sem explicação" valor={N(Math.round(b[0].diferenca_kg)) + ' kg'} sub={R0(b[0].diferenca_R) + ' no período'} />
        <Kpi titulo="Atum sem explicação" valor={N(Math.round(b[1].diferenca_kg)) + ' kg'} sub={R0(b[1].diferenca_R) + ' · já comprado limpo'} />
        <Kpi titulo="Sushi bar: cancelado" valor={est[0] ? R0(est[0].valor) : '—'} sub={est[0] ? N(est[0].itens) + ' itens · ' + R0(est[0].suspeitos_valor) + ' suspeitos' : ''} />
      </div>
      <Card titulo="Onde o peixe some — novembro (mês fechado)" ico="↓" extra={<M>estoque contado em 31/10 e 30/11</M>}>
        <Tabela colunas={[
          { k: 'peixe', t: 'Peixe', f: (v) => <B>{v}</B> }, { k: 'etapa', t: 'Etapa' },
          { k: 'kg', t: 'kg', num: true, f: (v) => (v == null ? '' : N(Math.round(v))) },
          { k: 'perda_kg', t: 'Some (kg)', num: true, f: (v) => (v == null ? '' : <B>{N(Math.round(v))}</B>) },
          { k: 'perda_R', t: 'Some (R$)', num: true, f: (v) => (v == null ? '' : R0(v)) },
        ]} linhas={comId(P.fluxo)} />
        <Aviso>Vendas pelas fichas do ChefWeb (inclui combinados). A ficha do ChefWeb ainda considera 2,1 kg de atum por kg limpo; precisa corrigir, já que o atum chega limpo.</Aviso>
      </Card>
      <div className="grade2">
        <Card titulo="Salmão por mês (kg)">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={mens} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COR_GRADE} />
              <XAxis dataKey="mes" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis fontSize={11} width={50} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} formatter={(v) => N(Math.round(v)) + ' kg'} />
              <Legend iconType="circle" />
              <Bar dataKey="salmao_comprado_kg" name="Comprado" fill={COR.nola} radius={[6, 6, 0, 0]} />
              <Bar dataKey="salmao_limpeza_bruto_kg" name="Limpeza registrada" fill={COR.cinza} radius={[6, 6, 0, 0]} />
              <Bar dataKey="sal_usado" name="Usado nas vendas" fill={COR.sushi} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <Card titulo="Atum por mês (kg)">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={mens} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COR_GRADE} />
              <XAxis dataKey="mes" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis fontSize={11} width={50} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} formatter={(v) => N(Math.round(v)) + ' kg'} />
              <Legend iconType="circle" />
              <Bar dataKey="atum_comprado_kg" name="Comprado" fill={COR.nola} radius={[6, 6, 0, 0]} />
              <Bar dataKey="atum_vendido_limpo_kg" name="Usado nas vendas" fill={COR.sushi} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>
      <div className="grade2">
        <Card titulo="Cancelamento por estação (Sushi)" extra={<M>pela impressora do produto</M>}>
          <Empilhada dados={est} rot="estacao" altura={240} />
          <Aviso>Sushi bar = COPA 3, 5, 6, 8, 9, 10 · Bar = COPA, COPA 2, BAR · Sobremesa = COPA 4.</Aviso>
        </Card>
        <Card titulo="Pratos com peixe sem o peixe na ficha">
          <Tabela colunas={[
            { k: 'produto', t: 'Prato', f: (v) => <B>{v}</B> }, { k: 'qtd', t: 'Vendidos', num: true, f: N },
            { k: 'valor', t: 'R$', num: true, f: R0 }, { k: 'g_salmao_estimado', t: 'g estimado', num: true, f: N },
          ]} linhas={comId(P.sem)} />
        </Card>
      </div>
    </>
  )
}

const LISTAS = [
  { id: 'cancelamentos', nome: 'Cancelamentos' }, { id: 'reaberturas', nome: 'Reaberturas' }, { id: 'descontos', nome: 'Descontos' },
  { id: 'contas_pagar', nome: 'Contas a pagar' }, { id: 'compras', nome: 'Compras (R016)' }, { id: 'consumo_prato', nome: 'Consumo de peixe por prato' },
]
const fmtCel = (v) => {
  if (v == null) return ''
  if (typeof v === 'boolean') return v ? 'sim' : 'não'
  if (typeof v === 'number') return Number.isInteger(v) ? N(v) : N2(v)
  if (/^\d{4}-\d\d-\d\dT/.test(v)) return v.slice(8, 10) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4)
  return v
}
function Listas() {
  const [t, setT] = useState('cancelamentos')
  const st = useDados(async () => {
    const b = await base()
    return (b[t] || []).map((x, i) => ({ id: i, ...x }))
  }, [t])
  const baixar = (linhas, cols) => {
    const esc = (v) => { v = v == null ? '' : String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v }
    const txt = '﻿' + cols.join(';') + '\n' + linhas.map((r) => cols.map((c) => esc(typeof r[c] === 'number' ? String(r[c]).replace('.', ',') : r[c])).join(';')).join('\n')
    const a = document.createElement('a'); a.href = URL_.createObjectURL(new Blob([txt], { type: 'text/csv' })); a.download = 'auditoria_' + t + '.csv'; a.click()
  }
  return (
    <Card titulo="Listas completas para consulta" extra={<M>filtre por qualquer texto e baixe em CSV</M>}>
      <Abas ativa={t} onChange={setT} abas={LISTAS} />
      <div style={{ height: 10 }} />
      <Estado st={st}>
        {st.dados && (
          <Busca linhas={st.dados}>{(l) => {
            const cols = l[0] ? Object.keys(l[0]).filter((c) => c !== 'id') : []
            return (
              <>
                <div className="aud-linha"><span className="muted pequeno">{N(l.length)} linhas</span><button className="aud-bt" onClick={() => baixar(l, cols)}>Baixar CSV</button></div>
                <Tabela max={300} colunas={cols.map((c) => ({ k: c, t: c.replace(/_/g, ' '), num: typeof l[0][c] === 'number', f: fmtCel }))} linhas={l} />
              </>
            )
          }}</Busca>
        )}
      </Estado>
    </Card>
  )
}
const URL_ = window.URL
