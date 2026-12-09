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

// destaque opcional: itens cancelados X min ou mais depois do lançamento (null = desligado)
let DEST = null
const rotDest = () => DEST + ' min ou mais depois de lançar'
const COR = { sushi: '#8e5bd6', nola: '#f3b48f', susp: '#c94a3d', resto: '#e6d8fb', cinza: '#d9cfc2', verde: '#3d8f5f' }
const pct = (v, d = 1) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d).replace('.', ',') + '%')
const B = ({ children }) => <b style={{ fontWeight: 600 }}>{children}</b>
const M = ({ children }) => <span className="muted">{children}</span>
const comId = (arr) => (arr || []).map((x, i) => ({ id: i, ...x }))


// ── recalcula tudo dos dados brutos para o período escolhido ──
const FAIXAS = ['até 5 min', '5 a 15 min', '15 a 30 min', '30 min a 1 h', '1 a 2 h', 'mais de 2 h']
const med = (a) => { const v = a.filter((x) => x != null).sort((x, y) => x - y); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2 }
const sm = (a, f) => a.reduce((t, x) => t + (Number(f(x)) || 0), 0)
function agrupa(lista, chave) {
  const g = new Map()
  lista.forEach((c) => { const k = chave(c) || ''; const a = g.get(k) || []; a.push(c); g.set(k, a) })
  return [...g.entries()].map(([k, a]) => ({
    k, itens: a.length, valor: sm(a, (c) => c.total), sem_motivo: a.filter((c) => c.sem_motivo).length,
    apos_cupom: a.filter((c) => c.com_cupom).length, conta_paga_dinheiro: a.filter((c) => c.dinheiro).length,
    mediana_min_lanc_cancel: med(a.map((c) => c.min_ate_cancelar)), dest: a.filter((c) => c.dest).length,
    dest_valor: sm(a.filter((c) => c.dest), (c) => c.total), pct_sem_motivo: Math.round(a.filter((c) => c.sem_motivo).length / a.length * 100),
  })).sort((a, b) => b.valor - a.valor)
}
function calcular(B, ini, fim, x) {
  const dentro = (d) => d && d >= ini && d <= fim
  const canc = B.cancelamentos.filter((c) => dentro(c.data)).map(({ suspeito, ...c }) => ({ ...c, dest: x != null && c.min_ate_cancelar != null && c.min_ate_cancelar >= x }))
  const vd = B.vendas_dia.filter((v) => dentro(v.dia))
  const R = {}
  ;[1, 2].forEach((lj) => {
    const t = canc.filter((c) => c.loja === lj), s = t.filter((c) => !c.delivery), v = vd.filter((x) => x.loja === lj)
    const cup = s.filter((c) => c.com_cupom), cas = cup.filter((c) => c.formas)
    R[lj] = {
      vendas: sm(v, (x) => x.vendas), contas: sm(v, (x) => x.contas), contas_din: sm(v, (x) => x.contas_din), cash_vendas: sm(v, (x) => x.cash),
      n: t.length, valor: sm(t, (c) => c.total), salao_n: s.length, salao_v: sm(s, (c) => c.total),
      salao_sem_mot_n: s.filter((c) => c.sem_motivo).length, sem_mot_n: s.filter((c) => c.sem_motivo).length,
      cup_sal_n: cup.length, cup_sal_v: sm(cup, (c) => c.total), receb_n: s.filter((c) => c.situacao === 'CONTA RECEBIDA').length,
      cup_casados: cas.length, cup_din: cas.filter((c) => c.dinheiro).length, bebida_v: sm(s.filter((c) => c.bebida), (c) => c.total),
      dest_v: sm(s.filter((c) => c.dest), (c) => c.total), dest_n: s.filter((c) => c.dest).length, med_min: med(s.map((c) => c.min_ate_cancelar)),
      faixas: FAIXAS.map((f) => { const a = s.filter((c) => c.faixa_tempo === f); return { faixa: f, n: a.length, n_sem: a.filter((c) => c.sem_motivo).length } }),
    }
  })
  const tx = (lj) => (R[lj].vendas ? R[lj].salao_v / R[lj].vendas : null)
  R.taxa_sushi = (tx(1) || 0) * 100; R.taxa_nola = (tx(2) || 0) * 100
  R.excesso = R[1].salao_v - (tx(2) || 0) * R[1].vendas
  const S = canc.filter((c) => c.loja === 1), Ss = S.filter((c) => !c.delivery)
  const dias = new Map()
  canc.filter((c) => !c.delivery).forEach((c) => { const d = dias.get(c.data) || { data: c.data.slice(8, 10) + '/' + c.data.slice(5, 7), dd: c.data, Sushi: 0, Nola: 0 }; d[c.loja === 1 ? 'Sushi' : 'Nola'] += c.total; dias.set(c.data, d) })
  const horas = new Map()
  canc.filter((c) => !c.delivery).forEach((c) => { const h = Number(String(c.hora_cancelamento).split(':')[0]); const o = horas.get(h) || { hora: h, Sushi: 0, Nola: 0 }; o[c.loja === 1 ? 'Sushi' : 'Nola'] += c.total; horas.set(h, o) })
  const par = agrupa(Ss, (c) => c.atendente_que_lancou + '→' + c.quem_cancelou).slice(0, 15).map((x) => ({ ...x, atendente_que_lancou: x.k.split('→')[0], quem_cancelou: x.k.split('→')[1] }))
  const prodM = new Map()
  Ss.forEach((c) => { const o = prodM.get(c.produto) || { produto: c.produto, itens: 0, valor: 0, sem_motivo: 0 }; o.itens += c.qtd; o.valor += c.total; o.sem_motivo += c.sem_motivo ? 1 : 0; prodM.set(c.produto, o) })
  const fmtItem = (c) => ({ ...c, data_caixa: c.data.slice(8, 10) + '/' + c.data.slice(5, 7) + '/' + c.data.slice(0, 4) })
  const reab = new Map()
  B.reaberturas.filter((r) => dentro(r.data) && /REABERT/.test(r.motivo)).forEach((r) => { const k = r.loja + '|' + r.operador; const o = reab.get(k) || { operador: r.operador, Loja: r.loja === 1 ? 'Sushi' : 'Nola', reaberturas: 0 }; o.reaberturas++; reab.set(k, o) })
  const cof = new Map()
  B.contas_pagar.filter((c) => c.loja === '1' && c.banco === 'CAIXA COFRE').forEach((c) => {
    const d = /^\d\d\/\d\d\/\d{4}/.test(c.data_pgto || '') ? c.data_pgto.slice(6, 10) + '-' + c.data_pgto.slice(3, 5) + '-' + c.data_pgto.slice(0, 2) : String(c.data_pgto || '').slice(0, 10)
    if (!dentro(d)) return
    const o = cof.get(c.credor) || { credor: c.credor, plano1: c.plano1, count: 0, sum: 0 }; o.count++; o.sum += c.valor_pgto || 0; cof.set(c.credor, o)
  })
  return {
    R, diario: [...dias.values()].sort((a, b) => (a.dd < b.dd ? -1 : 1)), hora: [...horas.values()].sort((a, b) => a.hora - b.hora),
    op: agrupa(S, (c) => c.quem_cancelou).map((x) => ({ ...x, quem_cancelou: x.k, Loja: 'Sushi' })).slice(0, 8),
    opn: agrupa(canc.filter((c) => c.loja === 2), (c) => c.quem_cancelou).map((x) => ({ ...x, quem_cancelou: x.k, Loja: 'Nola' })),
    garc: agrupa(Ss, (c) => c.atendente_que_lancou).map((x) => ({ ...x, atendente_que_lancou: x.k })).slice(0, 12),
    mesa: agrupa(Ss, (c) => c.mesa).map((x) => ({ ...x, mesa: x.k })).sort((a, b) => (x != null ? b.dest_valor - a.dest_valor : b.valor - a.valor)).slice(0, 12),
    est: agrupa(S, (c) => c.estacao || 'Outros').map((x) => ({ ...x, estacao: x.k })),
    par, prod: [...prodM.values()].sort((a, b) => b.valor - a.valor).slice(0, 15),
    itens: Ss.filter((c) => x == null || c.dest).map(fmtItem), din: S.filter((c) => c.dinheiro).map(fmtItem),
    reab: [...reab.values()].sort((a, b) => b.reaberturas - a.reaberturas), cof: [...cof.values()].sort((a, b) => b.sum - a.sum).slice(0, 15),
    dias: new Set(vd.filter((v) => v.loja === 1).map((v) => v.dia)).size,
  }
}
const PRESETS = [
  { id: 'tudo', nome: 'Tudo', ini: '2026-10-09', fim: '2026-12-09' },
  { id: 'out', nome: 'Outubro', ini: '2026-10-09', fim: '2026-10-31' },
  { id: 'nov', nome: 'Novembro', ini: '2026-11-01', fim: '2026-11-30' },
  { id: 'dez', nome: 'Dezembro', ini: '2026-12-01', fim: '2026-12-09' },
]

const ABAS = [
  { id: 'resumo', nome: 'Resumo' }, { id: 'canc', nome: 'Cancelamentos' }, { id: 'itens', nome: 'Itens cancelados' },
  { id: 'caixa', nome: 'Caixa e reaberturas' }, { id: 'compras', nome: 'Compras' }, { id: 'peixe', nome: 'Peixe e sushi bar' },
  { id: 'listas', nome: 'Listas completas' },
]

export default function Auditoria() {
  const [aba, setAba] = useState('resumo')
  const [ini, setIni] = useState('2026-10-09')
  const [fim, setFim] = useState('2026-12-09')
  const [destOn, setDestOn] = useState(false)
  const [destMin, setDestMin] = useState(30)
  DEST = destOn ? Number(destMin) || 0 : null
  const st = useDados(async () => {
    const b = await base()
    return { B: b, P0: await gunzip(b.__painel) }
  }, [])
  const D = useMemo(() => {
    if (!st.dados) return null
    const { B: b, P0 } = st.dados
    const c = calcular(b, ini, fim, destOn ? Number(destMin) || 0 : null)
    return { ...P0, ...c, P: { ...P0.P, est: c.est } }
  }, [st.dados, ini, fim, destOn, destMin])
  const preset = PRESETS.find((p) => p.ini === ini && p.fim === fim)

  return (
    <div className="sem-pg">
      <header className="sem-topo">
        <div>
          <div className="sem-marca">✦ Auditoria · confidencial · <a href="/semanal/" style={{ color: 'inherit' }}>← CMV semanal</a></div>
          <h1>Auditoria <em>Sushi Leblon</em></h1>
          <p className="sem-sub">dados de 09/10 a 09/12/2026 · Nola como referência de “erro normal” · indícios para apuração, não conclusões</p>
        </div>
        <div className="sem-ctrl">
          <Abas ativa={preset ? preset.id : ''} onChange={(id) => { const p = PRESETS.find((x) => x.id === id); setIni(p.ini); setFim(p.fim) }} abas={PRESETS} />
          <input type="date" className="aud-data" value={ini} min="2026-10-09" max={fim} onChange={(e) => e.target.value && setIni(e.target.value)} />
          <span className="muted">até</span>
          <input type="date" className="aud-data" value={fim} min={ini} max="2026-12-09" onChange={(e) => e.target.value && setFim(e.target.value)} />
          <label className={'aud-dest' + (destOn ? ' on' : '')}>
            <input type="checkbox" checked={destOn} onChange={(e) => setDestOn(e.target.checked)} />
            destacar cancelados
            <input type="number" min="0" step="5" value={destMin} onChange={(e) => { setDestMin(e.target.value); setDestOn(true) }} />
            min ou mais depois de lançar
          </label>
        </div>
      </header>
      <Abas ativa={aba} onChange={setAba} abas={ABAS} />
      <Estado st={st}>
        {D && (
          <>
            {aba === 'resumo' && <Resumo D={D} />}
            {aba === 'canc' && <Cancelamentos D={D} />}
            {aba === 'itens' && <Itens D={D} />}
            {aba === 'caixa' && <Caixa D={D} />}
            {aba === 'compras' && <Compras D={D} />}
            {aba === 'peixe' && <Peixe D={D} />}
            {aba === 'listas' && <Listas ini={ini} fim={fim} />}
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
    ...(DEST != null ? [['Cancelados ' + rotDest(), R0(s.dest_v), pct(s.dest_v / s.salao_v), R0(n.dest_v), pct(n.dest_v / n.salao_v)]] : []),
    ['Mediana entre lançar e cancelar', s.med_min + ' min', '', n.med_min + ' min', ''],
  ].map((l, i) => ({ id: i, ind: l[0], s: l[1], ps: l[2], n: l[3], pn: l[4] }))
  return (
    <>
      <div className="kpis">
        <Kpi titulo="Cancelado no salão (Sushi)" valor={R0(s.salao_v)} sub={pct(s.salao_v / s.vendas, 2) + ' das vendas · Nola ' + pct(n.salao_v / n.vendas, 2)} />
        <Kpi titulo="Excesso estimado vs. Nola" valor={R0(D.R.excesso)} sub={'no período · se o Sushi cancelasse na taxa do Nola'} />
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
      <Card titulo="Principais achados" ico="✦" extra={<M>período completo (09/10 a 09/12)</M>}>
        <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
          {(D.achados || []).map((a, i) => <li key={i} dangerouslySetInnerHTML={{ __html: a }} />)}
        </ol>
      </Card>
    </>
  )
}

function Empilhada({ dados, rot, altura = 300 }) {
  const d = dados.map((x) => ({ ...x, nome: x[rot] || '(sem nome)', resto: (x.valor || 0) - (DEST != null ? x.dest_valor || 0 : 0) }))
  return (
    <ResponsiveContainer width="100%" height={altura}>
      <BarChart data={d} layout="vertical" margin={{ top: 4, right: 10, left: 10, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke={COR_GRADE} />
        <XAxis type="number" tickFormatter={(v) => R0(v)} fontSize={11} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="nome" width={150} fontSize={11} tickLine={false} axisLine={false} />
        <Tooltip {...tooltipStyle} formatter={(v) => R0(v)} />
        <Legend iconType="circle" />
        {DEST != null && <Bar dataKey="dest_valor" name={rotDest()} stackId="a" fill={COR.susp} />}
        <Bar dataKey="resto" name={DEST != null ? 'Demais' : 'Cancelado'} stackId="a" fill={DEST != null ? COR.resto : COR.sushi} radius={[0, 6, 6, 0]} />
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
  ...(DEST != null ? [{ k: 'dest_valor', t: DEST + '+ min', num: true, f: R0 }] : []),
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
        <Card titulo="Mesas que mais cancelam (Sushi)" ico="▦" extra={DEST != null ? <M>ordenadas pelos cancelados {rotDest()}</M> : null}><Empilhada dados={D.mesa.map((m) => ({ ...m, mesa: 'Mesa ' + m.mesa }))} rot="mesa" /></Card>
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
            { k: 'itens', t: 'Itens', num: true, f: N }, { k: 'valor', t: 'Cancelado', num: true, f: R0 }, ...(DEST != null ? [{ k: 'dest_valor', t: DEST + '+ min', num: true, f: R0 }] : []),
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

function Itens({ D }) {
  const itens = useMemo(() => comId(D.itens), [D]), din = useMemo(() => comId(D.din), [D])
  return (
    <>
      <Card titulo={DEST != null ? 'Itens cancelados ' + rotDest() + ' (Sushi, salão)' : 'Itens cancelados (Sushi, salão)'} extra={<span className="tag">{N(itens.length)} itens</span>}>
        <p className="muted pequeno" style={{ marginTop: 0 }}>“Min” é o tempo entre lançar e cancelar. Ligue o destaque de minutos no topo para ver só os cancelados depois de um certo tempo.</p>
        <Busca linhas={itens}>{(l) => <Tabela colunas={colItem} linhas={l} />}</Busca>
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
        <Kpi titulo="Salmão comprado sem explicação" valor={N(Math.round(b[0].diferenca_kg)) + ' kg'} sub={R0(b[0].diferenca_R) + ' de 09/10 a 08/12 (fixo)'} />
        <Kpi titulo="Atum sem explicação" valor={N(Math.round(b[1].diferenca_kg)) + ' kg'} sub={R0(b[1].diferenca_R) + ' de 09/10 a 08/12 (fixo)'} />
        <Kpi titulo="Sushi bar: cancelado" valor={est[0] ? R0(est[0].valor) : '—'} sub={est[0] ? N(est[0].itens) + ' itens' + (DEST != null ? ' · ' + R0(est[0].dest_valor) + ' com ' + DEST + '+ min' : '') : ''} />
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
const COL_DATA = { cancelamentos: 'data', reaberturas: 'data', descontos: 'data_caixa', contas_pagar: 'emissao', compras: 'data' }
function Listas({ ini, fim }) {
  const [t, setT] = useState('cancelamentos')
  const st = useDados(async () => {
    const b = await base()
    return (b[t] || []).map(({ suspeito, ...x }, i) => ({ id: i, ...x }))
  }, [t])
  const col = COL_DATA[t]
  const linhasPer = useMemo(() => (st.dados && col ? st.dados.filter((x) => { const d = String(x[col] || '').slice(0, 10); return d >= ini && d <= fim }) : st.dados), [st.dados, col, ini, fim])
  const baixar = (linhas, cols) => {
    const esc = (v) => { v = v == null ? '' : String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v }
    const txt = '﻿' + cols.join(';') + '\n' + linhas.map((r) => cols.map((c) => esc(typeof r[c] === 'number' ? String(r[c]).replace('.', ',') : r[c])).join(';')).join('\n')
    const a = document.createElement('a'); a.href = URL_.createObjectURL(new Blob([txt], { type: 'text/csv' })); a.download = 'auditoria_' + t + '.csv'; a.click()
  }
  return (
    <Card titulo="Listas completas para consulta" extra={<M>{COL_DATA[t] ? 'filtradas pelo período escolhido' : 'sem data (período completo)'} · filtre por texto e baixe em CSV</M>}>
      <Abas ativa={t} onChange={setT} abas={LISTAS} />
      <div style={{ height: 10 }} />
      <Estado st={st}>
        {linhasPer && (
          <Busca linhas={linhasPer}>{(l) => {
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
