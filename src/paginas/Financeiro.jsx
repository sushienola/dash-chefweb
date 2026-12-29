import { useMemo, useState } from 'react'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts'
import { rpcAll, iso, R0, R, N, P, br, brCurto, diaSemana, kR, soma, COR_GRADE } from '../lib'
import { useDados, Estado, Card, Tabela, Kpi, tooltipStyle } from '../ui'
import { Protegido, Sair, tokenAcesso } from './Acesso'

const hoje = () => iso(new Date())

// ── Quanto vamos receber em cada dia (F360) ──
function RecebimentosIn({ loja, ini, fim }) {
  const st = useDados(() => rpcAll('f360_receber', { p_loja: loja, p_ini: ini, p_fim: fim, p_token: tokenAcesso() }), [loja, ini, fim])
  const c = useMemo(() => {
    if (!st.dados) return null
    const h = hoje()
    const dias = new Map(), meios = new Map()
    st.dados.forEach((r) => {
      const liq = Number(r.liquido), rec = Number(r.recebido) || 0
      const d = dias.get(r.dia) || { chave: r.dia, bruto: 0, liquido: 0, recebido: 0, aReceber: 0 }
      d.bruto += Number(r.bruto); d.liquido += liq; d.recebido += rec; d.aReceber += liq - rec
      dias.set(r.dia, d)
      const k = r.adquirente === '—' ? r.meio : r.adquirente
      const m = meios.get(k) || { chave: k, bruto: 0, liquido: 0, qtd: 0 }
      m.bruto += Number(r.bruto); m.liquido += liq; m.qtd += Number(r.qtd)
      meios.set(k, m)
    })
    const lista = [...dias.values()].sort((a, b) => a.chave.localeCompare(b.chave))
    return {
      lista, meios: [...meios.values()].map((m) => ({ ...m, taxa: m.bruto - m.liquido, ptaxa: m.bruto ? (m.bruto - m.liquido) / m.bruto : null })).sort((a, b) => b.liquido - a.liquido),
      total: soma(lista, 'liquido'), recebido: soma(lista, 'recebido'),
      futuro: soma(lista.filter((d) => d.chave >= h), 'aReceber'),
      atrasado: soma(lista.filter((d) => d.chave < h), 'aReceber'),
      grafico: lista.map((d) => ({ dia: d.chave, Recebido: d.recebido, 'A receber': d.aReceber })),
    }
  }, [st.dados])
  return (
    <Estado st={st}>
      {c && (<>
        <div className="kpis">
          <Kpi titulo="Líquido no período" valor={R0(c.total)} sub="o que cai na conta, já sem taxa" />
          <Kpi titulo="Já recebido" valor={R0(c.recebido)} />
          <Kpi titulo="A receber (de hoje em diante)" valor={R0(c.futuro)} />
          <Kpi titulo="Venceu e não consta recebido" valor={R0(c.atrasado)} sub="conferir no extrato" />
        </div>
        <Card titulo="Recebimentos por dia" ico="▥" extra={<span className="tag">pela data em que o dinheiro cai</span>}>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={c.grafico}>
              <CartesianGrid vertical={false} stroke={COR_GRADE} />
              <XAxis dataKey="dia" tickFormatter={brCurto} fontSize={11} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={kR} fontSize={11} width={70} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} formatter={(v) => R(v)} labelFormatter={(s) => brCurto(s) + ' (' + diaSemana(s) + ')'} />
              <Legend iconType="circle" />
              <Bar dataKey="Recebido" stackId="a" fill="#3d8f5f" />
              <Bar dataKey="A receber" stackId="a" fill="#b99be8" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <div className="grade2">
          <Card titulo="Dia a dia" ico="▤">
            <Tabela ordemInicial={{ k: 'chave', asc: true }} colunas={[
              { k: 'chave', t: 'Dia', f: (v) => brCurto(v) + ' ' + diaSemana(v) },
              { k: 'bruto', t: 'Bruto', num: true, f: R0 },
              { k: 'liquido', t: 'Líquido', num: true, f: R0 },
              { k: 'recebido', t: 'Recebido', num: true, f: R0 },
              { k: 'aReceber', t: 'A receber', num: true, f: R0 },
            ]} linhas={c.lista} />
          </Card>
          <Card titulo="Por maquininha / app" ico="▭">
            <Tabela colunas={[
              { k: 'chave', t: 'Origem' },
              { k: 'qtd', t: 'Qtd', num: true, f: N },
              { k: 'bruto', t: 'Bruto', num: true, f: R0 },
              { k: 'taxa', t: 'Taxa', num: true, f: R0 },
              { k: 'ptaxa', t: '% taxa', num: true, f: P },
              { k: 'liquido', t: 'Líquido', num: true, f: R0 },
            ]} linhas={c.meios} />
          </Card>
        </div>
      </>)}
    </Estado>
  )
}

// ── Contas a pagar (F360) ──
function PagarIn({ loja, ini, fim }) {
  const [busca, setBusca] = useState('')
  const st = useDados(() => rpcAll('f360_pagar', { p_loja: loja, p_ini: ini, p_fim: fim, p_token: tokenAcesso() }), [loja, ini, fim])
  const c = useMemo(() => {
    if (!st.dados) return null
    const h = hoje(), b = busca.trim().toUpperCase()
    const l = st.dados.map((r, i) => ({ ...r, chave: i, valor: Number(r.valor) }))
      .filter((r) => !b || [r.fornecedor, r.plano].some((x) => String(x || '').toUpperCase().includes(b)))
    const aberto = l.filter((r) => !r.pago)
    const forn = new Map(); l.forEach((r) => { const o = forn.get(r.fornecedor) || { chave: r.fornecedor, valor: 0, n: 0 }; o.valor += r.valor; o.n++; forn.set(r.fornecedor, o) })
    return { l, total: soma(l, 'valor'), pago: soma(l.filter((r) => r.pago), 'valor'),
      vencido: soma(aberto.filter((r) => r.vencimento < h), 'valor'), aVencer: soma(aberto.filter((r) => r.vencimento >= h), 'valor'),
      forn: [...forn.values()].sort((a, b) => b.valor - a.valor) }
  }, [st.dados, busca])
  const status = (_v, r) => r.pago ? <span className="tag verde">pago {brCurto(r.pago)}</span> : r.vencimento < hoje() ? <span className="tag laranja">vencida</span> : <span className="tag">em aberto</span>
  return (
    <Estado st={st}>
      {c && (<>
        <div className="kpis">
          <Kpi titulo="Contas no período" valor={R0(c.total)} sub={c.l.length + ' parcelas'} />
          <Kpi titulo="Pagas" valor={R0(c.pago)} />
          <Kpi titulo="Vencidas sem baixa" valor={R0(c.vencido)} sub="no F360 ainda sem pagamento registrado" />
          <Kpi titulo="A vencer" valor={R0(c.aVencer)} />
        </div>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar fornecedor ou plano de contas…" style={{ padding: 8, width: 320, marginBottom: 12 }} />
        <div className="grade2">
          <Card titulo="Por vencimento" ico="$">
            <Tabela ordemInicial={{ k: 'vencimento', asc: true }} colunas={[
              { k: 'vencimento', t: 'Vence', f: brCurto },
              { k: 'fornecedor', t: 'Fornecedor' },
              { k: 'plano', t: 'Plano de contas', f: (v) => <span className="muted">{v}</span> },
              { k: 'valor', t: 'Valor', num: true, f: R },
              { k: 'status', t: 'Situação', f: status },
            ]} linhas={c.l} />
          </Card>
          <Card titulo="Por fornecedor" ico="☰">
            <Tabela colunas={[{ k: 'chave', t: 'Fornecedor' }, { k: 'n', t: 'Parcelas', num: true, f: N }, { k: 'valor', t: 'Total', num: true, f: R0 }]} linhas={c.forn} />
          </Card>
        </div>
      </>)}
    </Estado>
  )
}

// ── Notas fiscais recebidas (F360) ──
function NotasIn({ loja, ini, fim }) {
  const [busca, setBusca] = useState('')
  const st = useDados(() => rpcAll('f360_notas_lista', { p_loja: loja, p_ini: ini, p_fim: fim, p_token: tokenAcesso() }), [loja, ini, fim])
  const c = useMemo(() => {
    if (!st.dados) return null
    const b = busca.trim().toUpperCase()
    const l = st.dados.map((r, i) => ({ ...r, chave: i, valor: Number(r.valor) })).filter((r) => !b || String(r.fornecedor).toUpperCase().includes(b) || String(r.numero).includes(b))
    const forn = new Map(); l.forEach((r) => { const o = forn.get(r.fornecedor) || { chave: r.fornecedor, valor: 0, n: 0 }; o.valor += r.valor; o.n++; forn.set(r.fornecedor, o) })
    return { l, total: soma(l, 'valor'), forn: [...forn.values()].sort((a, b) => b.valor - a.valor) }
  }, [st.dados, busca])
  return (
    <Estado st={st}>
      {c && (<>
        <div className="kpis">
          <Kpi titulo="Notas no período" valor={N(c.l.length)} />
          <Kpi titulo="Valor das notas" valor={R0(c.total)} />
          <Kpi titulo="Fornecedores" valor={N(c.forn.length)} />
        </div>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar fornecedor, número da nota ou produto…" style={{ padding: 8, width: 360, marginBottom: 12 }} />
        <ItensNotas loja={loja} ini={ini} fim={fim} busca={busca} />
        <div className="grade2">
          <Card titulo="Notas" ico="▤">
            <Tabela ordemInicial={{ k: 'emissao', asc: false }} colunas={[
              { k: 'emissao', t: 'Emissão', f: brCurto },
              { k: 'numero', t: 'Número' },
              { k: 'fornecedor', t: 'Fornecedor' },
              { k: 'registro', t: 'Tipo', f: (v) => <span className="tag">{v}</span> },
              { k: 'valor', t: 'Valor', num: true, f: R },
            ]} linhas={c.l} />
          </Card>
          <Card titulo="Por fornecedor" ico="☰">
            <Tabela colunas={[{ k: 'chave', t: 'Fornecedor' }, { k: 'n', t: 'Notas', num: true, f: N }, { k: 'valor', t: 'Total', num: true, f: R0 }]} linhas={c.forn} />
          </Card>
        </div>
      </>)}
    </Estado>
  )
}

// ── Itens das notas (XML) ──
function ItensNotas({ loja, ini, fim, busca }) {
  const st = useDados(() => rpcAll('f360_itens_lista', { p_loja: loja, p_ini: ini, p_fim: fim }), [loja, ini, fim])
  const c = useMemo(() => {
    if (!st.dados) return null
    const b = busca.trim().toUpperCase()
    const l = st.dados.map((r, i) => ({ ...r, chave: i, quantidade: Number(r.quantidade), v_unit: Number(r.v_unit), v_total: Number(r.v_total) }))
      .filter((r) => !b || String(r.descricao).toUpperCase().includes(b) || String(r.fornecedor).toUpperCase().includes(b))
    const prod = new Map()
    l.forEach((r) => {
      const k = r.descricao + '|' + r.unidade
      const o = prod.get(k) || { chave: k, produto: r.descricao, un: r.unidade, qtd: 0, valor: 0, ultimo: null, ultData: '', forn: r.fornecedor }
      o.qtd += r.quantidade; o.valor += r.v_total
      if (r.emissao > o.ultData) { o.ultData = r.emissao; o.ultimo = r.v_unit; o.forn = r.fornecedor }
      prod.set(k, o)
    })
    const p = [...prod.values()].map((o) => ({ ...o, medio: o.qtd ? o.valor / o.qtd : 0 })).sort((a, b) => b.valor - a.valor)
    return { l, p }
  }, [st.dados, busca])
  return (
    <Estado st={st}>
      {c && (
        <Card titulo={'Itens comprados (' + N(c.l.length) + ' linhas de nota)'} ico="▦">
          {!st.dados.length && <p style={{ opacity: .7 }}>Os itens das notas estão sendo carregados do F360 (leva algumas horas na primeira vez).</p>}
          <Tabela colunas={[
            { k: 'produto', t: 'Produto' },
            { k: 'un', t: 'Un.' },
            { k: 'qtd', t: 'Qtd', num: true, f: (v) => N(Math.round(v * 100) / 100) },
            { k: 'valor', t: 'Total', num: true, f: R0 },
            { k: 'medio', t: 'Preço médio', num: true, f: R },
            { k: 'ultimo', t: 'Último preço', num: true, f: R },
            { k: 'ultData', t: 'Última compra', f: brCurto },
            { k: 'forn', t: 'Fornecedor' },
          ]} linhas={c.p} />
        </Card>
      )}
    </Estado>
  )
}

const prot = (C) => (p) => <Protegido><div style={{ textAlign: 'right', marginBottom: 6 }}><Sair /></div><C {...p} /></Protegido>
export const Recebimentos = prot(RecebimentosIn)
export const PagarF360 = prot(PagarIn)
export const Notas = prot(NotasIn)
