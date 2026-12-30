import { useMemo, useState } from 'react'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid, LineChart, Line } from 'recharts'
import { rpcAll, R, R0, N, P, kR, soma, iso, COR_CANAL, COR_GRADE, diaSemana } from '../lib'
import { useDados, Estado, Kpi, Card, Tabela, tooltipStyle } from '../ui'

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const SEMANA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']
const cor = (c) => COR_CANAL[c] || COR_CANAL.Outro

export default function Delivery({ loja }) {
  const hoje = new Date()
  const [ano, setAno] = useState(hoje.getFullYear())
  const ini = ano + '-01-01'
  const fim = ano === hoje.getFullYear() ? iso(hoje) : ano + '-12-31'
  const st = useDados(() => rpcAll('resumo_dia', { p_loja: loja, p_ini: ini, p_fim: fim }), [loja, ini, fim])

  const c = useMemo(() => {
    if (!st.dados) return null
    const canais = new Set()
    const mes = MESES.map((m) => ({ mes: m, total: 0, pedidos: 0, geral: 0 }))
    const dias = new Map()
    const semana = new Map()
    st.dados.forEach((r) => {
      const v = Number(r.valor_total) || 0, q = Number(r.vendas) || 0
      const k = Number(String(r.dia).slice(5, 7)) - 1
      mes[k].geral += v
      if (r.canal === 'Loja') return
      canais.add(r.canal)
      mes[k][r.canal] = (mes[k][r.canal] || 0) + v
      mes[k].total += v; mes[k].pedidos += q
      const d = dias.get(r.dia) || { dia: r.dia, v: 0, q: 0 }
      d.v += v; d.q += q; dias.set(r.dia, d)
    })
    // semana a semana (segunda como início)
    ;[...dias.values()].forEach((d) => {
      const dt = new Date(d.dia + 'T12:00:00'), dow = (dt.getDay() + 6) % 7
      const seg = new Date(dt.getTime() - dow * 864e5)
      const k = iso(seg)
      const o = semana.get(k) || { semana: k, valor: 0, pedidos: 0 }
      o.valor += d.v; o.pedidos += d.q; semana.set(k, o)
    })
    const sem = [...semana.values()].sort((a, b) => a.semana.localeCompare(b.semana))
      .map((o) => ({ ...o, rot: o.semana.slice(8, 10) + '/' + o.semana.slice(5, 7) }))
    // média por dia da semana
    const dsem = SEMANA.map((s) => {
      const ds = [...dias.values()].filter((d) => diaSemana(d.dia) === s)
      const k = ds.length || 1
      return { dia: s, valor: soma(ds, 'v') / k, pedidos: soma(ds, 'q') / k }
    })
    const lista = [...canais].sort((a, b) => soma(mes, b) - soma(mes, a))
    const linhas = mes.filter((m) => m.geral > 0).map((m, i) => ({
      ...m, chave: m.mes, ticket: m.pedidos ? m.total / m.pedidos : 0, pct: m.geral ? m.total / m.geral : 0,
    }))
    linhas.forEach((l, i) => { const a = linhas[i - 1]; l.var = a && a.total ? l.total / a.total - 1 : null })
    const total = soma(mes, 'total'), pedidos = soma(mes, 'pedidos'), geral = soma(mes, 'geral')
    const melhor = linhas.reduce((a, b) => (b.total > (a?.total || 0) ? b : a), null)
    const porCanal = lista.map((k) => ({ chave: k, canal: k, valor: soma(mes, k), pct: total ? soma(mes, k) / total : 0 }))
    return { mes: linhas, lista, total, pedidos, geral, melhor, sem, dsem, porCanal }
  }, [st.dados])

  return (
    <>
      <div style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
        <span>Ano:</span>
        {[hoje.getFullYear() - 1, hoje.getFullYear()].map((a) => (
          <button key={a} className={'chip' + (a === ano ? ' ativo' : '')} onClick={() => setAno(a)}
            style={{ padding: '6px 14px', borderRadius: 20, border: '1px solid #d8c8b8', background: a === ano ? '#8e5bd6' : 'transparent', color: a === ano ? '#fff' : 'inherit', cursor: 'pointer' }}>{a}</button>
        ))}
      </div>
      <Estado st={st}>
        {c && (<>
          <div className="kpis">
            <Kpi titulo={'Delivery em ' + ano} valor={R0(c.total)} sub={P(c.geral ? c.total / c.geral : 0) + ' do faturamento'} />
            <Kpi titulo="Pedidos" valor={N(c.pedidos)} sub={N(Math.round(c.pedidos / Math.max(c.mes.length, 1))) + ' por mês em média'} />
            <Kpi titulo="Ticket médio" valor={R(c.pedidos ? c.total / c.pedidos : 0)} />
            <Kpi titulo="Melhor mês" valor={c.melhor ? c.melhor.mes : '—'} sub={c.melhor ? R0(c.melhor.total) : ''} />
          </div>

          <Card titulo="Delivery mês a mês, por canal" ico="▥">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={c.mes} barCategoryGap="20%">
                <CartesianGrid vertical={false} stroke={COR_GRADE} />
                <XAxis dataKey="mes" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={kR} fontSize={11} width={70} tickLine={false} axisLine={false} />
                <Tooltip {...tooltipStyle} cursor={{ fill: 'rgba(142,91,214,.06)' }} formatter={(v) => R0(v)} />
                <Legend iconType="circle" />
                {c.lista.map((k, i) => <Bar key={k} dataKey={k} stackId="a" fill={cor(k)} radius={i === c.lista.length - 1 ? [8, 8, 0, 0] : 0} />)}
              </BarChart>
            </ResponsiveContainer>
          </Card>

          <Card titulo="Semana a semana" ico="↗">
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={c.sem}>
                <CartesianGrid vertical={false} stroke={COR_GRADE} />
                <XAxis dataKey="rot" fontSize={11} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
                <YAxis yAxisId="v" tickFormatter={kR} fontSize={11} width={70} tickLine={false} axisLine={false} />
                <YAxis yAxisId="p" orientation="right" fontSize={11} width={40} tickLine={false} axisLine={false} />
                <Tooltip {...tooltipStyle} labelFormatter={(s) => 'semana de ' + s}
                  formatter={(v, n) => (n === 'Pedidos' ? N(v) : R0(v))} />
                <Legend iconType="circle" />
                <Line yAxisId="v" type="monotone" dataKey="valor" name="Valor" stroke="#e8743b" strokeWidth={2.5} dot={false} />
                <Line yAxisId="p" type="monotone" dataKey="pedidos" name="Pedidos" stroke="#8e5bd6" strokeWidth={1.5} dot={false} strokeDasharray="4 3" />
              </LineChart>
            </ResponsiveContainer>
          </Card>

          <div className="grade2">
            <Card titulo="Média por dia da semana" ico="◑">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={c.dsem} barCategoryGap="22%">
                  <CartesianGrid vertical={false} stroke={COR_GRADE} />
                  <XAxis dataKey="dia" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={kR} fontSize={11} width={70} tickLine={false} axisLine={false} />
                  <Tooltip {...tooltipStyle} formatter={(v, n, p) => [R0(v) + ' · ' + N(Math.round(p.payload.pedidos)) + ' pedidos', 'média']} />
                  <Bar dataKey="valor" fill="#e8743b" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
            <Card titulo="Por canal no ano" ico="◐">
              <Tabela colunas={[
                { k: 'canal', t: 'Canal', f: (v) => <><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 9, background: cor(v), marginRight: 6 }} />{v}</> },
                { k: 'valor', t: 'Valor', num: true, f: R0 },
                { k: 'pct', t: '% do delivery', num: true, f: P },
              ]} linhas={c.porCanal} />
            </Card>
          </div>

          <Card titulo="Mês a mês" ico="☰">
            <Tabela colunas={[
              { k: 'mes', t: 'Mês' },
              { k: 'pedidos', t: 'Pedidos', num: true, f: N },
              { k: 'total', t: 'Delivery', num: true, f: R0 },
              ...c.lista.map((k) => ({ k, t: k, num: true, f: R0 })),
              { k: 'ticket', t: 'Ticket', num: true, f: R },
              { k: 'pct', t: '% do faturamento', num: true, f: P },
              { k: 'var', t: 'vs mês anterior', num: true, f: (v) => (v == null ? '—' : <span style={{ color: v >= 0 ? '#3d8f5f' : '#c0392b' }}>{(v >= 0 ? '+' : '') + P(v)}</span>) },
            ]} linhas={c.mes} />
          </Card>
        </>)}
      </Estado>
    </>
  )
}
