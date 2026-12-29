import { useMemo, useState } from 'react'
import { sb, selectAll, rpcAll, N2, br, brCurto, diaSemana, addDays, iso } from '../lib'
import { useDados, Estado, Card, Tabela, Kpi, Aviso, Abas } from '../ui'
import SEED from './estoque_seed.json'
import { PorSetor, calcularSetores, dataReal } from './PorSetor'

// ─────────────────────────────────────────────────────────────
// Controle de estoque por turno
//   esperado no fim do dia = contagem do início + pego no estoque (saídas dos freezers + requisições) − vendas pelas fichas
//   diferença = contagem do fim − esperado
// Proteínas: conta da praça (sushi bar, cozinha, delivery).
// Bebidas: copa + estoque de bebidas juntos (o que passa de um para o outro se cancela).
// ─────────────────────────────────────────────────────────────

const TURNOS = ['Início do dia', 'Troca de turno', 'Final do dia']
const PRACA = ['SUSHI BAR', 'COZINHA', 'DELIVERY']
const ESPERADO = {
  'SUSHI BAR': TURNOS, COZINHA: TURNOS, DELIVERY: TURNOS,
  'BEBIDAS COPA': ['Início do dia'], 'BEBIDAS ESTOQUE': ['Início do dia'],
}
const setorBase = (s) => (s === 'BEBIDAS' ? 'BEBIDAS COPA' : s)
const ehSaida = (t) => /^SA[IÍ]DA/i.test(String(t || '').trim())
const hojeIso = () => iso(new Date())
const fmtQ = (v, u) => (v == null || !isFinite(v) ? '—' : N2(v) + (u ? ' ' + u : ''))

async function garantirMapa() {
  const { count } = await sb.from('est_insumos').select('insumo', { count: 'exact', head: true })
  if (count) return
  await sb.from('est_insumos').upsert(SEED.insumos)
  for (let i = 0; i < SEED.mapa.length; i += 500) await sb.from('est_mapa').upsert(SEED.mapa.slice(i, i + 500))
}

export default function Controle({ loja }) {
  const [dia, setDia] = useState(() => addDays(hojeIso(), -1))
  const [aba, setAba] = useState('setor')
  const [grupo, setGrupo] = useState('Proteína')
  const [versao, setVersao] = useState(0)

  const st = useDados(async () => {
    await garantirMapa()
    const ini = addDays(dia, -1), fim = addDays(dia, 1)
    const entre = (q, col = 'data') => q.eq('loja', loja).gte(col, ini).lte(col, fim)
    const [insumos, mapa, cont, mov, req, sync, vendas, ranking] = await Promise.all([
      selectAll('est_insumos', (q) => q.order('ordem')),
      selectAll('est_mapa'),
      selectAll('est_contagens', (q) => entre(q)),
      selectAll('est_movimentos', (q) => entre(q)),
      selectAll('est_requisicoes', (q) => entre(q)),
      selectAll('est_sync'),
      rpcAll('est_vendas_dia', { p_loja: loja, p_ini: dia, p_fim: dia }),
      rpcAll('itens_ranking', { p_loja: loja, p_ini: dia, p_fim: dia }),
    ])
    return { insumos, mapa, cont, mov, req, sync, vendas, ranking }
  }, [loja, dia, versao])

  const calc = useMemo(() => (st.dados ? calcular({ ...st.dados, cont: st.dados.cont.map((r) => ({ ...r, data: dataReal(r) })) }, dia) : null), [st.dados, dia])
  const calcS = useMemo(() => (st.dados ? calcularSetores(st.dados, dia) : null), [st.dados, dia])

  return (
    <>
      <div className="barra-filtros">
        <label>Dia
          <input type="date" value={dia} max={hojeIso()} onChange={(e) => e.target.value && setDia(e.target.value)} />
        </label>
        <button className="chip" onClick={() => setDia(addDays(dia, -1))}>← dia anterior</button>
        <button className="chip" onClick={() => setDia(addDays(dia, 1))}>dia seguinte →</button>
        <span className="muted pequeno">{diaSemana(dia)}, {br(dia)}</span>
      </div>
      <Estado st={st}>
        {calc && (
          <>
            <Sincronia sync={st.dados.sync} />
            <div className="kpis">
              <Kpi titulo="Contagens que faltaram" valor={calc.faltas.length} sub={calc.faltas.length ? 'setor e turno sem contagem' : 'tudo contado'} />
              <Kpi titulo="Itens não contados" valor={calc.naoContados.length} sub="dentro das contagens feitas" />
              <Kpi titulo="Diferenças fora do limite" valor={calc.alertas.length} sub={calc.alertas.slice(0, 3).map((a) => a.insumo).join(', ')} />
              <Kpi titulo="Pego no estoque" valor={calc.nMov + calc.nReq} sub={calc.nMov + ' saídas da planilha · ' + calc.nReq + ' itens de requisição'} />
            </div>
            <Abas ativa={aba} onChange={setAba} abas={[
              { id: 'setor', nome: 'Conta por setor' },
              { id: 'alertas', nome: 'Alertas' },
              { id: 'conta', nome: 'Conta do dia' },
              { id: 'contagens', nome: 'Contagens' },
              { id: 'pego', nome: 'Pego no estoque' },
              { id: 'ajustes', nome: 'Ajustes' },
            ]} />
            {aba === 'setor' && calcS && <PorSetor calc={calcS} dia={dia} />}
            {aba === 'alertas' && <Alertas calc={calc} irConta={() => setAba('conta')} />}
            {aba === 'conta' && <Conta calc={calc} grupo={grupo} setGrupo={setGrupo} />}
            {aba === 'contagens' && <Contagens calc={calc} />}
            {aba === 'pego' && <Pego calc={calc} />}
            {aba === 'ajustes' && <Ajustes dados={st.dados} recarregar={() => setVersao((v) => v + 1)} />}
          </>
        )}
      </Estado>
    </>
  )
}

function Sincronia({ sync }) {
  const s = Object.fromEntries((sync || []).map((x) => [x.fonte, x]))
  const txt = (f, nome) => {
    const x = s[f]
    if (!x) return nome + ': ainda não recebido'
    const min = Math.max(0, Math.round((Date.now() - new Date(x.ultimo)) / 60000))
    return nome + ': há ' + (min < 60 ? min + ' min' : Math.round(min / 60) + ' h')
  }
  return (
    <Aviso>
      Atualização automática a cada 10 min · {txt('contagens', 'contagens')} · {txt('movimentos', 'planilha dos freezers')} · {txt('requisicoes', 'requisições')}
    </Aviso>
  )
}

// ─────────────────────────── cálculo ───────────────────────────
// Mantém só o último envio de cada dia + setor + turno (o formulário às vezes é enviado duas vezes)
function ultimoEnvio(cont) {
  const grupos = {}
  for (const r of cont) {
    const k = r.data + '|' + setorBase(r.setor) + '|' + r.turno
    const envio = (r.responsavel || '') + '|' + (r.hora || '')
    const g = (grupos[k] ||= {})
    const e = (g[envio] ||= { maxId: 0, rows: [] })
    e.rows.push(r); e.maxId = Math.max(e.maxId, r.id)
  }
  const out = [], repetidos = []
  for (const [k, g] of Object.entries(grupos)) {
    const envios = Object.values(g).sort((a, b) => b.maxId - a.maxId)
    out.push(...envios[0].rows)
    if (envios.length > 1) repetidos.push({ chave: k, envios: envios.length })
  }
  return { cont: out, repetidos }
}

function calcular({ insumos, mapa, cont: contBruto, mov, req, vendas }, dia) {
  const { cont, repetidos } = ultimoEnvio(contBruto)
  const gramas = []
  const amanha = addDays(dia, 1)
  const ins = Object.fromEntries(insumos.map((i) => [i.insumo, i]))
  const mp = { contagem: {}, movimento: {}, requisicao: {}, venda: {} }
  for (const m of mapa) (mp[m.origem][m.chave] ||= []).push(m)

  // Item em kg com número grande (≥ 30) foi digitado em gramas: divide por 1000
  const qtdKg = (r, m) => {
    const q = Number(r.qtd) || 0
    const i = ins[m.insumo]
    if (i && i.unidade === 'kg' && q >= 30) { gramas.push(r); return q / 1000 }
    return q
  }
  const linha = () => ({ ini: null, iniN: 0, fim: null, fimN: 0, fimFonte: '', saida: 0, req: 0, venda: 0, troca: null })
  const L = Object.fromEntries(insumos.map((i) => [i.insumo, linha()]))
  const somaCont = (rows, campo, campoN) => {
    for (const r of rows) {
      const k = setorBase(r.setor) + '|' + r.produto
      for (const m of mp.contagem[k] || []) {
        const i = ins[m.insumo]; if (!i) continue
        if (i.grupo === 'Proteína' && !PRACA.includes(setorBase(r.setor))) continue
        const x = L[m.insumo]
        x[campo] = (x[campo] || 0) + qtdKg(r, m) * m.fator
        x[campoN] += 1
      }
    }
  }
  const doDia = cont.filter((r) => r.data === dia)
  somaCont(doDia.filter((r) => r.turno === 'Início do dia'), 'ini', 'iniN')
  const fimHoje = doDia.filter((r) => r.turno === 'Final do dia')
  const iniAmanha = cont.filter((r) => r.data === amanha && r.turno === 'Início do dia')
  // fim do dia: contagem "Final do dia"; se o insumo não foi contado no fim, usa o início do dia seguinte
  const tmp = Object.fromEntries(insumos.map((i) => [i.insumo, { a: linha(), b: linha() }]))
  for (const [rows, chave] of [[fimHoje, 'a'], [iniAmanha, 'b']]) {
    for (const r of rows) {
      for (const m of mp.contagem[setorBase(r.setor) + '|' + r.produto] || []) {
        const i = ins[m.insumo]; if (!i) continue
        if (i.grupo === 'Proteína' && !PRACA.includes(setorBase(r.setor))) continue
        const t = tmp[m.insumo][chave]; t.fim = (t.fim || 0) + qtdKg(r, m) * m.fator; t.fimN += 1
      }
    }
  }
  for (const k of Object.keys(L)) {
    const { a, b } = tmp[k]
    if (a.fimN) { L[k].fim = a.fim; L[k].fimN = a.fimN; L[k].fimFonte = 'final do dia' }
    else if (b.fimN) { L[k].fim = b.fim; L[k].fimN = b.fimN; L[k].fimFonte = 'início de ' + brCurto(amanha) }
  }
  // pego no estoque
  const movDia = mov.filter((r) => r.data === dia && ehSaida(r.tipo))
  const semMapaMov = new Set()
  for (const r of movDia) {
    const ms = mp.movimento[String(r.produto).trim()]
    if (!ms) { semMapaMov.add(r.produto); continue }
    for (const m of ms) if (L[m.insumo]) L[m.insumo].saida += (Number(r.qtd) || 0) * m.fator
  }
  const reqDia = req.filter((r) => r.data === dia)
  for (const r of reqDia) {
    for (const m of mp.requisicao[r.setor + '|' + r.item] || []) {
      const i = ins[m.insumo]
      if (!i || !L[m.insumo]) continue
      if (i.grupo === 'Bebida') continue // copa + estoque são contados juntos: requisição da copa é só mudança de lugar
      L[m.insumo].req += (Number(r.qtd) || 0) * m.fator
    }
  }
  // vendas pelas fichas
  const vendasPorInsumo = {}
  for (const v of vendas) {
    for (const m of mp.venda[String(v.codigo)] || []) {
      if (!L[m.insumo]) continue
      L[m.insumo].venda += (Number(v.qtd) || 0) * m.fator
      ;(vendasPorInsumo[m.insumo] ||= []).push({ produto: v.produto, qtd: Number(v.qtd), uso: Number(v.qtd) * m.fator })
    }
  }
  const linhas = insumos.map((i) => {
    const x = L[i.insumo]
    const tem = x.iniN > 0 && x.fimN > 0
    const esperado = tem ? x.ini + x.saida + x.req - x.venda : null
    const dif = tem ? x.fim - esperado : null
    const base = Math.max(Math.abs(x.ini || 0) + x.saida + x.req, x.venda, i.unidade === 'kg' ? 0.5 : 2)
    const fora = tem && Math.abs(dif) > i.tolerancia * base
    const mov = x.saida + x.req + x.venda
    return {
      chave: i.insumo, insumo: i.insumo, grupo: i.grupo, un: i.unidade, ...x, esperado, dif, pct: tem ? dif / base : null, fora,
      situacao: !x.iniN && !x.fimN && !mov ? 'sem movimento' : !x.iniN ? 'sem contagem no início' : !x.fimN ? 'sem contagem no fim' : fora ? (dif < 0 ? 'faltou' : 'sobrou') : 'ok',
      vendasDet: vendasPorInsumo[i.insumo] || [],
    }
  })
  // contagens esperadas e itens não contados
  const faltas = [], porSetorTurno = [], naoContados = []
  for (const [setor, turnos] of Object.entries(ESPERADO)) {
    for (const turno of turnos) {
      const rows = doDia.filter((r) => setorBase(r.setor) === setor && r.turno === turno)
      const quem = [...new Set(rows.map((r) => r.responsavel).filter(Boolean))].join(', ')
      const hora = rows.map((r) => r.hora).filter(Boolean).sort()[0] || ''
      const cad = SEED.cadastro.filter((c) => c.setor === setor)
      const feitos = new Set(rows.map((r) => r.produto))
      const faltam = rows.length ? cad.filter((c) => !feitos.has(c.produto)) : []
      const rep = repetidos.some((x) => x.chave === dia + '|' + setor + '|' + turno)
      porSetorTurno.push({ chave: setor + turno, setor, turno, contados: rows.length, quem: quem + (rep ? ' (enviado mais de uma vez: vale o último)' : ''), hora, faltam: faltam.length, total: cad.length })
      if (!rows.length) faltas.push({ chave: setor + turno, setor, turno })
      for (const c of faltam) naoContados.push({ chave: setor + turno + c.produto, setor, turno, grupo: c.grupo, produto: c.produto, unidade: c.unidade })
    }
  }
  const alertas = linhas.filter((l) => l.fora).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
  const movLinhas = [
    ...movDia.map((r) => ({ chave: 'm' + r.id, fonte: 'Planilha dos freezers', quem: r.responsavel, local: r.local, item: r.produto, qtd: Number(r.qtd),
      insumo: (mp.movimento[String(r.produto).trim()] || []).map((m) => m.insumo).join(', ') || '— sem ligação' })),
    ...reqDia.map((r) => ({ chave: 'r' + r.id, fonte: 'Requisição #' + (r.pedido || ''), quem: r.solicitante, local: r.setor, item: r.item, qtd: Number(r.qtd),
      insumo: (mp.requisicao[r.setor + '|' + r.item] || []).map((m) => m.insumo).join(', ') || '— sem ligação' })),
  ]
  return {
    linhas, alertas, faltas, porSetorTurno, naoContados, movLinhas, semMapaMov: [...semMapaMov],
    repetidos: repetidos.filter((x) => x.chave.startsWith(dia)),
    gramas: [...new Map(gramas.filter((r) => r.data === dia).map((r) => [r.id, r])).values()],
    contDia: doDia.map((r) => ({ ...r, chave: r.id })), nMov: movDia.length, nReq: reqDia.length, dia,
  }
}

// ─────────────────────────── telas ───────────────────────────
const corSit = (s) => (s === 'ok' ? 'tag verde' : s === 'faltou' || s === 'sobrou' ? 'tag laranja' : 'tag')

function Alertas({ calc, irConta }) {
  return (
    <>
      <Card titulo="Contagens do dia" extra={<span className="muted pequeno">quem contou e o que ficou de fora</span>}>
        <Tabela colunas={[
          { k: 'setor', t: 'Setor' },
          { k: 'turno', t: 'Turno' },
          { k: 'contados', t: 'Itens contados', num: true, f: (v) => (v ? v : <span className="tag laranja">não contado</span>) },
          { k: 'faltam', t: 'Itens que faltaram', num: true, f: (v, l) => (l.contados ? (v ? <span className="tag laranja">{v} de {l.total}</span> : <span className="tag verde">nenhum</span>) : '') },
          { k: 'quem', t: 'Quem contou' },
          { k: 'hora', t: 'Hora' },
        ]} linhas={calc.porSetorTurno} />
      </Card>
      <Card titulo="Diferenças fora do limite" extra={<button className="chip" onClick={irConta}>ver a conta completa →</button>}>
        {calc.alertas.length ? (
          <Tabela colunas={colConta.filter((c) => !['grupo'].includes(c.k))} linhas={calc.alertas} />
        ) : <p className="muted">Nenhuma diferença acima do limite neste dia (ou faltou contagem para fechar a conta).</p>}
      </Card>
      {!!calc.gramas.length && (
        <Card titulo="Quantidades digitadas em gramas" extra={<span className="muted pequeno">item em kg com número ≥ 30: a conta divide por 1.000</span>}>
          <Tabela colunas={[{ k: 'setor', t: 'Setor' }, { k: 'turno', t: 'Turno' }, { k: 'produto', t: 'Item' }, { k: 'unidade', t: 'Un' },
            { k: 'qtd', t: 'Digitado', num: true, f: N2 }, { k: 'kg', t: 'Considerado (kg)', num: true, f: N2 }]}
            linhas={calc.gramas.map((r) => ({ ...r, chave: r.id, kg: Number(r.qtd) / 1000 }))} />
        </Card>
      )}
      {!!calc.naoContados.length && (
        <Card titulo="Itens não contados" extra={<span className="muted pequeno">contagem feita, mas o item ficou em branco</span>}>
          <Tabela colunas={[{ k: 'setor', t: 'Setor' }, { k: 'turno', t: 'Turno' }, { k: 'grupo', t: 'Grupo' }, { k: 'produto', t: 'Item' }, { k: 'unidade', t: 'Un' }]}
            linhas={calc.naoContados} max={400} />
        </Card>
      )}
    </>
  )
}

const colConta = [
  { k: 'insumo', t: 'Insumo' },
  { k: 'grupo', t: 'Grupo' },
  { k: 'ini', t: 'Início do dia', num: true, f: (v, l) => fmtQ(v, l.un) },
  { k: 'saida', t: 'Saída dos freezers', num: true, f: (v, l) => (v ? '+ ' + fmtQ(v, l.un) : '') },
  { k: 'req', t: 'Requisições', num: true, f: (v, l) => (v ? '+ ' + fmtQ(v, l.un) : '') },
  { k: 'venda', t: 'Vendas (fichas)', num: true, f: (v, l) => (v ? '− ' + fmtQ(v, l.un) : '') },
  { k: 'esperado', t: 'Deveria sobrar', num: true, f: (v, l) => fmtQ(v, l.un) },
  { k: 'fim', t: 'Contado no fim', num: true, f: (v, l) => (v == null ? '—' : <span title={l.fimFonte}>{fmtQ(v, l.un)}</span>) },
  { k: 'dif', t: 'Diferença', num: true, f: (v, l) => (v == null ? '—' : <b style={{ color: l.fora ? 'var(--verm)' : undefined }}>{v > 0 ? '+' : ''}{fmtQ(v, l.un)}</b>) },
  { k: 'situacao', t: 'Situação', f: (v) => <span className={corSit(v)}>{v}</span> },
]

function Conta({ calc, grupo, setGrupo }) {
  const [sel, setSel] = useState(null)
  const linhas = calc.linhas.filter((l) => l.grupo === grupo && (l.situacao !== 'sem movimento'))
  const s = calc.linhas.find((l) => l.chave === sel)
  return (
    <>
      <div className="barra-filtros">
        {['Proteína', 'Bebida'].map((g) => <button key={g} className={'chip ' + (grupo === g ? 'on' : '')} onClick={() => setGrupo(g)}>{g === 'Proteína' ? 'Proteínas' : 'Bebidas'}</button>)}
      </div>
      <Card titulo={grupo === 'Proteína' ? 'Proteínas na praça (sushi bar + cozinha + delivery)' : 'Bebidas (copa + estoque de bebidas)'}>
        <Tabela colunas={colConta.filter((c) => c.k !== 'grupo' && !(grupo === 'Bebida' && (c.k === 'saida' || c.k === 'req')))} linhas={linhas} max={300}
          onClick={(l) => setSel(l.chave === sel ? null : l.chave)} selecionado={sel} />
        <Aviso>
          Deveria sobrar = início do dia + pego no estoque − vendas pelas fichas. Diferença negativa = sumiu mais do que vendeu.
          Quando o fim do dia não foi contado, usa a contagem do início do dia seguinte.
          {grupo === 'Bebida' && ' Bebidas: entrega de fornecedor no dia aparece como sobra.'}
        </Aviso>
      </Card>
      {s && (
        <Card titulo={'Vendas que usaram ' + s.insumo}>
          <Tabela ordemInicial={{ k: 'uso', asc: false }} colunas={[
            { k: 'produto', t: 'Prato vendido' }, { k: 'qtd', t: 'Vendidos', num: true, f: N2 }, { k: 'uso', t: 'Uso (' + s.un + ')', num: true, f: N2 },
          ]} linhas={s.vendasDet.map((v, i) => ({ ...v, chave: i }))} />
        </Card>
      )}
    </>
  )
}

function Contagens({ calc }) {
  const [busca, setBusca] = useState('')
  const b = busca.trim().toUpperCase()
  const rows = calc.contDia.filter((r) => !b || (r.produto + ' ' + r.setor + ' ' + r.responsavel).toUpperCase().includes(b))
  return (
    <Card titulo={'Tudo o que foi contado em ' + br(calc.dia)} extra={<input placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />}>
      <Tabela colunas={[
        { k: 'turno', t: 'Turno' }, { k: 'setor', t: 'Setor' }, { k: 'hora', t: 'Hora' }, { k: 'responsavel', t: 'Quem' },
        { k: 'grupo', t: 'Grupo' }, { k: 'produto', t: 'Item' }, { k: 'qtd', t: 'Qtd', num: true, f: (v) => N2(v) }, { k: 'unidade', t: 'Un' },
      ]} linhas={rows} max={1500} />
    </Card>
  )
}

function Pego({ calc }) {
  return (
    <Card titulo={'Pego no estoque em ' + br(calc.dia)} extra={<span className="muted pequeno">saídas da planilha dos freezers + itens das requisições</span>}>
      <Tabela colunas={[
        { k: 'fonte', t: 'De onde' }, { k: 'local', t: 'Local / setor' }, { k: 'quem', t: 'Quem' }, { k: 'item', t: 'Item' },
        { k: 'qtd', t: 'Qtd', num: true, f: N2 }, { k: 'insumo', t: 'Conta como' },
      ]} linhas={calc.movLinhas} max={1500} />
    </Card>
  )
}

function Ajustes({ dados, recarregar }) {
  const [origem, setOrigem] = useState('contagem')
  const [so, setSo] = useState(true)
  const [salvando, setSalvando] = useState('')
  const linhas = dados.mapa.filter((m) => m.origem === origem && (!so || m.conferir)).map((m) => ({ ...m, chave: m.origem + m.chave + m.insumo, ch: m.chave }))
  async function salvar(m, fator) {
    const f = Number(String(fator).replace(',', '.'))
    if (!isFinite(f)) return
    setSalvando(m.chave)
    await sb.from('est_mapa').update({ fator: f, conferir: false }).match({ origem: m.origem, chave: m.ch, insumo: m.insumo })
    setSalvando(''); recarregar()
  }
  async function tolerancia(i, v) {
    const t = Number(String(v).replace(',', '.')) / 100
    if (!isFinite(t)) return
    await sb.from('est_insumos').update({ tolerancia: t }).eq('insumo', i.insumo); recarregar()
  }
  return (
    <>
      <Card titulo="Conversões" extra={<span className="muted pequeno">quanto de cada insumo vale 1 unidade do item</span>}>
        <div className="barra-filtros">
          {[['contagem', 'Itens contados'], ['movimento', 'Planilha dos freezers'], ['requisicao', 'Requisições'], ['venda', 'Vendas (fichas)']].map(([k, n]) =>
            <button key={k} className={'chip ' + (origem === k ? 'on' : '')} onClick={() => setOrigem(k)}>{n}</button>)}
          <label className="pequeno"><input type="checkbox" checked={so} onChange={(e) => setSo(e.target.checked)} /> só os que precisam conferir</label>
        </div>
        <Tabela colunas={[
          { k: 'ch', t: origem === 'venda' ? 'Código vendido' : 'Item' },
          { k: 'insumo', t: 'Conta como' },
          { k: 'fator', t: 'Fator', num: true, f: (v, m) => (
            <input defaultValue={String(v).replace('.', ',')} style={{ width: 80, textAlign: 'right' }} disabled={salvando === m.chave}
              onBlur={(e) => e.target.value !== String(v).replace('.', ',') && salvar(m, e.target.value)} />) },
          { k: 'obs', t: 'Observação' },
          { k: 'conferir', t: '', f: (v) => (v ? <span className="tag laranja">conferir</span> : '') },
        ]} linhas={linhas} max={800} />
        <Aviso>Ao mudar um fator ele deixa de aparecer como "conferir". Ex.: filete de salmão inteiro = 1,43 quer dizer que 1 filete vira 1,43 kg de salmão limpo.</Aviso>
      </Card>
      <Card titulo="Limite de alerta por insumo">
        <Tabela colunas={[
          { k: 'insumo', t: 'Insumo' }, { k: 'grupo', t: 'Grupo' }, { k: 'unidade', t: 'Unidade' },
          { k: 'tolerancia', t: 'Alerta acima de (%)', num: true, f: (v, i) => (
            <input defaultValue={Math.round(v * 100)} style={{ width: 60, textAlign: 'right' }} onBlur={(e) => Number(e.target.value) !== Math.round(v * 100) && tolerancia(i, e.target.value)} />) },
        ]} linhas={dados.insumos.map((i) => ({ ...i, chave: i.insumo }))} max={300} />
      </Card>
    </>
  )
}
