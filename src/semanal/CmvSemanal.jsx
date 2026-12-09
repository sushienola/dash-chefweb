import { useEffect, useMemo, useState } from 'react'
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts'
import { sb, rpcAll, R, R0, N2, P, kR, br, brCurto, addDays, parseIso, iso, soma, COR_GRADE } from '../lib'
import { useDados, Estado, Card, Tabela, Kpi, Abas, Aviso, tooltipStyle } from '../ui'

// ─────────────────────────────────────────────────────────────
// CMV semanal (segunda a domingo, pelo dia de operação)
//   CMV pelas compras = compras da semana ÷ venda da semana
//   Média 4 semanas   = soma das compras de 4 semanas ÷ soma das vendas de 4 semanas (suaviza compras grandes)
//   Teórico           = custo das fichas × quantidade vendida ÷ venda (só itens com ficha)
// As compras vêm do R016 importado na dash (data de entrada da nota).
// ─────────────────────────────────────────────────────────────

const BEBIDA = /BEBID|VINHO|ESPUMANTE|CHAMPAGNE|CERVEJ|CHOPP|DESTILAD|REFRIGER|\bAGUA\b|ÁGUA|ALCOO?LIC|DRINK|SAQUE|SAKE|WHISK|VODKA|\bGIN\b|LICOR|CACHA|RUM\b|TEQUILA|APEROL|CAMPARI|COCA|GUARANA|SPRITE|TONICA|RED ?BULL|CAPSULA|CÁPSULA/
const FORA = /LIMPEZA|DESCART|EMBALAG|HIGIEN|ESCRIT|MANUTEN|UNIFORM|UTENS|EQUIPAM|\bGAS\b|GÁS|DETERG|SANITIZ|PAPEL|GUARDANAPO|SACO|SACOLA|COPO|CANUDO|PALITO|LUVA|TOUCA|FILME|ALUMINIO|ALUMÍNIO|BOBINA|ETIQUETA|ALCOOL 70|ÁLCOOL 70|ALCOOL GEL|ÁLCOOL GEL|ESPONJA|VASSOURA|PANO/
const CLASSES = { alimentos: 'Alimentos', bebidas: 'Bebidas', fora: 'Fora do CMV' }
const LOJAS = [{ id: 2, nome: 'Nola' }, { id: 1, nome: 'Sushi Leblon' }]

const segunda = (s) => { const d = parseIso(s); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return iso(d) }
const rotSem = (s) => brCurto(s) + '–' + brCurto(addDays(s, 6))
const pct = (v) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1).replace('.', ',') + '%')
const lerLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
const gravarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* sem storage */ } }

async function pagina(tabela, colunas, filtro) {
  const out = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await filtro(sb.from(tabela).select(colunas)).range(de, de + 999)
    if (error) throw error
    out.push(...data)
    if (data.length < 1000) return out
  }
}

function classePorTexto(categoria, produto) {
  const c = String(categoria || '').toUpperCase(), p = String(produto || '').toUpperCase()
  if (c) {
    if (FORA.test(c)) return 'fora'
    if (BEBIDA.test(c)) return 'bebidas'
    return 'alimentos'
  }
  if (FORA.test(p)) return 'fora'
  if (BEBIDA.test(p)) return 'bebidas'
  return 'alimentos'
}

export default function CmvSemanal() {
  const [loja, setLoja] = useState(() => lerLS('sem_loja', 2))
  const [nSem, setNSem] = useState(12)
  const [tipo, setTipo] = useState('alimentos')
  const [semSel, setSemSel] = useState(null)
  const [ajustes, setAjustes] = useState(() => lerLS('sem_ajustes', {}))   // { 'loja|categoria': classe }
  useEffect(() => { gravarLS('sem_loja', loja); setSemSel(null) }, [loja])
  useEffect(() => { gravarLS('sem_ajustes', ajustes) }, [ajustes])

  const st = useDados(async () => {
    const { data: pd } = await sb.rpc('periodo_dados', { p_loja: loja })
    const ultimo = (pd && pd[0] && pd[0].ultimo) || iso(new Date())
    const atual = segunda(ultimo)
    const ini = addDays(atual, -7 * (nSem - 1))
    const iniCompras = addDays(ini, -28)   // 4 semanas antes, para comparar preços
    const [serie, produtos, compras, cont] = await Promise.all([
      rpcAll('pratos_serie', { p_loja: loja, p_ini: ini, p_fim: ultimo, p_grao: 'semana' }),
      pagina('adm_produtos', 'codigo,grupo,custo_ficha', (q) => q.eq('loja', loja)),
      pagina('adm_compras', 'data,codigo,produto,fornecedor,qtde,un,valor', (q) => q.eq('loja', loja).gte('data', iniCompras).lte('data', ultimo).order('data')),
      pagina('adm_contagens', 'codigo,categoria,categoria_cadastro,data', (q) => q.eq('loja', loja).not('codigo', 'is', null).order('data', { ascending: false })),
    ])
    return { ultimo, atual, ini, serie, produtos, compras, cont }
  }, [loja, nSem])

  const calc = useMemo(() => {
    if (!st.dados) return null
    const { ultimo, atual, ini, serie, produtos, compras, cont } = st.dados
    // categoria de cada insumo pela contagem mais recente
    const catDe = new Map()
    cont.forEach((c) => { if (!catDe.has(c.codigo)) catDe.set(c.codigo, c.categoria_cadastro || c.categoria || '') })
    const prod = new Map(produtos.map((p) => [p.codigo, p]))

    const semanas = []
    for (let s = ini; s <= atual; s = addDays(s, 7)) semanas.push(s)
    const W = new Map(semanas.map((s) => [s, { id: s, sem: s, parcial: s === atual && addDays(s, 6) > ultimo,
      venda: { alimentos: 0, bebidas: 0 }, vendaFicha: { alimentos: 0, bebidas: 0 }, custoFicha: { alimentos: 0, bebidas: 0 },
      compras: { alimentos: 0, bebidas: 0, fora: 0 } }]))

    // vendas (todos os canais; LC, serviço e taxas já ficam fora)
    serie.forEach((r) => {
      const w = W.get(segunda(r.periodo)); if (!w) return
      const p = prod.get(r.codigo) || {}
      const g = String(p.grupo || '').toUpperCase()
      if (g.includes('TAXA')) return
      const t = g.includes('BEBIDA') ? 'bebidas' : g.includes('ALIMENTO') ? 'alimentos' : r.setor === 'Bar' ? 'bebidas' : 'alimentos'
      const v = Number(r.valor) || 0
      w.venda[t] += v
      if (p.custo_ficha != null) { w.vendaFicha[t] += v; w.custoFicha[t] += (Number(r.qtd) || 0) * Number(p.custo_ficha) }
    })

    // compras classificadas
    const cats = new Map()
    const linhas = compras.map((c) => {
      const categoria = catDe.get(c.codigo) || ''
      const auto = classePorTexto(categoria, c.produto)
      const chave = categoria ? 'cat|' + categoria : 'prod|' + c.codigo
      const classe = ajustes[loja + '|' + chave] || auto
      const valor = Number(c.valor) || 0, qtde = Number(c.qtde) || 0
      const o = { ...c, valor, qtde, unit: qtde ? valor / qtde : null, categoria: categoria || 'Sem categoria', classe, sem: segunda(c.data) }
      if (c.data >= ini) {
        const k = categoria || 'Sem categoria'
        const g = cats.get(k) || { id: k, categoria: k, chave: categoria ? 'cat|' + categoria : null, auto: categoria ? auto : null, classe: categoria ? classe : null, valor: 0, n: 0 }
        g.valor += valor; g.n++; cats.set(k, g)
      }
      return o
    })
    linhas.forEach((c) => { const w = W.get(c.sem); if (w) w.compras[c.classe] += c.valor })

    const lista = semanas.map((s) => W.get(s))
    lista.forEach((w, i) => {
      const ult4 = lista.slice(Math.max(0, i - 3), i + 1)
      // semana em andamento: compras ainda incompletas, não calcula CMV
      w.cmv = !w.parcial && w.venda[tipo] ? w.compras[tipo] / w.venda[tipo] : null
      w.cmv4 = !w.parcial && ult4.length === 4 && soma(ult4, (x) => x.venda[tipo]) ? soma(ult4, (x) => x.compras[tipo]) / soma(ult4, (x) => x.venda[tipo]) : null
      w.teorico = w.vendaFicha[tipo] ? w.custoFicha[tipo] / w.vendaFicha[tipo] : null
      w.v = w.venda[tipo]; w.c = w.compras[tipo]
    })
    const fechadas = lista.filter((w) => !w.parcial)
    const ref = fechadas[fechadas.length - 1] || lista[lista.length - 1]
    const ant = fechadas[fechadas.length - 2]
    const totV = soma(fechadas, 'v'), totC = soma(fechadas, 'c')
    return { lista, fechadas, ref, ant, linhas, ultimo, cats: [...cats.values()].sort((a, b) => b.valor - a.valor),
      cmvPeriodo: totV ? totC / totV : null, totV, totC }
  }, [st.dados, ajustes, tipo, loja])

  const sel = calc && (calc.lista.find((w) => w.sem === semSel) || calc.ref)
  const nomeT = tipo === 'alimentos' ? 'alimentos' : 'bebidas'

  return (
    <div className="sem-pg">
      <header className="sem-topo">
        <div>
          <div className="sem-marca">✦ CMV semanal · <a href="/auditoria/" style={{ color: 'inherit' }}>Auditoria (diretoria) →</a></div>
          <h1>CMV de <em>{nomeT}</em></h1>
          <p className="sem-sub">Semana de segunda a domingo · compras da TOTVS ÷ vendas da TOTVS{calc ? ` · dados até ${br(calc.ultimo)}` : ''}</p>
        </div>
        <div className="sem-ctrl">
          <Abas ativa={loja} onChange={setLoja} abas={LOJAS} />
          <Abas ativa={tipo} onChange={setTipo} abas={[{ id: 'alimentos', nome: 'Alimentos' }, { id: 'bebidas', nome: 'Bebidas' }]} />
          <select value={nSem} onChange={(e) => setNSem(Number(e.target.value))}>
            {[8, 12, 16, 26].map((n) => <option key={n} value={n}>{n} semanas</option>)}
          </select>
        </div>
      </header>

      <Estado st={st}>
        {calc && (
          <>
            <div className="kpis">
              <Kpi titulo={<>CMV da semana {rotSem(calc.ref.sem)}</>} valor={pct(calc.ref.cmv)}
                sub={<Pontos a={calc.ant && calc.ant.cmv} b={calc.ref.cmv} />} />
              <Kpi titulo="Média das últimas 4 semanas" valor={pct(calc.ref.cmv4)} sub="compras ÷ vendas das 4 semanas juntas" />
              <Kpi titulo={<>CMV pelas fichas <span className="tag">teórico</span></>} valor={pct(calc.ref.teorico)} sub="quanto deveria custar o que foi vendido" />
              <Kpi titulo={'Venda de ' + nomeT} valor={R0(calc.ref.v)} sub={'compras: ' + R0(calc.ref.c)} />
            </div>

            <Card titulo={'Semana a semana'} ico="↗" extra={<span className="muted pequeno">CMV de {calc.fechadas.length} semanas fechadas: {pct(calc.cmvPeriodo)}</span>}>
              <ResponsiveContainer width="100%" height={320}>
                <ComposedChart data={calc.lista} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={COR_GRADE} />
                  <XAxis dataKey="sem" tickFormatter={brCurto} fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis yAxisId="v" tickFormatter={kR} fontSize={11} width={66} tickLine={false} axisLine={false} />
                  <YAxis yAxisId="p" orientation="right" tickFormatter={(v) => Math.round(v * 100) + '%'} fontSize={11} width={42} tickLine={false} axisLine={false} domain={[0, 'auto']} />
                  <Tooltip {...tooltipStyle} labelFormatter={(s) => 'Semana ' + rotSem(s)}
                    formatter={(v, n) => (n.startsWith('CMV') || n.startsWith('Média') ? pct(v) : R0(v))} />
                  <Legend iconType="circle" />
                  <Bar yAxisId="v" dataKey="v" name={'Venda de ' + nomeT} fill="#e6d8fb" radius={[6, 6, 0, 0]} />
                  <Bar yAxisId="v" dataKey="c" name={'Compras de ' + nomeT} fill="#f3b48f" radius={[6, 6, 0, 0]} />
                  <Line yAxisId="p" dataKey="cmv" name="CMV da semana" stroke="#c94a3d" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} connectNulls />
                  <Line yAxisId="p" dataKey="cmv4" name="Média 4 semanas" stroke="#8e5bd6" strokeWidth={2.4} dot={false} isAnimationActive={false} connectNulls />
                  <Line yAxisId="p" dataKey="teorico" name="CMV teórico" stroke="#3d8f5f" strokeDasharray="5 4" strokeWidth={1.6} dot={false} isAnimationActive={false} connectNulls />
                </ComposedChart>
              </ResponsiveContainer>
              <Aviso>Compras entram na semana da data da nota. Quando chega um pedido grande numa semana, o CMV dela sobe e o da seguinte cai; por isso a média de 4 semanas é a linha mais confiável.</Aviso>
            </Card>

            <Card titulo="Semanas" extra={<span className="muted pequeno">clique numa semana para ver as compras</span>}>
              <Tabela onClick={(w) => setSemSel(w.sem)} selecionado={sel && sel.sem} colunas={[
                { k: 'sem', t: 'Semana', f: (v, w) => <b style={{ fontWeight: 600 }}>{rotSem(v)}{w.parcial && <span className="tag" style={{ marginLeft: 6 }}>em andamento</span>}</b> },
                { k: 'v', t: 'Venda', num: true, f: R0 },
                { k: 'c', t: 'Compras', num: true, f: R0 },
                { k: 'cmv', t: 'CMV semana', num: true, f: (v) => <b>{pct(v)}</b> },
                { k: 'cmv4', t: 'Média 4 sem.', num: true, f: pct },
                { k: 'teorico', t: 'Teórico', num: true, f: (v) => <span className="muted">{pct(v)}</span> },
              ]} linhas={[...calc.lista].reverse()} />
            </Card>

            {sel && <DetalheSemana sem={sel} linhas={calc.linhas} tipo={tipo} />}

            <Classificacao cats={calc.cats} loja={loja} ajustes={ajustes} setAjustes={setAjustes} />
          </>
        )}
      </Estado>
    </div>
  )
}

// variação em pontos percentuais; CMV subir é ruim (vermelho)
function Pontos({ a, b }) {
  if (a == null || b == null) return null
  const d = (b - a) * 100
  return <><span className={'pill ' + (d > 0.5 ? 'down' : d < -0.5 ? 'up' : '')}>{d > 0 ? '▲' : d < 0 ? '▼' : ''} {Math.abs(d).toFixed(1).replace('.', ',')} pts</span> vs semana anterior ({pct(a)})</>
}

function DetalheSemana({ sem, linhas, tipo }) {
  const [aba, setAba] = useState('produtos')
  const d = useMemo(() => {
    const daSemana = linhas.filter((c) => c.sem === sem.sem && c.classe === tipo)
    // preço médio de cada insumo nas 4 semanas anteriores
    const antes = linhas.filter((c) => c.classe === tipo && c.sem < sem.sem && c.sem >= addDays(sem.sem, -28))
    const base = new Map()
    antes.forEach((c) => { const b = base.get(c.codigo) || { q: 0, v: 0 }; b.q += c.qtde; b.v += c.valor; base.set(c.codigo, b) })
    const porProd = new Map()
    daSemana.forEach((c) => {
      const o = porProd.get(c.codigo) || { id: c.codigo, produto: c.produto, categoria: c.categoria, un: c.un, qtde: 0, valor: 0, forn: new Set() }
      o.qtde += c.qtde; o.valor += c.valor; o.forn.add(c.fornecedor); porProd.set(c.codigo, o)
    })
    const tot = soma(daSemana, 'valor')
    const produtos = [...porProd.values()].map((o) => {
      const b = base.get(o.id)
      const unit = o.qtde ? o.valor / o.qtde : null, ub = b && b.q ? b.v / b.q : null
      return { ...o, unit, ub, varPreco: unit && ub ? unit / ub - 1 : null, pct: tot ? o.valor / tot : 0, fornecedores: [...o.forn].join(', ') }
    }).sort((a, b) => b.valor - a.valor)
    const cats = new Map()
    produtos.forEach((p) => { const c = cats.get(p.categoria) || { id: p.categoria, categoria: p.categoria, valor: 0, n: 0 }; c.valor += p.valor; c.n++; cats.set(p.categoria, c) })
    const forn = new Map()
    daSemana.forEach((c) => { const f = forn.get(c.fornecedor) || { id: c.fornecedor, fornecedor: c.fornecedor, valor: 0, notas: new Set() }; f.valor += c.valor; f.notas.add(c.data); forn.set(c.fornecedor, f) })
    return {
      tot, produtos,
      cats: [...cats.values()].map((c) => ({ ...c, pct: tot ? c.valor / tot : 0 })).sort((a, b) => b.valor - a.valor),
      forn: [...forn.values()].map((f) => ({ ...f, dias: f.notas.size, pct: tot ? f.valor / tot : 0 })).sort((a, b) => b.valor - a.valor),
      subiram: produtos.filter((p) => p.varPreco != null && p.varPreco > 0.05).sort((a, b) => b.varPreco - a.varPreco),
    }
  }, [sem, linhas, tipo])
  const maxC = d.cats[0] ? d.cats[0].valor : 0

  return (
    <Card titulo={'Compras da semana ' + rotSem(sem.sem)} ico="↓" extra={<span className="muted pequeno">{R0(d.tot)} em {d.produtos.length} itens</span>}>
      <Abas ativa={aba} onChange={setAba} abas={[
        { id: 'produtos', nome: 'Itens' }, { id: 'categorias', nome: 'Categorias' },
        { id: 'precos', nome: `Preços que subiram${d.subiram.length ? ' (' + d.subiram.length + ')' : ''}` }, { id: 'forn', nome: 'Fornecedores' },
      ]} />
      <div style={{ height: 10 }} />
      {aba === 'produtos' && (
        <Tabela max={300} colunas={[
          { k: 'produto', t: 'Item', f: (v) => <b style={{ fontWeight: 600 }}>{v}</b> },
          { k: 'categoria', t: 'Categoria', f: (v) => <span className="muted">{v}</span> },
          { k: 'qtde', t: 'Qtd', num: true, f: (v, p) => N2(v) + ' ' + (p.un || '') },
          { k: 'valor', t: 'Valor', num: true, f: R0 },
          { k: 'pct', t: '% semana', num: true, f: pct },
          { k: 'unit', t: 'Preço un.', num: true, f: (v) => (v == null ? '—' : R(v)) },
          { k: 'varPreco', t: 'vs 4 sem. antes', num: true, f: (v) => (v == null ? <span className="muted">—</span> : <span className={'pill ' + (v > 0.05 ? 'down' : v < -0.05 ? 'up' : '')}>{(v > 0 ? '+' : '') + (v * 100).toFixed(0) + '%'}</span>) },
        ]} linhas={d.produtos} />
      )}
      {aba === 'categorias' && (
        <Tabela colunas={[
          { k: 'categoria', t: 'Categoria', f: (v) => <b style={{ fontWeight: 600 }}>{v}</b> },
          { k: 'barra', t: '', w: 120, f: (v, c) => <span className="sem-barra"><span style={{ width: (maxC ? c.valor / maxC : 0) * 100 + '%' }} /></span> },
          { k: 'valor', t: 'Valor', num: true, f: R0 },
          { k: 'pct', t: '% semana', num: true, f: pct },
          { k: 'n', t: 'Itens', num: true },
        ]} linhas={d.cats} />
      )}
      {aba === 'precos' && (
        <>
          <Tabela colunas={[
            { k: 'produto', t: 'Item', f: (v) => <b style={{ fontWeight: 600 }}>{v}</b> },
            { k: 'ub', t: 'Preço antes', num: true, f: R },
            { k: 'unit', t: 'Preço na semana', num: true, f: R },
            { k: 'varPreco', t: 'Aumento', num: true, f: (v) => <span className="pill down">+{(v * 100).toFixed(0)}%</span> },
            { k: 'valor', t: 'Comprado', num: true, f: R0 },
            { k: 'fornecedores', t: 'Fornecedor', f: (v) => <span className="muted">{v}</span> },
          ]} linhas={d.subiram} />
          <Aviso>Preço médio pago na semana comparado com o preço médio das 4 semanas anteriores (mesmo item, mesma unidade da nota). Só aparecem aumentos acima de 5%.</Aviso>
        </>
      )}
      {aba === 'forn' && (
        <Tabela colunas={[
          { k: 'fornecedor', t: 'Fornecedor', f: (v) => <b style={{ fontWeight: 600 }}>{v}</b> },
          { k: 'valor', t: 'Valor', num: true, f: R0 },
          { k: 'pct', t: '% semana', num: true, f: pct },
          { k: 'dias', t: 'Entregas', num: true },
        ]} linhas={d.forn} />
      )}
    </Card>
  )
}

function Classificacao({ cats, loja, ajustes, setAjustes }) {
  const semCat = cats.find((c) => !c.chave)
  return (
    <details className="discreto sem-class">
      <summary>como as compras foram separadas em alimentos, bebidas e fora do CMV</summary>
      <p className="muted pequeno">Cada item comprado pega a categoria da última contagem de estoque. Itens de limpeza, descartáveis e embalagens ficam fora do CMV. Se alguma categoria estiver no lugar errado, troque aqui (fica salvo neste navegador).</p>
      <Tabela colunas={[
        { k: 'categoria', t: 'Categoria' },
        { k: 'valor', t: 'Comprado no período', num: true, f: R0 },
        { k: 'classe', t: 'Conta como', f: (v, c) => (!c.chave ? <span className="muted">pelo nome do item</span> : (
          <select value={v} onChange={(e) => {
            const k = loja + '|' + c.chave
            const n = { ...ajustes }
            if (e.target.value === c.auto) delete n[k]; else n[k] = e.target.value
            setAjustes(n)
          }}>
            {Object.entries(CLASSES).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
          </select>
        )) },
      ]} linhas={cats} />
      {semCat && <p className="muted pequeno">{R0(semCat.valor)} em compras de itens que nunca apareceram numa contagem: esses são separados pelo nome (bebidas e descartáveis reconhecidos; o resto conta como alimento).</p>}
    </details>
  )
}
