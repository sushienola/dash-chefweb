import { useMemo, useState } from 'react'
import { N2, br, brCurto, addDays } from '../lib'
import { Card, Tabela, Aviso } from '../ui'

// ─────────────────────────────────────────────────────────────
// Conta por setor:
//   contagem início + requisição = total − venda = deveria ter  →  comparado com a contagem final
// Setores que contam: Sushi bar, Preparo (setor "Delivery" do forms), Copa, Estoque de bebidas
// e Estoque dos freezers (planilha de saldo inicial / entrada / saída).
// ─────────────────────────────────────────────────────────────

const SETORES = [
  { id: 'SUSHI BAR', nome: 'Sushi bar', form: ['SUSHI BAR'], grupo: 'Proteína', req: ['SUSHI BAR'], temFinal: true,
    venda: (p) => p && p.canal === 'Loja' && p.setor === 'Sushi bar', obsVenda: 'pratos do salão que saem pelo sushi bar' },
  { id: 'PREPARO', nome: 'Preparo', form: ['DELIVERY'], grupo: 'Proteína', req: ['PREPARO', 'DELIVERY'], temFinal: true,
    venda: (p) => p && p.canal !== 'Loja', obsVenda: 'pedidos de delivery (iFood, Rappi, site)' },
  { id: 'COPA', nome: 'Copa', form: ['BEBIDAS COPA', 'BEBIDAS'], grupo: 'Bebida', req: ['COPA'], temFinal: true,
    venda: () => true, obsVenda: 'todas as bebidas vendidas' },
  { id: 'BEBEST', nome: 'Estoque de bebidas', form: ['BEBIDAS ESTOQUE'], grupo: 'Bebida', reqSai: ['COPA'], temFinal: false,
    venda: () => false },
  { id: 'FREEZERS', nome: 'Estoque (freezers)' },
]

const fmt = (v, u) => (v == null || !isFinite(v) ? '—' : N2(v) + (u ? ' ' + u : ''))
const ehTipo = (t, re) => re.test(String(t || '').trim())

// "Final do dia" enviado de madrugada (antes das 6h) é o fechamento do dia anterior
export function dataReal(r) {
  if (r.turno === 'Final do dia' && String(r.hora || '') < '06:00') return addDays(r.data, -1)
  return r.data
}

// último envio de cada dia + setor + turno
function ultimo(rows) {
  const g = {}
  for (const r of rows) {
    const k = r._dia + '|' + r.setor + '|' + r.turno
    const e = (r.responsavel || '') + '|' + (r.hora || '')
    ;((g[k] ||= {})[e] ||= []).push(r)
  }
  const out = []
  for (const envios of Object.values(g)) {
    const lista = Object.values(envios).sort((a, b) => Math.max(...b.map((x) => x.id)) - Math.max(...a.map((x) => x.id)))
    out.push(...lista[0])
  }
  return out
}

export function calcularSetores({ insumos, mapa, cont, mov, req, vendas, ranking }, dia) {
  const amanha = addDays(dia, 1)
  const ins = Object.fromEntries(insumos.map((i) => [i.insumo, i]))
  const mp = { contagem: {}, requisicao: {}, venda: {} }
  for (const m of mapa) if (mp[m.origem]) (mp[m.origem][m.chave] ||= []).push(m)
  // requisição: liga pelo nome do item, qualquer que seja o setor que pediu
  const reqItem = {}
  for (const [k, ms] of Object.entries(mp.requisicao)) reqItem[k.split('|').slice(1).join('|').trim().toUpperCase()] ||= ms
  const prod = Object.fromEntries((ranking || []).map((p) => [String(p.codigo), p]))

  const todas = ultimo(cont.map((r) => ({ ...r, _dia: dataReal(r) })))
  const gramas = []
  // converte o que foi digitado: item pesado com número ≥ 30 foi digitado em gramas
  const qtdIns = (r, m) => {
    const q = Number(r.qtd) || 0
    const i = ins[m.insumo]
    if (i && i.unidade === 'kg' && q >= 30) { gramas.push(r); return q / 1000 }
    return q * m.fator
  }
  const qtdLivre = (r) => {
    const q = Number(r.qtd) || 0
    if (q >= 30 && /^(KG|UN|PCT)$/i.test(r.unidade || '') && r._grupo === 'Proteína') { gramas.push(r); return { q: q / 1000, u: 'kg' } }
    return { q, u: String(r.unidade || '').toLowerCase() }
  }

  const resultado = {}
  for (const S of SETORES) {
    if (S.id === 'FREEZERS') { resultado[S.id] = freezers(mov, dia, amanha); continue }
    const rowsS = todas.filter((r) => S.form.includes(r.setor))
    const ini = rowsS.filter((r) => r._dia === dia && r.turno === 'Início do dia')
    const fimFinal = S.temFinal ? rowsS.filter((r) => r._dia === dia && r.turno === 'Final do dia') : []
    const iniAmanha = rowsS.filter((r) => r._dia === amanha && r.turno === 'Início do dia')
    const fimRows = fimFinal.length ? fimFinal : iniAmanha
    const fimFonte = fimFinal.length ? 'final do dia' : iniAmanha.length ? 'início de ' + brCurto(amanha) : ''

    const L = {}
    const linha = (k, nome, un, ligado) => (L[k] ||= { chave: k, item: nome, un, ligado, ini: null, fim: null, req: 0, venda: 0, det: [] })
    const somaCont = (rows, campo) => {
      for (const r of rows) {
        const ms = mp.contagem[(r.setor === 'BEBIDAS' ? 'BEBIDAS COPA' : r.setor) + '|' + r.produto] || []
        const ok = ms.filter((m) => ins[m.insumo] && ins[m.insumo].grupo === S.grupo)
        if (ok.length) {
          for (const m of ok) { const x = linha(m.insumo, m.insumo, ins[m.insumo].unidade, true); x[campo] = (x[campo] || 0) + qtdIns(r, m) }
        } else {
          const { q, u } = qtdLivre({ ...r, _grupo: S.grupo })
          const x = linha('#' + r.produto, r.produto, u, false); x[campo] = (x[campo] || 0) + q
        }
      }
    }
    somaCont(ini, 'ini')
    somaCont(fimRows, 'fim')

    // requisições
    const reqDia = req.filter((r) => r.data === dia)
    const somaReq = (setores, sinal) => {
      for (const r of reqDia.filter((x) => setores.includes(String(x.setor || '').toUpperCase()))) {
        for (const m of reqItem[String(r.item || '').trim().toUpperCase()] || []) {
          const i = ins[m.insumo]; if (!i || i.grupo !== S.grupo) continue
          const x = linha(m.insumo, m.insumo, i.unidade, true)
          x.req += sinal * (Number(r.qtd) || 0) * m.fator
          x.det.push({ tipo: sinal > 0 ? 'Requisição' : 'Requisição (saiu para a copa)', nome: r.item + (r.pedido ? ' · pedido ' + r.pedido : ''), qtd: Number(r.qtd), uso: sinal * (Number(r.qtd) || 0) * m.fator })
        }
      }
    }
    if (S.req) somaReq(S.req, 1)
    if (S.reqSai) somaReq(S.reqSai, -1)

    // vendas
    for (const v of vendas) {
      const p = prod[String(v.codigo)]
      if (!S.venda(p)) continue
      for (const m of mp.venda[String(v.codigo)] || []) {
        const i = ins[m.insumo]; if (!i || i.grupo !== S.grupo) continue
        const x = linha(m.insumo, m.insumo, i.unidade, true)
        const uso = (Number(v.qtd) || 0) * m.fator
        x.venda += uso
        x.det.push({ tipo: 'Venda', nome: v.produto, qtd: Number(v.qtd), uso })
      }
    }

    const linhas = Object.values(L).map((x) => {
      const i = ins[x.item]
      const total = x.ini == null && !x.req ? null : (x.ini || 0) + x.req
      const deveria = total == null ? null : total - (x.ligado ? x.venda : 0)
      const dif = x.fim == null || deveria == null || x.ini == null ? null : x.fim - deveria
      const base = Math.max(Math.abs(total || 0), x.venda, x.un === 'kg' ? 0.5 : 2)
      const tol = i ? i.tolerancia : 0.1
      const fora = dif != null && x.ligado && Math.abs(dif) > tol * base
      let sit = 'ok'
      if (x.ini == null && x.fim == null) sit = 'não contado'
      else if (x.ini == null) sit = 'sem contagem no início'
      else if (x.fim == null) sit = 'sem contagem final'
      else if (!x.ligado) sit = 'sem ficha'
      else if (fora) sit = dif < 0 ? 'faltou' : 'sobrou'
      return { ...x, total, deveria, dif, fora, sit }
    }).sort((a, b) => (b.ligado - a.ligado) || (Number(b.fora) - Number(a.fora)) || a.item.localeCompare(b.item))

    const quem = (rows) => [...new Set(rows.map((r) => (r.responsavel || '').trim()).filter(Boolean))].join(', ')
    const hora = (rows) => rows.map((r) => r.hora).filter(Boolean).sort()[0] || ''
    resultado[S.id] = {
      linhas, fimFonte, nReq: reqDia.filter((x) => (S.req || S.reqSai || []).includes(String(x.setor || '').toUpperCase())).length,
      contIni: ini.length ? quem(ini) + ' · ' + hora(ini) + ' (' + brCurto(dia) + ')' : '',
      contFim: fimRows.length ? quem(fimRows) + ' · ' + hora(fimRows) + ' (' + (fimFinal.length ? 'fechamento de ' + brCurto(dia) : 'início de ' + brCurto(amanha)) + ')' : '',
    }
  }
  return { setores: resultado, gramas: [...new Map(gramas.filter((r) => r._dia === dia || r._dia === amanha).map((r) => [r.id, r])).values()] }
}

// planilha dos freezers: saldo inicial + entradas − saídas = deveria ter → saldo inicial do dia seguinte
function freezers(mov, dia, amanha) {
  const L = {}
  const linha = (p) => (L[p] ||= { chave: p, item: p, un: '', ligado: true, ini: null, fim: null, req: 0, venda: 0, det: [] })
  for (const r of mov) {
    const p = String(r.produto || '').trim(); if (!p) continue
    const q = Number(r.qtd) || 0
    if (r.data === dia && ehTipo(r.tipo, /^SALDO/i)) { const x = linha(p); x.ini = (x.ini || 0) + q }
    else if (r.data === amanha && ehTipo(r.tipo, /^SALDO/i)) { const x = linha(p); x.fim = (x.fim || 0) + q }
    else if (r.data === dia && ehTipo(r.tipo, /^ENTRADA/i)) { const x = linha(p); x.req += q; x.det.push({ tipo: 'Entrada', nome: (r.local || '') + ' · ' + (r.responsavel || ''), qtd: q, uso: q }) }
    else if (r.data === dia && ehTipo(r.tipo, /^SA[IÍ]DA/i)) { const x = linha(p); x.venda += q; x.det.push({ tipo: 'Saída', nome: (r.local || '') + ' · ' + (r.responsavel || ''), qtd: q, uso: q }) }
  }
  const linhas = Object.values(L).map((x) => {
    const total = x.ini == null && !x.req ? null : (x.ini || 0) + x.req
    const deveria = total == null ? null : total - x.venda
    const dif = x.fim == null || deveria == null || x.ini == null ? null : x.fim - deveria
    const fora = dif != null && Math.abs(dif) > Math.max(0.1 * Math.abs(total || 0), 0.5)
    const sit = x.ini == null ? 'sem saldo inicial' : x.fim == null ? 'sem saldo no dia seguinte' : fora ? (dif < 0 ? 'faltou' : 'sobrou') : 'ok'
    return { ...x, total, deveria, dif, fora, sit }
  }).sort((a, b) => (Number(b.fora) - Number(a.fora)) || a.item.localeCompare(b.item))
  return { linhas, fimFonte: 'saldo inicial de ' + brCurto(amanha), contIni: '', contFim: '', freezer: true }
}

const corSit = (s) => (s === 'ok' ? 'tag verde' : s === 'faltou' || s === 'sobrou' ? 'tag laranja' : 'tag')

export function PorSetor({ calc, dia }) {
  const [setor, setSetor] = useState('SUSHI BAR')
  const [sel, setSel] = useState(null)
  const [so, setSo] = useState(false)
  const S = SETORES.find((s) => s.id === setor)
  const r = calc.setores[setor]
  const linhas = useMemo(() => r.linhas.filter((l) => !so || l.fora), [r, so])
  const s = r.linhas.find((l) => l.chave === sel)
  const fz = !!r.freezer
  const bebEst = setor === 'BEBEST'
  const sinal = (v, l, p) => (v ? p + ' ' + fmt(Math.abs(v), l.un) : '')
  const colunas = [
    { k: 'item', t: fz ? 'Produto' : 'Item', f: (v, l) => <span>{v}{!l.ligado && <span className="muted pequeno"> (sem ficha)</span>}</span> },
    { k: 'ini', t: fz ? 'Saldo inicial' : 'Contagem início', num: true, f: (v, l) => fmt(v, l.un) },
    { k: 'req', t: fz ? 'Entradas' : bebEst ? 'Saiu p/ copa' : 'Requisição', num: true, f: (v, l) => sinal(v, l, v < 0 ? '−' : '+') },
    { k: 'total', t: 'Total', num: true, f: (v, l) => fmt(v, l.un) },
    { k: 'venda', t: fz ? 'Saídas' : 'Venda', num: true, f: (v, l) => (l.ligado || fz ? sinal(v, l, '−') : '') },
    { k: 'deveria', t: 'Deveria ter', num: true, f: (v, l) => fmt(v, l.un) },
    { k: 'fim', t: fz ? 'Saldo dia seguinte' : 'Contagem final', num: true, f: (v, l) => fmt(v, l.un) },
    { k: 'dif', t: 'Diferença', num: true, f: (v, l) => (v == null ? '—' : <b style={{ color: l.fora ? 'var(--verm)' : undefined }}>{v > 0 ? '+' : ''}{fmt(v, l.un)}</b>) },
    { k: 'sit', t: '', f: (v) => <span className={corSit(v)}>{v}</span> },
  ]
  return (
    <>
      <div className="barra-filtros">
        {SETORES.map((x) => <button key={x.id} className={'chip ' + (setor === x.id ? 'on' : '')} onClick={() => { setSetor(x.id); setSel(null) }}>{x.nome}</button>)}
        <label className="pequeno"><input type="checkbox" checked={so} onChange={(e) => setSo(e.target.checked)} /> só diferenças fora do limite</label>
      </div>
      <Card titulo={S.nome + ' · ' + br(dia)} extra={<span className="muted pequeno">
        {fz ? 'planilha dos freezers' : <>início: {r.contIni || <span className="tag laranja">não contado</span>} · final: {r.contFim || <span className="tag laranja">não contado</span>}</>}
      </span>}>
        <Tabela colunas={colunas} linhas={linhas} max={500} onClick={(l) => setSel(l.chave === sel ? null : l.chave)} selecionado={sel} />
        <Aviso>
          {fz && 'Saldo inicial + entradas − saídas = deveria ter; compara com o saldo inicial do dia seguinte.'}
          {!fz && 'Contagem início + requisição − venda = deveria ter. Diferença negativa = sumiu mais do que vendeu. '}
          {!fz && !bebEst && 'Venda: ' + S.obsVenda + '. '}
          {bebEst && 'O estoque de bebidas só conta de manhã: a contagem final é o início do dia seguinte. Entrega de fornecedor aparece como sobra. '}
          {!fz && 'Contagem final enviada de madrugada conta como fechamento do dia anterior. Número ≥ 30 em item pesado foi digitado em gramas e é convertido para kg. '}
          Clique numa linha para ver as requisições e vendas.
        </Aviso>
      </Card>
      {s && !!s.det.length && (
        <Card titulo={s.item + ': o que entrou e saiu'}>
          <Tabela ordemInicial={{ k: 'uso', asc: false }} colunas={[
            { k: 'tipo', t: '' }, { k: 'nome', t: 'Item' }, { k: 'qtd', t: 'Qtd', num: true, f: N2 }, { k: 'uso', t: 'Conta (' + (s.un || 'un') + ')', num: true, f: N2 },
          ]} linhas={s.det.map((v, i) => ({ ...v, chave: i }))} />
        </Card>
      )}
    </>
  )
}
