// Roda DENTRO da aba do relatório "Compras de Produtos Diarias" (chefreports.chef.totvs.com.br/DataView/GridView/Template/553),
// com o usuário já logado. Para uma loja (1 = SUSHI LEBLON, 2 = NOLA) e um período:
// preenche os filtros (iframe FiltersEditor), filtra, lê todas as páginas da grade e grava em adm_compras
// (apaga o período daquela loja antes, para não duplicar). Devolve um resumo curto.
// Uso: definir LOJA, INI e FIM (dd/mm/aaaa) na primeira linha e executar o arquivo inteiro.
async function coletarCompras(LOJA, INI, FIM) {
  const SUPA = 'https://qnoubpzzlvteezfsvpmi.supabase.co/rest/v1/adm_compras'
  const KEY = 'sb_publishable_fmOhjHKKriej3N3Vf9cVVA_Scw4606I'
  const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }
  const dorme = (ms) => new Promise((r) => setTimeout(r, ms))
  const iso = (s) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s); return m ? `${m[3]}-${m[2]}-${m[1]}` : null }
  const num = (s) => { const x = Number(String(s).replace(/\./g, '').replace(',', '.')); return isFinite(x) ? x : null }
  const g = window.dataGrid
  if (!g) return 'ERRO: grade do relatório não encontrada nesta aba'
  const esperaGrade = async () => { await dorme(400); for (let i = 0; i < 300 && g.InCallback(); i++) await dorme(300) }
  // assinatura da grade (páginas + primeiras linhas) para saber quando ela terminou de trocar
  const assinatura = () => g.GetPageCount() + '|' + g.GetPageIndex() + '|' + [...document.querySelectorAll('tr[class*="dxgvDataRow"], tr[class*="dxgvGroupRow"]')].slice(0, 4).map((r) => r.innerText.trim()).join('/')
  const esperaTroca = async (antes) => {
    for (let i = 0; i < 120 && assinatura() === antes; i++) await dorme(500)   // até 60s para começar a mudar
    let ult = assinatura(), iguais = 0
    for (let i = 0; i < 120 && iguais < 4; i++) { await dorme(500); const a = assinatura(); if (a === ult && !g.InCallback()) iguais++; else { iguais = 0; ult = a } }
  }

  // 1) abre a janela de filtros se estiver fechada
  const iframeVisivel = () => { const f = document.querySelector('iframe[src*="FiltersEditor"]'); return f && f.offsetWidth > 0 ? f : null }
  // a janela de filtros abre sozinha quando a página do relatório carrega (abrir a página de novo para cada loja)
  let fr = null
  for (let i = 0; i < 60 && !(fr = iframeVisivel()); i++) await dorme(500)
  if (!fr) return 'ERRO: a janela de filtros não abriu (recarregue a página do relatório e rode de novo)'
  let d = null
  for (let i = 0; i < 60; i++) { d = fr.contentDocument; if (d && d.querySelector('[name="pDataInicial"]') && fr.contentWindow.jQuery) break; await dorme(500) }
  const w = fr.contentWindow, $ = w.jQuery
  if (!d.querySelector('[name="pDataInicial"]')) return 'ERRO: campos de data não encontrados'

  // 2) datas e loja
  for (const [nome, v] of [['pDataInicial', INI], ['pDataFinal', FIM]]) {
    const el = d.querySelector(`[name="${nome}"]`)
    try { $(el).datepicker && $(el).datepicker('setDate', v) } catch (e) { /* ignora */ }
    el.value = v
    el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  const sel = d.querySelector('select[name="pLojas"]')
  try { $(sel).multiselect('deselectAll', false); $(sel).multiselect('select', [String(LOJA)]); $(sel).multiselect('refresh') } catch (e) {
    ;[...sel.options].forEach((o) => { o.selected = o.value === String(LOJA) })
  }
  const marcadas = [...sel.options].filter((o) => o.selected).map((o) => o.value)
  if (marcadas.length !== 1 || marcadas[0] !== String(LOJA)) return 'ERRO: não consegui marcar só a loja ' + LOJA + ' (' + marcadas.join(',') + ')'
  if (d.querySelector('[name="pDataInicial"]').value !== INI || d.querySelector('[name="pDataFinal"]').value !== FIM) return 'ERRO: datas não ficaram preenchidas'

  // 3) filtrar
  const antesFiltro = assinatura()
  d.querySelector('#toolBarFilterItem').click()
  for (let i = 0; i < 40 && iframeVisivel(); i++) await dorme(500)
  await esperaTroca(antesFiltro)

  // 4) lê todas as páginas (linhas de grupo "Data: dd/mm/aaaa" + linhas de dados com as 6 últimas colunas)
  const linhas = []
  let dataAtual = null
  const total = g.GetPageCount()
  for (let p = 0; p < total; p++) {
    if (g.GetPageIndex() !== p) { const antes = assinatura(); g.GotoPage(p); await esperaTroca(antes) }
    for (const r of document.querySelectorAll('tr')) {
      if (/dxgvGroupRow/.test(r.className)) { const x = iso(r.innerText); if (x) dataAtual = x; continue }
      if (!/dxgvDataRow/.test(r.className)) continue
      const c = [...r.cells].slice(-6).map((x) => x.innerText.trim())
      const cod = parseInt(c[0], 10)
      if (!Number.isFinite(cod) || !dataAtual) continue
      linhas.push({ loja: LOJA, data: dataAtual, codigo: cod, produto: c[1] || null, fornecedor: c[2] || null,
        qtde: num(c[3]), un: c[4] || null, valor: num(c[5]), arquivo: 'tarefa:' + INI + '-' + FIM })
    }
  }
  const a = iso(INI), b = iso(FIM)
  const dentro = linhas.filter((l) => l.data >= a && l.data <= b)
  if (!dentro.length) return `loja ${LOJA}: nenhuma compra entre ${INI} e ${FIM} (nada gravado)`

  // 5) grava: apaga o período da loja e insere de novo
  const del = await fetch(`${SUPA}?loja=eq.${LOJA}&data=gte.${a}&data=lte.${b}`, { method: 'DELETE', headers: H })
  if (!del.ok) return 'ERRO ao apagar período antigo: ' + del.status + ' ' + (await del.text()).slice(0, 200)
  for (let i = 0; i < dentro.length; i += 500) {
    const ins = await fetch(SUPA, { method: 'POST', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify(dentro.slice(i, i + 500)) })
    if (!ins.ok) return 'ERRO ao gravar: ' + ins.status + ' ' + (await ins.text()).slice(0, 200)
  }
  const soma = dentro.reduce((s, l) => s + (l.valor || 0), 0)
  return `OK loja ${LOJA}: ${dentro.length} compras gravadas de ${INI} a ${FIM} (${total} páginas), total R$ ${soma.toFixed(2)}`
}

// Para não estourar o tempo de uma chamada, a coleta roda em segundo plano:
//   iniciarColeta([2, 1], 'dd/mm/aaaa', 'dd/mm/aaaa')  → começa
//   window.__coleta                                   → acompanha ({ fim, msgs })
function iniciarColeta(lojas, INI, FIM) {
  window.__coleta = { fim: false, msgs: [] }
  ;(async () => {
    for (const l of lojas) {
      try { window.__coleta.msgs.push(await coletarCompras(l, INI, FIM)) } catch (e) { window.__coleta.msgs.push('ERRO loja ' + l + ': ' + e.message) }
    }
    window.__coleta.fim = true
  })()
  return 'coleta iniciada'
}
