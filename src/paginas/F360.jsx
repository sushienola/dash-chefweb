import { useMemo } from 'react'
import { rpcAll, R0, N, P, br, brCurto, diaSemana, soma } from '../lib'
import { useDados, Card, Tabela, Aviso } from '../ui'

// Compara a venda da TOTVS com o que o F360 registrou (cartões, PIX, iFood, dinheiro)
export default function F360Comparativo({ loja, ini, fim }) {
  const st = useDados(async () => {
    const a = { p_loja: loja, p_ini: ini, p_fim: fim }
    const [f, t] = await Promise.all([rpcAll('f360_vendas_dia', a), rpcAll('resumo_dia', a)])
    return { f, t }
  }, [loja, ini, fim])

  const c = useMemo(() => {
    if (!st.dados) return null
    const { f, t } = st.dados
    const dias = [...new Set([...f.map((r) => r.dia), ...t.map((r) => r.dia)])].sort()
    const porDia = dias.map((d) => {
      const totvs = soma(t.filter((r) => r.dia === d), 'valor_total')
      const fd = f.filter((r) => r.dia === d)
      const f360 = soma(fd, 'bruto')
      return { chave: d, totvs, f360, dif: f360 - totvs, pct: totvs ? (f360 - totvs) / totvs : null, liquido: soma(fd, 'liquido') }
    })
    const mp = new Map()
    f.forEach((r) => {
      const k = r.meio + ' · ' + r.adquirente
      const o = mp.get(k) || { chave: k, meio: r.meio, adquirente: r.adquirente, qtd: 0, bruto: 0, liquido: 0 }
      o.qtd += Number(r.qtd); o.bruto += Number(r.bruto); o.liquido += Number(r.liquido)
      mp.set(k, o)
    })
    const meios = [...mp.values()].map((o) => ({ ...o, taxa: o.bruto - o.liquido, ptaxa: o.bruto ? (o.bruto - o.liquido) / o.bruto : null })).sort((a, b) => b.bruto - a.bruto)
    const tot = { totvs: soma(porDia, 'totvs'), f360: soma(porDia, 'f360'), liquido: soma(porDia, 'liquido') }
    return { porDia, meios, tot, temF: f.length > 0 }
  }, [st.dados])

  if (st.erro) return <Card titulo="TOTVS × F360" ico="⇄"><Aviso tipo="erro">Não consegui ler o F360: {String(st.erro)}</Aviso></Card>
  if (!c) return <Card titulo="TOTVS × F360" ico="⇄"><p className="muted">Carregando F360…</p></Card>
  if (!c.temF) return <Card titulo="TOTVS × F360" ico="⇄"><p className="muted">Sem dados do F360 nesse período ainda (a carga do ano está rodando, um mês a cada 10 minutos).</p></Card>

  const corDif = (v, l) => {
    const p = Math.abs(l.pct ?? 0)
    const cor = p <= 0.03 ? '#3d8f5f' : p <= 0.1 ? '#b8860b' : '#c94a3d'
    return <b style={{ color: cor, fontWeight: 600 }}>{R0(v)}</b>
  }
  return (
    <>
      <Card titulo="TOTVS × F360 por dia" ico="⇄" extra={<span className="tag">{br(ini)} – {br(fim)}</span>}>
        <p className="muted" style={{ margin: '0 0 10px' }}>
          TOTVS {R0(c.tot.totvs)} · F360 {R0(c.tot.f360)} ({P(c.tot.totvs ? (c.tot.f360 - c.tot.totvs) / c.tot.totvs : null)}) · líquido que cai na conta {R0(c.tot.liquido)}.
          Verde = bate (até 3%), amarelo = até 10%, vermelho = mais que 10%.
        </p>
        <Tabela ordemInicial={{ k: 'chave', asc: false }} colunas={[
          { k: 'chave', t: 'Dia', f: (v) => brCurto(v) + ' ' + diaSemana(v) },
          { k: 'totvs', t: 'Venda TOTVS', num: true, f: R0 },
          { k: 'f360', t: 'F360 (bruto)', num: true, f: R0 },
          { k: 'dif', t: 'Diferença', num: true, f: corDif },
          { k: 'pct', t: '%', num: true, f: P },
          { k: 'liquido', t: 'Líquido', num: true, f: R0 },
        ]} linhas={c.porDia} rodape={{ chave: 'Total', totvs: R0(c.tot.totvs), f360: R0(c.tot.f360), dif: R0(c.tot.f360 - c.tot.totvs), liquido: R0(c.tot.liquido) }} />
      </Card>
      <Card titulo="F360 por meio de pagamento" ico="▭">
        <Tabela colunas={[
          { k: 'meio', t: 'Meio' },
          { k: 'adquirente', t: 'Adquirente / app' },
          { k: 'qtd', t: 'Qtd', num: true, f: N },
          { k: 'bruto', t: 'Bruto', num: true, f: R0 },
          { k: 'taxa', t: 'Taxa', num: true, f: R0 },
          { k: 'ptaxa', t: '% taxa', num: true, f: P },
          { k: 'liquido', t: 'Líquido', num: true, f: R0 },
        ]} linhas={c.meios} />
      </Card>
    </>
  )
}
