// Coletor de compras (R016 "Compras de Produtos Diarias") que roda DENTRO da aba do relatório da TOTVS:
//   https://chefreports.chef.totvs.com.br/DataView/GridView/Template/553  (usuário já logado)
// Para uma loja (1 = SUSHI LEBLON, 2 = NOLA) e um período (dd/mm/aaaa):
//   1. preenche os filtros (janela que abre sozinha ao carregar a página) e filtra
//   2. pede o mesmo Excel do botão "Imprimir ▸ Salvar em Excel", mas guarda o arquivo na memória (não vai para Downloads)
//   3. lê o Excel e grava em adm_compras, substituindo o período daquela loja
// Uso (uma loja por carregamento da página):
//   iniciarColeta(2, '28/11/2026', '08/12/2026')  → começa em segundo plano
//   window.__coleta                              → { fim, msg }
async function coletarCompras(LOJA, INI, FIM) {
  const SUPA = 'https://qnoubpzzlvteezfsvpmi.supabase.co/rest/v1/adm_compras'
  const KEY = 'sb_publishable_fmOhjHKKriej3N3Vf9cVVA_Scw4606I'
  const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }
  const dorme = (ms) => new Promise((r) => setTimeout(r, ms))
  const iso = (s) => { const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s)); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null }
  const num = (v) => { if (v == null || v === '') return null; if (typeof v === 'number') return v; const x = Number(String(v).replace(/\./g, '').replace(',', '.')); return isFinite(x) ? x : null }
  const g = window.dataGrid
  if (!g) return 'ERRO: esta aba não é o relatório Compras de Produtos Diarias'

  // 1) filtros
  let fr = null
  for (let i = 0; i < 60; i++) {
    fr = [...document.querySelectorAll('iframe')].find((f) => /FiltersEditor/.test(f.src) && f.offsetWidth)
    if (fr && fr.contentDocument && fr.contentDocument.querySelector('[name="pDataInicial"]') && fr.contentWindow.jQuery) break
    await dorme(500)
  }
  if (!fr) return 'ERRO: a janela de filtros não abriu (recarregue a página do relatório)'
  const d = fr.contentDocument, w = fr.contentWindow, $ = w.jQuery
  for (const [nome, v] of [['pDataInicial', INI], ['pDataFinal', FIM]]) {
    const el = d.querySelector(`[name="${nome}"]`)
    try { $(el).datepicker('setDate', v) } catch (e) { /* ignora */ }
    el.value = v
    el.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  const sel = d.querySelector('select[name="pLojas"]')
  ;[...sel.options].forEach((o) => { o.selected = o.value === String(LOJA) })
  try { $(sel).multiselect('refresh') } catch (e) { /* ignora */ }
  sel.dispatchEvent(new w.Event('change', { bubbles: true }))
  const marcadas = [...sel.options].filter((o) => o.selected).map((o) => o.value)
  if (marcadas.join() !== String(LOJA)) return 'ERRO: não consegui marcar só a loja ' + LOJA
  if (d.querySelector('[name="pDataInicial"]').value !== INI || d.querySelector('[name="pDataFinal"]').value !== FIM) return 'ERRO: as datas não ficaram preenchidas'
  d.querySelector('#toolBarFilterItem').click()
  for (let i = 0; i < 60 && fr.offsetWidth; i++) await dorme(500)
  await dorme(800)
  for (let i = 0; i < 240 && g.InCallback(); i++) await dorme(500)
  await dorme(1500)

  // espera a grade assentar: sem callback e com o conteúdo parado por ~3s
  const assin = () => g.GetPageCount() + '|' + [...document.querySelectorAll('tr[class*="dxgvGroupRow"], tr[class*="dxgvDataRow"]')].slice(0, 3).map((r) => r.innerText.trim()).join('/')
  for (let i = 0, ult = '', iguais = 0; i < 120 && iguais < 6; i++) { await dorme(500); const a = assin(); if (a === ult && !g.InCallback()) iguais++; else { iguais = 0; ult = a } }

  // 2) pede o Excel: intercepta o formulário que o "Salvar em Excel" envia e faz o pedido por conta própria.
  //    Se a TOTVS recusar (ex.: grade ainda atualizando), espera e tenta de novo (até 4 vezes).
  let buf = null, ultimoStatus = 0
  for (let tentativa = 1; tentativa <= 4 && !buf; tentativa++) {
    let form = null
    const original = HTMLFormElement.prototype.submit
    HTMLFormElement.prototype.submit = function () { form = this }
    try {
      const item = [...document.querySelectorAll('a,li')].find((e) => e.textContent.trim() === 'Salvar em Excel')
      if (!item) return 'ERRO: opção "Salvar em Excel" não encontrada'
      ;(item.querySelector('a') || item).click()
      for (let i = 0; i < 120 && !form; i++) await dorme(250)
    } finally { HTMLFormElement.prototype.submit = original }
    if (!form) { await dorme(3000); continue }
    const corpo = (form.enctype || '').toLowerCase().includes('multipart') ? new FormData(form) : new URLSearchParams(new FormData(form))
    const resp = await fetch(form.action, { method: 'POST', body: corpo, credentials: 'include' })
    ultimoStatus = resp.status
    if (resp.ok) buf = await resp.arrayBuffer()
    else await dorme(4000 * tentativa)
  }
  if (!buf) return 'ERRO: a TOTVS não devolveu o Excel (' + ultimoStatus + ') depois de 4 tentativas'

  // 3) lê o Excel
  if (!window.XLSX) await new Promise((ok, erro) => { const s = document.createElement('script'); s.src = 'https://dash-chefweb.vercel.app/xlsx.full.min.js'; s.onload = ok; s.onerror = () => erro(new Error('leitor de Excel não carregou')); document.head.appendChild(s) })
  const wb = window.XLSX.read(buf, { type: 'array' })
  const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null, blankrows: false })
  const topo = rows.slice(0, 8).map((r) => (r || []).filter((x) => x != null).join(' ')).join(' | ')
  const lojaTopo = /Lojas?\s*:\s*(\d+)/.exec(topo)
  if (!lojaTopo || lojaTopo[1] !== String(LOJA)) return 'ERRO: o Excel não é da loja ' + LOJA + ' (' + topo.slice(0, 200) + ')'
  let h = null, dataAtual = null
  const linhas = []
  for (const r of rows) {
    const cel = (r || []).map((x) => (x == null ? '' : String(x).trim()))
    const grupo = cel.map((c) => /^Data\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4})/.exec(c)).find(Boolean)
    if (grupo) { dataAtual = iso(grupo[1]); continue }
    if (!h && ['Codigo', 'Produto', 'Fornecedor', 'Qtde', 'Valor'].every((k) => cel.includes(k))) { h = {}; cel.forEach((k, j) => { if (k && !(k in h)) h[k] = j }); continue }
    if (!h || !dataAtual) continue
    // o título mesclado às vezes fica uma coluna à esquerda do dado: usa a coluna seguinte se a do título estiver vazia
    const v = (k) => { const j = h[k]; if (j == null) return null; return r[j] != null && r[j] !== '' ? r[j] : r[j + 1] }
    const cod = parseInt(v('Codigo'), 10)
    if (!Number.isFinite(cod)) continue
    linhas.push({ loja: LOJA, data: dataAtual, codigo: cod, produto: v('Produto') || null, fornecedor: v('Fornecedor') || null,
      qtde: num(v('Qtde')), un: v('Un') || null, valor: num(v('Valor')), arquivo: 'tarefa:' + INI + '-' + FIM })
  }
  const a = iso(INI), b = iso(FIM)
  const dentro = linhas.filter((l) => l.data >= a && l.data <= b)
  if (!dentro.length) return `loja ${LOJA}: nenhuma compra entre ${INI} e ${FIM} (nada gravado)`

  // 4) grava: apaga o período daquela loja e insere de novo
  const del = await fetch(`${SUPA}?loja=eq.${LOJA}&data=gte.${a}&data=lte.${b}`, { method: 'DELETE', headers: H })
  if (!del.ok) return 'ERRO ao apagar o período antigo: ' + del.status + ' ' + (await del.text()).slice(0, 200)
  for (let i = 0; i < dentro.length; i += 500) {
    const ins = await fetch(SUPA, { method: 'POST', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify(dentro.slice(i, i + 500)) })
    if (!ins.ok) return 'ERRO ao gravar: ' + ins.status + ' ' + (await ins.text()).slice(0, 200)
  }
  const soma = dentro.reduce((s, l) => s + (l.valor || 0), 0)
  return `OK loja ${LOJA}: ${dentro.length} compras de ${INI} a ${FIM}, total R$ ${soma.toFixed(2)}`
}

function iniciarColeta(LOJA, INI, FIM) {
  window.__coleta = { fim: false, msg: '' }
  coletarCompras(LOJA, INI, FIM).then((m) => { window.__coleta = { fim: true, msg: m } }, (e) => { window.__coleta = { fim: true, msg: 'ERRO: ' + e.message } })
  return 'coleta iniciada'
}
