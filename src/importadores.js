import * as XLSX from 'xlsx'
import { sb, selectAll } from './lib.js'

// ─────────────── leitura ───────────────
export async function lerArquivo(file) {
  const buf = await file.arrayBuffer()
  return XLSX.read(buf, { cellDates: false, dense: true })
}

const linhasDe = (ws) => XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false })
const limpo = (v) => (v == null ? '' : String(v).trim())

function achaCabecalho(rows, nomes, limite = 40) {
  for (let i = 0; i < Math.min(rows.length, limite); i++) {
    const r = (rows[i] || []).map(limpo)
    if (nomes.every((n) => r.includes(n))) {
      const idx = {}
      r.forEach((n, j) => { if (n && !(n in idx)) idx[n] = j })
      return { linha: i, idx }
    }
  }
  return null
}

function lojaDoTopo(rows) {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    for (const c of rows[i] || []) {
      const m = /Lojas?\s*:\s*(\d+)/i.exec(limpo(c))
      if (m) return Number(m[1])
    }
  }
  return null
}

function textoTopo(rows, rotulo) {
  const re = new RegExp(rotulo + '\\s*:\\s*(\\S+)', 'i')
  for (let i = 0; i < Math.min(rows.length, 15); i++)
    for (const c of rows[i] || []) { const m = re.exec(limpo(c)); if (m) return m[1] }
  return null
}

export function data(v) {
  if (v == null || v === '') return null
  if (typeof v === 'number') {
    // número de série do Excel (dias desde 30/12/1899); a fração é a hora
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v + 1e-7) * 86400000)
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0')
  }
  if (v instanceof Date) return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0')
  const s = String(v).trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return m[1] + '-' + m[2] + '-' + m[3]
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s)
  if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0')
  return null
}

const n = (v) => {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  const s = String(v).trim().replace(/\./g, '').replace(',', '.')
  const x = Number(s)
  return isFinite(x) ? x : null
}
const int = (v) => { const x = n(v); return x == null ? null : Math.round(x) }
const txt = (v) => {
  if (v == null || v === '') return null
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v)
  return String(v).trim()
}

function canalDe(grupo) {
  const g = String(grupo || '').toUpperCase()
  if (g.includes('IFOOD')) return 'iFood'
  if (g.includes('RAPPI')) return 'Rappi'
  if (g.includes('SITE')) return 'Site'
  if (g.includes('LOJA')) return 'Loja'
  return null
}

// ─────────────── envio em lotes ───────────────
async function enviar(tabela, linhas, { upsert, onConflict, ignorar, progresso, rotulo }) {
  const LOTE = 500, PARALELO = 4
  let feitos = 0
  const lotes = []
  for (let i = 0; i < linhas.length; i += LOTE) lotes.push(linhas.slice(i, i + LOTE))
  for (let i = 0; i < lotes.length; i += PARALELO) {
    await Promise.all(lotes.slice(i, i + PARALELO).map(async (lote) => {
      for (let tentativa = 1; ; tentativa++) {
        const q = upsert
          ? sb.from(tabela).upsert(lote, { onConflict, ignoreDuplicates: !!ignorar })
          : sb.from(tabela).insert(lote)
        const { error } = await q
        if (!error) break
        if (tentativa >= 3) throw new Error(tabela + ': ' + error.message)
        await new Promise((r) => setTimeout(r, 1500 * tentativa))
      }
      feitos += lote.length
      if (progresso) progresso(rotulo || tabela, feitos, linhas.length)
    }))
  }
}

async function apagar(tabela, filtro) {
  let q = sb.from(tabela).delete()
  q = filtro(q)
  const { error } = await q
  if (error) throw new Error('Apagar ' + tabela + ': ' + error.message)
}

async function registrar(tipo, arquivo, loja, linhas, detalhes) {
  await sb.from('adm_importacoes').insert({ tipo, arquivo, loja, linhas, detalhes })
}

// ─────────────── detecção ───────────────
export function detectar(wb) {
  const nomes = wb.SheetNames
  if (['Vendas', 'Itens', 'Pagamentos'].every((s) => nomes.includes(s))) {
    const r = linhasDe(wb.Sheets.Itens)
    if (achaCabecalho(r, ['ChaveItem', 'ChaveVenda'], 3)) return { tipo: 'historico', nome: 'Histórico reorganizado (planilha nova)' }
  }
  const contagens = []
  for (const s of nomes) {
    const rows = linhasDe(wb.Sheets[s])
    if (achaCabecalho(rows, ['CodigoProduto', 'LocalImpressao'])) return { tipo: 'r024', nome: 'R024 — Lista de Produtos', aba: s, loja: lojaDoTopo(rows) }
    if (achaCabecalho(rows, ['Composto', 'Produto', 'Qtd', 'Custo', 'Valor'])) return { tipo: 'r025', nome: 'R025 — Fichas técnicas (compostos)', aba: s, loja: lojaDoTopo(rows) }
    if (achaCabecalho(rows, ['Data', 'Codigo', 'Produto', 'Fornecedor', 'Qtde', 'Valor']))
      return { tipo: 'r016', nome: 'R016 — Compras de produtos', aba: s, loja: lojaDoTopo(rows),
        ini: data(textoTopo(rows, 'Data Inicial')), fim: data(textoTopo(rows, 'Data Final')) }
    const h = achaCabecalho(rows, ['Responsavel', 'Setor', 'Codigo', 'Produto'])
    if (h && 'Valor em Estoque (R$)' in h.idx) {
      const low = s.toLowerCase()
      const datas = rows.slice(h.linha + 1).map((r) => data(r[h.idx.Data])).filter(Boolean).sort()
      contagens.push({ aba: s, loja: low.includes('nola') ? 2 : low.includes('sushi') ? 1 : null, linhas: rows.length - h.linha - 1, de: datas[0], ate: datas[datas.length - 1] })
    }
  }
  if (contagens.length) {
    const de = contagens.map((c) => c.de).filter(Boolean).sort()[0]
    return { tipo: 'contagem', nome: 'Contagem / fechamento de estoque', contagens, referencia: de ? de.slice(0, 7) : '' }
  }
  for (const sn of nomes) {
    const rows = linhasDe(wb.Sheets[sn])
    const h = achaCabecalho(rows, ['Loja', 'Codigo', 'Produto', 'Data', 'Total'])
    if (h && rows[h.linha].some((c) => c === 0 || c === '0') && rows[h.linha].some((c) => c === 23 || c === '23'))
      return { tipo: 'r066', nome: 'R066 — Vendas por hora (valor)', aba: sn,
        de: data(textoTopo(rows, 'Data Inicial')), ate: data(textoTopo(rows, 'Data Final')) }
  }
  return { tipo: null, nome: 'Formato não reconhecido' }
}

// ─────────────── importadores ───────────────
export async function importar(wb, det, { loja, referencia, arquivo, progresso, log }) {
  if (det.tipo === 'historico') return importarHistorico(wb, loja, arquivo, progresso, log)
  if (det.tipo === 'r024') return importarR024(wb, det, loja, arquivo, progresso, log)
  if (det.tipo === 'r025') return importarR025(wb, det, loja, arquivo, progresso, log)
  if (det.tipo === 'r016') return importarR016(wb, det, loja, arquivo, progresso, log)
  if (det.tipo === 'contagem') return importarContagem(wb, det, loja, referencia, arquivo, progresso, log)
  if (det.tipo === 'r066') return importarR066(wb, det, arquivo, progresso, log)
  throw new Error('Formato não reconhecido')
}

function tabelaPorNome(wb, aba, obrig) {
  const rows = linhasDe(wb.Sheets[aba])
  const h = achaCabecalho(rows, obrig)
  if (!h) throw new Error('Aba ' + aba + ': cabeçalho não encontrado')
  const dados = rows.slice(h.linha + 1)
  // relatórios da TOTVS às vezes têm o título mesclado deslocado 1 coluna para a esquerda do dado
  const amostra = dados.slice(0, 50)
  const cheia = (j) => amostra.filter((r) => r[j] != null && r[j] !== '').length
  const cab = rows[h.linha]
  for (const k in h.idx) {
    const j = h.idx[k]
    if (cheia(j) * 10 < cheia(j + 1) && (cab[j + 1] == null || cab[j + 1] === '')) h.idx[k] = j + 1
  }
  return dados.map((r) => {
    const o = {}
    for (const k in h.idx) o[k] = r[h.idx[k]]
    return o
  })
}

async function importarHistorico(wb, loja, arquivo, progresso, log) {
  const V = tabelaPorNome(wb, 'Vendas', ['ChaveVenda', 'DiaOperacao']).filter((r) => r.ChaveVenda).map((r) => ({
    chave_venda: txt(r.ChaveVenda), loja, dia: data(r.DiaOperacao), canal: txt(r.Canal), status_venda: int(r.StatusVenda),
    status: txt(r.Status), numero_cupom: txt(r.NumeroCupom), numero_nota: txt(r.NumeroNota), modelo_fiscal: txt(r.ModeloFiscal),
    mesa: txt(r.Mesa), qtd_pessoas: n(r.QtdPessoas), operador: txt(r.Operador), garcons: txt(r.Garcons),
    caixa_numero: txt(r.CaixaNumero), caixa_fechamento: txt(r.CaixaFechamento), cliente: txt(r.Cliente),
    valor_itens: n(r.ValorItens) || 0, valor_servico: n(r.ValorServico) || 0, valor_total: n(r.ValorTotal) || 0,
    descontos: n(r.Descontos) || 0, valor_troco: n(r.ValorTroco) || 0, data_integracao: txt(r.DataIntegracao), fonte: txt(r.Fonte),
  }))
  log('Vendas: ' + V.length + ' linhas')
  await enviar('adm_vendas', V, { upsert: true, onConflict: 'chave_venda', ignorar: true, progresso, rotulo: 'Vendas' })

  const P = tabelaPorNome(wb, 'Pagamentos', ['ChavePagto', 'ChaveVenda']).filter((r) => r.ChavePagto).map((r) => ({
    chave_pagto: txt(r.ChavePagto), chave_venda: txt(r.ChaveVenda), loja, dia: data(r.DiaOperacao), status_venda: int(r.StatusVenda),
    descricao: txt(r.Descricao), forma: txt(r.Forma), bandeira: txt(r.Bandeira), maquininha: txt(r.Maquininha),
    valor: n(r.Valor) || 0, fonte: txt(r.Fonte),
  }))
  log('Pagamentos: ' + P.length + ' linhas')
  await enviar('adm_pagamentos', P, { upsert: true, onConflict: 'chave_pagto', ignorar: true, progresso, rotulo: 'Pagamentos' })

  const I = tabelaPorNome(wb, 'Itens', ['ChaveItem', 'ChaveVenda']).filter((r) => r.ChaveItem).map((r) => ({
    chave_item: txt(r.ChaveItem), chave_venda: txt(r.ChaveVenda), loja, dia: data(r.DiaOperacao), canal: txt(r.Canal),
    status_venda: int(r.StatusVenda), codigo_produto: int(r.CodigoProduto), produto: txt(r.Produto), subgrupo: txt(r.SubGrupo),
    quantidade: n(r.Quantidade) || 0, valor_unitario: n(r.ValorUnitario) || 0, desconto: n(r.Desconto) || 0,
    acrescimo: n(r.Acrescimo) || 0, valor_total: n(r.ValorTotal) || 0, hora: txt(r.HoraLancamento), garcom: txt(r.Garcom),
  }))
  log('Itens: ' + I.length + ' linhas')
  await enviar('adm_itens', I, { upsert: true, onConflict: 'chave_item', ignorar: true, progresso, rotulo: 'Itens' })

  if (wb.SheetNames.includes('Produtos')) {
    const PR = tabelaPorNome(wb, 'Produtos', ['CodigoProduto', 'Produto']).filter((r) => int(r.CodigoProduto) != null && limpo(r.Produto)).map((r) => {
      const local = limpo(r.LocalImpressao).replace(/,+$/, '')
      const auto = local.toUpperCase().includes('COZINHA')
      return {
        loja, codigo: int(r.CodigoProduto), produto: txt(r.Produto), grupo: txt(r.Grupo), subgrupo: txt(r.SubGrupo),
        canal: txt(r.Canal), local_impressao: local || null, preco_venda: n(r.PrecoVenda), ativo: limpo(r.AtivoNoCardapio) !== 'NÃO',
        cozinha_auto: auto, cozinha_manual: limpo(r.Cozinha) === 'SIM' && !auto ? true : null,
        observacao: txt(r.Observacao), custo_ficha: n(r.CustoFicha),
      }
    })
    log('Produtos: ' + PR.length)
    await enviar('adm_produtos', PR, { upsert: true, onConflict: 'loja,codigo', progresso, rotulo: 'Produtos' })
  }
  if (wb.SheetNames.includes('Fichas_Tecnicas')) {
    const F = tabelaPorNome(wb, 'Fichas_Tecnicas', ['CodigoComposto', 'CodigoInsumo']).filter((r) => int(r.CodigoComposto) != null).map((r) => ({
      loja, codigo_composto: int(r.CodigoComposto), composto: txt(r.Composto), codigo_insumo: int(r.CodigoInsumo),
      insumo: txt(r.Insumo), qtd: n(r.Qtd), un: txt(r.Un), custo: n(r.Custo), valor: n(r.Valor),
    }))
    await apagar('adm_fichas', (q) => q.eq('loja', loja))
    await enviar('adm_fichas', F, { progresso, rotulo: 'Fichas técnicas' })
  }
  if (wb.SheetNames.includes('Fichas_Insumos')) {
    const FI = tabelaPorNome(wb, 'Fichas_Insumos', ['CodigoProduto', 'CodigoInsumo']).filter((r) => int(r.CodigoProduto) != null).map((r) => ({
      loja, codigo_produto: int(r.CodigoProduto), codigo_insumo: int(r.CodigoInsumo), insumo: txt(r.Insumo),
      qtd_por_unidade: n(r.QtdPorUnidade), un: txt(r.Un), custo_unit: n(r.CustoUnitInsumo), custo_no_prato: n(r.CustoNoPrato),
    }))
    await apagar('adm_fichas_insumos', (q) => q.eq('loja', loja))
    await enviar('adm_fichas_insumos', FI, { upsert: true, onConflict: 'loja,codigo_produto,codigo_insumo', progresso, rotulo: 'Insumos por prato' })
  }
  await registrar('historico', arquivo, loja, V.length + I.length + P.length, `${V.length} vendas, ${I.length} itens, ${P.length} pagamentos`)
  return `${V.length} vendas, ${I.length} itens e ${P.length} pagamentos importados (o que já existia foi mantido).`
}

async function importarR024(wb, det, loja, arquivo, progresso, log) {
  const rows = tabelaPorNome(wb, det.aba, ['CodigoProduto', 'LocalImpressao'])
  const vistos = new Set()
  const P = rows.filter((r) => int(r.CodigoProduto) != null && limpo(r.NomeProduto)).map((r) => {
    const local = limpo(r.LocalImpressao).replace(/,+$/, '')
    return {
      loja, codigo: int(r.CodigoProduto), produto: txt(r.NomeProduto), grupo: txt(r.Grupo), subgrupo: txt(r.Subgrupo),
      canal: canalDe(r.Grupo), local_impressao: local || null, preco_venda: n(r.PrecoVenda), ativo: true,
      cozinha_auto: local.toUpperCase().includes('COZINHA'), atualizado_em: new Date().toISOString(),
    }
  }).filter((p) => (vistos.has(p.codigo) ? false : vistos.add(p.codigo)))
  log(P.length + ' produtos encontrados')
  await enviar('adm_produtos', P, { upsert: true, onConflict: 'loja,codigo', progresso, rotulo: 'Produtos' })
  await sb.rpc('recalcular_custos', { p_loja: loja })   // aplica as fichas já importadas aos produtos
  await registrar('r024', arquivo, loja, P.length, '')
  return `${P.length} produtos atualizados. Ajustes manuais de "cozinha" foram mantidos.`
}

// explode as fichas até o ingrediente final, pelo VALOR (que é consistente entre níveis)
export function explodir(fichas) {
  const filhos = new Map(), lote = new Map()
  for (const f of fichas) {
    if (!filhos.has(f.codigo_composto)) filhos.set(f.codigo_composto, [])
    filhos.get(f.codigo_composto).push(f)
    lote.set(f.codigo_composto, (lote.get(f.codigo_composto) || 0) + (f.valor || 0))
  }
  const memo = new Map()
  const rec = (c, pilha) => {
    if (memo.has(c)) return memo.get(c)
    const out = new Map()
    for (const f of filhos.get(c) || []) {
      const v = f.valor || 0
      if (filhos.has(f.codigo_insumo) && !pilha.has(f.codigo_insumo) && lote.get(f.codigo_insumo) > 0) {
        const fator = v / lote.get(f.codigo_insumo)
        const sub = rec(f.codigo_insumo, new Set([...pilha, c]))
        for (const [k, x] of sub) {
          const a = out.get(k) || { ...x, valor: 0 }
          a.valor += fator * x.valor
          out.set(k, a)
        }
      } else {
        const a = out.get(f.codigo_insumo) || { insumo: f.insumo, un: f.un, custo: f.custo, valor: 0 }
        a.valor += v
        out.set(f.codigo_insumo, a)
      }
    }
    memo.set(c, out)
    return out
  }
  const res = []
  for (const c of filhos.keys())
    for (const [k, x] of rec(c, new Set()))
      res.push({ codigo_produto: c, codigo_insumo: k, insumo: x.insumo, un: x.un, custo_unit: x.custo,
        custo_no_prato: +x.valor.toFixed(6), qtd_por_unidade: x.custo ? +(x.valor / x.custo).toFixed(6) : 0 })
  return { res, lote }
}

async function importarR025(wb, det, loja, arquivo, progresso, log) {
  const rows = tabelaPorNome(wb, det.aba, ['Composto', 'Produto', 'Qtd', 'Custo', 'Valor'])
  const codKey = Object.keys(rows[0] || {}).find((k) => k.startsWith('C') && k.includes('digo')) || 'Código'
  const F = rows.filter((r) => limpo(r.Composto) && int(r[codKey]) != null).map((r) => {
    const s = limpo(r.Composto), i = s.indexOf(' - ')
    return {
      loja, codigo_composto: int(i > 0 ? s.slice(0, i) : s), composto: i > 0 ? s.slice(i + 3) : s,
      codigo_insumo: int(r[codKey]), insumo: txt(r.Produto), qtd: n(r.Qtd), un: txt(r.Un), custo: n(r.Custo), valor: n(r.Valor),
    }
  }).filter((f) => f.codigo_composto != null)
  log(F.length + ' linhas de ficha')
  const { res, lote } = explodir(F)
  await apagar('adm_fichas', (q) => q.eq('loja', loja))
  await enviar('adm_fichas', F, { progresso, rotulo: 'Fichas técnicas' })
  await apagar('adm_fichas_insumos', (q) => q.eq('loja', loja))
  await enviar('adm_fichas_insumos', res.map((r) => ({ ...r, loja })), { upsert: true, onConflict: 'loja,codigo_produto,codigo_insumo', progresso, rotulo: 'Insumos por prato' })

  const prods = await selectAll('adm_produtos', (q) => q.eq('loja', loja))
  const custos = prods.map((p) => ({ loja, codigo: p.codigo, custo_ficha: lote.has(p.codigo) ? +lote.get(p.codigo).toFixed(4) : null }))
  await enviar('adm_produtos', custos, { upsert: true, onConflict: 'loja,codigo', progresso, rotulo: 'Custo dos produtos' })
  await sb.rpc('recalcular_custos', { p_loja: loja })
  await registrar('r025', arquivo, loja, F.length, lote.size + ' compostos')
  return `${lote.size} fichas importadas e custo atualizado em ${custos.filter((c) => c.custo_ficha != null).length} produtos.`
}

async function importarR016(wb, det, loja, arquivo, progresso, log) {
  const rows = tabelaPorNome(wb, det.aba, ['Data', 'Codigo', 'Produto', 'Fornecedor', 'Qtde', 'Valor'])
  const C = rows.filter((r) => int(r.Codigo) != null && data(r.Data)).map((r) => ({
    loja, data: data(r.Data), codigo: int(r.Codigo), produto: txt(r.Produto), fornecedor: txt(r.Fornecedor),
    qtde: n(r.Qtde), un: txt(r.Un), valor: n(r.Valor), arquivo,
  }))
  if (!C.length) throw new Error('Nenhuma compra encontrada no arquivo')
  const datas = C.map((c) => c.data).sort()
  const ini = det.ini || datas[0], fim = det.fim || datas[datas.length - 1]
  log(`${C.length} compras de ${ini} a ${fim}`)
  await apagar('adm_compras', (q) => q.eq('loja', loja).gte('data', ini).lte('data', fim))
  await enviar('adm_compras', C, { progresso, rotulo: 'Compras' })
  await registrar('r016', arquivo, loja, C.length, ini + ' a ' + fim)
  return `${C.length} compras importadas (${ini} a ${fim}). Compras antigas desse período foram substituídas.`
}

async function importarContagem(wb, det, lojaPadrao, referencia, arquivo, progresso, log) {
  if (!/^\d{4}-\d{2}$/.test(referencia || '')) throw new Error('Informe o mês de referência no formato AAAA-MM')
  const msgs = []
  for (const c of det.contagens) {
    const loja = c.loja || lojaPadrao
    const rows = tabelaPorNome(wb, c.aba, ['Responsavel', 'Setor', 'Codigo', 'Produto'])
    const L = rows.filter((r) => limpo(r.Produto) && data(r.Data)).map((r) => ({
      loja, referencia, data: data(r.Data), enviado_em: limpo(r.EnviadoEm) || null, responsavel: txt(r.Responsavel),
      setor: txt(r.Setor), categoria: txt(r.Categoria), codigo: int(r.Codigo), produto: txt(r.Produto), unidade: txt(r.Unidade),
      qtd_contada: n(r['Qtd Contada (I+J)'] ?? r.qtd), un_cadastro: txt(r['Un Cadastro']),
      custo_un: n(r['Custo por Un Cadastro (R$)']), valor_estoque: n(r['Valor em Estoque (R$)']) || 0,
      categoria_cadastro: txt(r['Categoria (Cadastro)']), arquivo,
    }))
    log(`${c.aba}: ${L.length} itens → loja ${loja}`)
    await apagar('adm_contagens', (q) => q.eq('loja', loja).eq('referencia', referencia))
    await enviar('adm_contagens', L, { progresso, rotulo: 'Contagem ' + c.aba })
    await registrar('contagem', arquivo, loja, L.length, referencia + ' · ' + c.aba)
    msgs.push(`${c.aba}: ${L.length} itens`)
  }
  return `Contagem ${referencia} importada (${msgs.join('; ')}). Uma contagem anterior com a mesma referência foi substituída.`
}


// R066 — Vendas por hora em VALOR: preenche dias que a TOTVS não mandou (só faturamento por produto e hora;
// sem quantidade, sem formas de pagamento). Só entra em dia que ainda não tem venda no banco.
async function importarR066(wb, det, arquivo, progresso, log) {
  const rows = linhasDe(wb.Sheets[det.aba])
  const h = achaCabecalho(rows, ['Loja', 'Codigo', 'Produto', 'Data', 'Total'])
  const cab = rows[h.linha]
  const colHora = {}
  cab.forEach((c, j) => { if (c !== null && c !== '' && /^\d{1,2}$/.test(String(c))) colHora[Number(c)] = j })
  const dados = rows.slice(h.linha + 1).filter((r) => /^\d+$/.test(limpo(r[h.idx.Loja])) && r[h.idx.Data] != null)
  const lojas = [...new Set(dados.map((r) => Number(limpo(r[h.idx.Loja]))))]
  // canal de cada produto pelo cadastro
  const canalProd = {}
  for (const l of lojas) {
    const prods = await selectAll('adm_produtos', (q) => q.eq('loja', l))
    prods.forEach((p) => { canalProd[l + '|' + p.codigo] = p.canal })
  }
  const canalDo = (l, cod, prod) => {
    const c = canalProd[l + '|' + cod]
    if (c) { const k = canalDe(c) || (String(c).toUpperCase().includes('DELIVERY') ? 'iFood' : null); if (k) return k }
    const p = String(prod).toUpperCase()
    if (p.startsWith('IF.') || p.startsWith('IF ')) return 'iFood'
    return 'Loja'
  }
  // dia que já tem venda: entra só o que falta (R066 menos o que já existe, por produto e hora)
  const dias = [...new Set(dados.map((r) => data(r[h.idx.Data])))].sort()
  const totR = {}
  dados.forEach((r) => { const k = Number(limpo(r[h.idx.Loja])) + '|' + data(r[h.idx.Data]); totR[k] = (totR[k] || 0) + (n(r[h.idx.Total]) || 0) })
  const jaTem = {}, existente = {}
  for (const l of lojas) {
    const ex = await selectAll('adm_vendas', (q) => q.eq('loja', l).gte('dia', dias[0]).lte('dia', dias[dias.length - 1]))
    ex.filter((v) => v.fonte !== 'R066 POR HORA').forEach((v) => { const k = l + '|' + v.dia; jaTem[k] = (jaTem[k] || 0) + Number(v.valor_total) })
    const it = await selectAll('adm_itens', (q) => q.eq('loja', l).gte('dia', dias[0]).lte('dia', dias[dias.length - 1]))
    it.filter((x) => !String(x.chave_item).startsWith('R066|')).forEach((x) => {
      const hr = Number(String(x.hora || '').slice(0, 2))
      const k = l + '|' + x.dia + '|' + x.codigo_produto + '|' + (isFinite(hr) ? hr : -1)
      existente[k] = (existente[k] || 0) + Number(x.valor_total || 0)
    })
  }
  const completo = new Set(Object.keys(jaTem).filter((k) => jaTem[k] >= 0.9 * (totR[k] || 0)))
  // taxa de serviço média do salão nas vendas reais (para estimar o total com serviço)
  const taxa = {}
  for (const l of lojas) {
    const vv = await selectAll('adm_vendas', (q) => q.eq('loja', l).eq('canal', 'Loja').gte('dia', '2026-12-01').lte('dia', '2026-12-28'))
    const it = vv.reduce((s, v) => s + Number(v.valor_itens || 0), 0), sv = vv.reduce((s, v) => s + Number(v.valor_servico || 0), 0)
    taxa[l] = it ? sv / it : 0.1
  }
  const I = [], V = {}, pulados = new Set(), parciais = new Set()
  dados.forEach((r) => {
    const l = Number(limpo(r[h.idx.Loja])), dia = data(r[h.idx.Data]), cod = int(r[h.idx.Codigo]), prod = txt(r[h.idx.Produto])
    if (completo.has(l + '|' + dia)) { pulados.add(l + '|' + dia); return }
    if (jaTem[l + '|' + dia]) parciais.add(l + '|' + dia)
    const canal = canalDo(l, cod, prod)
    const cv = 'R066|' + l + '|' + dia + '|' + canal
    for (const hr in colHora) {
      let v = n(r[colHora[hr]])
      if (!v) continue
      const ek = l + '|' + dia + '|' + cod + '|' + hr
      if (existente[ek]) { const usa = Math.min(v, existente[ek]); v -= usa; existente[ek] -= usa }
      v = Math.round(v * 100) / 100
      if (v <= 0) continue
      I.push({ chave_item: 'R066|' + l + '|' + dia + '|' + cod + '|' + hr, chave_venda: cv, loja: l, dia, canal, status_venda: 2,
        codigo_produto: cod, produto: prod, quantidade: null, valor_unitario: null, desconto: 0, acrescimo: 0, valor_total: v,
        hora: String(hr).padStart(2, '0') + ':00:00', garcom: null })
      const o = V[cv] || (V[cv] = { chave_venda: cv, loja: l, dia, canal, status_venda: 2, status: 'Concluída', valor_itens: 0, valor_servico: 0, valor_total: 0, descontos: 0, valor_troco: 0, fonte: 'R066 POR HORA' })
      o.valor_itens += v
    }
  })
  const VV = Object.values(V).map((o) => {
    const sv = o.canal === 'Loja' ? Math.round(o.valor_itens * taxa[o.loja] * 100) / 100 : 0
    return { ...o, valor_itens: Math.round(o.valor_itens * 100) / 100, valor_servico: sv, valor_total: Math.round((o.valor_itens + sv) * 100) / 100 }
  })
  log('Dias novos: ' + [...new Set(VV.map((v) => v.loja + '|' + v.dia))].join(', '))
  if (parciais.size) log('Dias que estavam pela metade (completei só o que faltava): ' + [...parciais].join(', '))
  if (pulados.size) log('Dias que já estavam completos (não mexi): ' + [...pulados].join(', '))
  await enviar('adm_vendas', VV, { upsert: true, onConflict: 'chave_venda', ignorar: true, progresso, rotulo: 'Vendas (por hora)' })
  await enviar('adm_itens', I, { upsert: true, onConflict: 'chave_item', ignorar: true, progresso, rotulo: 'Itens (por hora)' })
  for (const l of lojas) await registrar('r066', arquivo, l, I.filter((x) => x.loja === l).length, 'vendas por hora')
  return `${new Set(VV.map((v) => v.loja + '|' + v.dia)).size} dia(s) preenchido(s) com o R066 (${I.length} linhas de produto por hora). Serviço do salão estimado pela média real.` + (parciais.size ? ` ${parciais.size} dia(s) estavam pela metade e foram completados.` : '') + (pulados.size ? ` ${pulados.size} dia(s) já estavam completos.` : '')
}
