// Ferramenta genérica para relatórios GridView da TOTVS GDI (chefreports): preenche filtros, pede o Excel
// do "Salvar em Excel" na memória e devolve o conteúdo como CSV (separador ;). Não guarda nada em lugar nenhum.
window.__exportar = async function (params, lojas) {
  const dorme = (ms) => new Promise((r) => setTimeout(r, ms))
  const g = window.dataGrid
  let fr = null
  for (let i = 0; i < 60; i++) { fr = [...document.querySelectorAll('iframe')].find((f) => /FiltersEditor/.test(f.src) && f.offsetWidth); if (fr && fr.contentDocument && fr.contentDocument.querySelector('[name^="p"]')) break; await dorme(500) }
  if (!fr) throw new Error('janela de filtros não abriu')
  const d = fr.contentDocument, w = fr.contentWindow, $ = w.jQuery
  for (const [n, v] of Object.entries(params || {})) {
    const el = d.querySelector(`[name="${n}"]`); if (!el) throw new Error('campo ' + n + ' não existe')
    if (el.type === 'checkbox') el.checked = !!v
    else if (el.tagName === 'SELECT') { [...el.options].forEach((o) => { o.selected = [].concat(v).map(String).includes(o.value) }); try { $(el).multiselect('refresh') } catch (e) { /* */ } }
    else { try { $(el).datepicker('setDate', v) } catch (e) { /* */ } el.value = v }
    el.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  if (lojas) { const sel = d.querySelector('select[name="pLojas"]'); if (sel) { [...sel.options].forEach((o) => { o.selected = lojas.map(String).includes(o.value) }); try { $(sel).multiselect('refresh') } catch (e) { /* */ } sel.dispatchEvent(new w.Event('change', { bubbles: true })) } }
  d.querySelector('#toolBarFilterItem').click()
  for (let i = 0; i < 60 && fr.offsetWidth; i++) await dorme(500)
  const assin = () => g.GetPageCount() + '|' + [...document.querySelectorAll('tr[class*="dxgvGroupRow"], tr[class*="dxgvDataRow"]')].slice(0, 3).map((r) => r.innerText.trim()).join('/')
  for (let i = 0, ult = '', iguais = 0; i < 240 && iguais < 6; i++) { await dorme(500); const a = assin(); if (a === ult && !g.InCallback()) iguais++; else { iguais = 0; ult = a } }
  let buf = null, st = 0
  for (let t = 1; t <= 4 && !buf; t++) {
    let form = null; const orig = HTMLFormElement.prototype.submit; HTMLFormElement.prototype.submit = function () { form = this }
    try { const it = [...document.querySelectorAll('a,li')].find((e) => e.textContent.trim() === 'Salvar em Excel'); (it.querySelector('a') || it).click(); for (let i = 0; i < 120 && !form; i++) await dorme(250) } finally { HTMLFormElement.prototype.submit = orig }
    if (!form) { await dorme(3000); continue }
    const corpo = (form.enctype || '').toLowerCase().includes('multipart') ? new FormData(form) : new URLSearchParams(new FormData(form))
    const r = await fetch(form.action, { method: 'POST', body: corpo, credentials: 'include' }); st = r.status
    if (r.ok) buf = await r.arrayBuffer(); else await dorme(4000 * t)
  }
  if (!buf) throw new Error('a TOTVS não devolveu o Excel (' + st + ')')
  if (!window.XLSX) await new Promise((ok, erro) => { const s = document.createElement('script'); s.src = 'https://dash-chefweb.vercel.app/xlsx.full.min.js'; s.onload = ok; s.onerror = erro; document.head.appendChild(s) })
  const wb = XLSX.read(buf, { type: 'array' })
  return XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]], { FS: ';', blankrows: false })
}
window.__salvarTexto = function (nome, texto) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + texto], { type: 'text/csv;charset=utf-8' })); a.download = nome; document.body.appendChild(a); a.click(); a.remove()
  return nome + ' (' + texto.split('\n').length + ' linhas)'
}
window.__filtros = function () {
  const fr = [...document.querySelectorAll('iframe')].find((f) => /FiltersEditor/.test(f.src)); const d = fr && fr.contentDocument
  return d ? [...d.querySelectorAll('[name^="p"]')].map((e) => e.name + ':' + e.type + (e.tagName === 'SELECT' ? '[' + [...e.options].map((o) => o.value + '=' + o.textContent.trim()).join(',') + ']' : '=' + e.value)) : 'sem janela de filtros'
}
// roda um relatório para cada loja e salva um CSV por loja em Downloads
window.__rodarLojas = async function (prefixo, params, lojas) {
  const nomes = { 1: 'SUSHI', 2: 'NOLA' }, msgs = []
  for (const l of lojas) {
    if (msgs.length) { // recarrega para a janela de filtros abrir de novo
      return msgs.concat('RECARREGUE e rode de novo para a loja ' + l)
    }
    const csv = await window.__exportar(params, [l])
    msgs.push(window.__salvarTexto(`${prefixo}_${nomes[l]}.csv`, csv))
  }
  return msgs
}
