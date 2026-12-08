// Robô: baixa o relatório "Compras de Produtos Diarias" (R016) do ChefWeb para cada loja
// e grava em adm_compras (substitui o período baixado). Roda no GitHub Actions todo dia.
//
// Segredos (Settings → Secrets → Actions): TOTVS_USUARIO, TOTVS_SENHA e, se o login pedir, TOTVS_SERIAL.
// Variáveis opcionais: DIAS (padrão 10) = quantos dias para trás baixar (pega notas lançadas com atraso).
import { chromium } from 'playwright'
import * as XLSX from 'xlsx'
import { createClient } from '@supabase/supabase-js'
import fs from 'node:fs'

const SUPA_URL = 'https://qnoubpzzlvteezfsvpmi.supabase.co'
const SUPA_KEY = 'sb_publishable_fmOhjHKKriej3N3Vf9cVVA_Scw4606I'
const CHEF = 'https://chefwebcloud.chef.totvs.com.br'
const RELATORIO = CHEF + '/Relatorios/Relatorio/Executar?url=https://chefreports.chef.totvs.com.br/DataView/GridView/Template/553'
const LOJAS = [{ id: 2, nome: 'NOLA' }, { id: 1, nome: 'SUSHI LEBLON' }]
const DIAS = Number(process.env.DIAS || 10)
const PASTA = 'robo-saida'
fs.mkdirSync(PASTA, { recursive: true })

const sb = createClient(SUPA_URL, SUPA_KEY)
let passo = 0
const foto = async (pg, nome) => { try { await pg.screenshot({ path: `${PASTA}/${String(++passo).padStart(2, '0')}-${nome}.png`, fullPage: true }) } catch { /* ignora */ } }
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

// datas no fuso de São Paulo
const hojeSP = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
const ddmmaaaa = (d) => String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear()
const isoDe = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')

async function login(pg) {
  await pg.goto(CHEF, { waitUntil: 'networkidle', timeout: 90000 })
  await foto(pg, 'pagina-login')
  const inputs = await pg.$$eval('input', (els) => els.map((e) => ({ type: e.type, name: e.name, id: e.id, ph: e.placeholder, visivel: !!(e.offsetWidth || e.offsetHeight) })))
  log('campos na tela de login:', JSON.stringify(inputs.filter((i) => i.visivel)))
  const preencher = async (re, valor) => {
    if (!valor) return false
    for (const i of inputs.filter((x) => x.visivel && x.type !== 'hidden' && x.type !== 'checkbox' && x.type !== 'submit')) {
      if (re.test([i.name, i.id, i.ph].join(' '))) {
        await pg.fill(i.id ? `[id="${i.id}"]` : `input[name="${i.name}"]`, valor); return true
      }
    }
    return false
  }
  await preencher(/serial|cliente|empresa|c[oó]digo|conta/i, process.env.TOTVS_SERIAL)
  if (!(await preencher(/usu|user|login|email/i, process.env.TOTVS_USUARIO))) {
    // primeiro campo de texto visível
    await pg.locator('input[type="text"]:visible, input[type="email"]:visible').first().fill(process.env.TOTVS_USUARIO)
  }
  await pg.locator('input[type="password"]:visible').first().fill(process.env.TOTVS_SENHA)
  await foto(pg, 'login-preenchido')
  const botao = pg.locator('button[type="submit"]:visible, input[type="submit"]:visible, button:has-text("Entrar"):visible, button:has-text("Acessar"):visible').first()
  await botao.click()
  await pg.waitForLoadState('networkidle').catch(() => {})
  await pg.waitForTimeout(2000)
  // tela "Escolha o ambiente": botão #seletorAmbiente abre o painel com a lista #listaAmbientes;
  // clicar numa loja preenche os campos escondidos domainID/coDomainID; depois "Acessar ambiente" (#btnEntrar)
  const passoAmb = pg.locator('section[data-passo="ambiente"]')
  await passoAmb.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {})
  if (await passoAmb.isVisible().catch(() => false)) {
    const pref = new RegExp(process.env.TOTVS_AMBIENTE || 'SUSHI LEBLON|SUSHI|NOLA', 'i')
    await pg.locator('#seletorAmbiente').click()
    const itens = pg.locator('#listaAmbientes li')
    await itens.first().waitFor({ state: 'visible', timeout: 30000 })
    const textos = (await itens.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
    log('ambientes:', JSON.stringify(textos))
    let k = textos.findIndex((t) => pref.test(t))
    if (k < 0) k = 0
    await itens.nth(k).click()
    await pg.waitForTimeout(800)
    log('ambiente escolhido:', textos[k], '| domainID preenchido:', !!(await pg.locator('#domainID').inputValue().catch(() => '')))
    await foto(pg, 'ambiente-escolhido')
    await pg.locator('#btnEntrar').click()
  }
  // espera sair da tela de login (até 60s)
  await pg.waitForURL((u) => !/\/Login/i.test(u.pathname), { timeout: 60000 }).catch(() => {})
  await pg.waitForLoadState('networkidle').catch(() => {})
  await foto(pg, 'depois-login')
  if (/\/Login/i.test(new URL(pg.url()).pathname)) {
    const msg = (await pg.locator('.alert, .validation-summary-errors, .field-validation-error, .text-danger, .toast, [role="alert"]').allInnerTexts().catch(() => [])).join(' | ').trim()
    log('texto da tela depois do login:', (await pg.locator('body').innerText()).slice(0, 600).replace(/\s+/g, ' '))
    throw new Error('Login não passou' + (msg ? ': ' + msg : ' (continua na tela de login)') + '. Veja as fotos.')
  }
  log('login ok:', pg.url())
}

async function abrirRelatorio(ctx, pg) {
  // o ChefWeb abre a GDI (chefreports) às vezes na mesma aba, às vezes em outra
  const nova = ctx.waitForEvent('page', { timeout: 60000 }).catch(() => null)
  await pg.goto(RELATORIO, { waitUntil: 'networkidle', timeout: 90000 })
  let gdi = pg
  const outra = await nova
  if (outra) gdi = outra
  await gdi.waitForURL(/chefreports/, { timeout: 90000 }).catch(() => {})
  await gdi.waitForLoadState('networkidle').catch(() => {})
  log('páginas abertas:', ctx.pages().map((p) => p.url().split('?')[0]).join(' , '))
  // se o relatório abriu em outra aba, usa a aba do chefreports
  const rel = ctx.pages().find((p) => /chefreports/.test(p.url()))
  if (rel) gdi = rel
  await filtros(gdi)
  await foto(gdi, 'relatorio-aberto')
  return gdi
}

// os filtros ficam num iframe (/DataView/GridView/FiltersEditor) dentro de uma janela modal
async function filtros(gdi, abrir = false) {
  const achar = () => gdi.frames().find((f) => /FiltersEditor/i.test(f.url()))
  const visivel = () => gdi.locator('iframe[src*="FiltersEditor"]').first().isVisible().catch(() => false)
  if (abrir && !(await visivel())) {
    await gdi.locator('button:has-text("Atualizar")').first().click()
  }
  let fr
  for (let t = 0; t < 60; t++) { fr = achar(); if (fr && await visivel()) break; await gdi.waitForTimeout(1000) }
  if (!fr) throw new Error('janela de filtros (FiltersEditor) não apareceu; páginas: ' + gdi.frames().map((f) => f.url().split('?')[0]).join(' , '))
  await fr.locator('[name="pDataInicial"]').waitFor({ state: 'attached', timeout: 60000 })
  return fr
}

async function baixarLoja(gdi, loja, ini, fim) {
  let fr = await filtros(gdi, true)
  // datas e loja direto nos campos do formulário (datepicker + bootstrap-multiselect com jQuery)
  const ok = await fr.evaluate(({ di, df, lojaId }) => {
    const $ = window.jQuery
    const set = (nome, v) => {
      const el = document.querySelector(`[name="${nome}"]`)
      el.value = v
      try { $(el).datepicker && $(el).datepicker('setDate', v) } catch (e) { /* ignora */ }
      el.value = v
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
      return el.value
    }
    const a = set('pDataInicial', di), b = set('pDataFinal', df)
    const sel = document.querySelector('select[name="pLojas"]')
    try { $(sel).multiselect('deselectAll', false); $(sel).multiselect('select', [String(lojaId)]); $(sel).multiselect('refresh') } catch (e) {
      ;[...sel.options].forEach((o) => { o.selected = o.value === String(lojaId) })
    }
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    return { a, b, lojas: [...sel.options].filter((o) => o.selected).map((o) => o.value), botao: (document.querySelector('.multiselect.dropdown-toggle') || {}).textContent }
  }, { di: ddmmaaaa(ini), df: ddmmaaaa(fim), lojaId: loja.id })
  log(loja.nome, 'filtro:', JSON.stringify(ok))
  if (ok.lojas.length !== 1 || ok.lojas[0] !== String(loja.id)) throw new Error('não consegui marcar só a loja ' + loja.nome + ': ' + JSON.stringify(ok.lojas))
  await foto(gdi, `filtro-${loja.nome}`)
  await fr.locator('#toolBarFilterItem').click()
  await gdi.waitForLoadState('networkidle').catch(() => {})
  await gdi.waitForTimeout(6000)
  await foto(gdi, `grade-${loja.nome}`)
  // Imprimir ▸ Salvar em Excel (na página, fora do iframe)
  const imprimir = gdi.locator('button:has-text("Imprimir")').first()
  await imprimir.locator('xpath=following-sibling::button[1]').click()
  await gdi.waitForTimeout(500)
  const [down] = await Promise.all([
    gdi.context().waitForEvent('download', { timeout: 180000 }),
    gdi.locator('text=Salvar em Excel').first().click(),
  ])
  const arq = `${PASTA}/R016-${loja.nome.replace(' ', '_')}-${isoDe(ini)}_${isoDe(fim)}.xlsx`
  await down.saveAs(arq)
  log(loja.nome, 'baixado:', arq)
  return arq
}

// ── leitura do Excel (aceita "Data" como coluna ou como linha de grupo "Data: dd/mm/aaaa") ──
const limpo = (v) => (v == null ? '' : String(v).trim())
function dataIso(v) {
  if (v == null || v === '') return null
  if (typeof v === 'number') { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v + 1e-7) * 86400000); return d.toISOString().slice(0, 10) }
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v)); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  const m2 = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v)); return m2 ? m2[0] : null
}
const num = (v) => { if (v == null || v === '') return null; if (typeof v === 'number') return v; const s = String(v).replace(/\./g, '').replace(',', '.'); const x = Number(s); return isFinite(x) ? x : null }

function lerCompras(arq, loja) {
  const wb = XLSX.read(fs.readFileSync(arq), { dense: true })
  const out = []
  for (const nome of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: null, blankrows: false })
    let h = null, dataAtual = null
    for (const r of rows) {
      const cel = (r || []).map(limpo)
      const grupo = cel.map((c) => /^Data\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4})/.exec(c)).find(Boolean)
      if (grupo) { dataAtual = dataIso(grupo[1]); continue }
      if (!h && ['Codigo', 'Produto', 'Fornecedor', 'Qtde', 'Valor'].every((k) => cel.includes(k))) {
        h = {}; cel.forEach((k, j) => { if (k && !(k in h)) h[k] = j }); continue
      }
      if (!h) continue
      const cod = parseInt(r[h.Codigo], 10)
      if (!Number.isFinite(cod)) continue
      const d = h.Data != null ? dataIso(r[h.Data]) || dataAtual : dataAtual
      if (!d) continue
      out.push({ loja, data: d, codigo: cod, produto: limpo(r[h.Produto]) || null, fornecedor: limpo(r[h.Fornecedor]) || null,
        qtde: num(r[h.Qtde]), un: h.Un != null ? limpo(r[h.Un]) || null : null, valor: num(r[h.Valor]), arquivo: 'robo:' + arq.split('/').pop() })
    }
  }
  return out
}

async function gravar(loja, ini, fim, linhas, arq) {
  const a = isoDe(ini), b = isoDe(fim)
  const { error: e1 } = await sb.from('adm_compras').delete().eq('loja', loja).gte('data', a).lte('data', b)
  if (e1) throw e1
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await sb.from('adm_compras').insert(linhas.slice(i, i + 500))
    if (error) throw error
  }
  await sb.from('adm_importacoes').insert({ tipo: 'r016', arquivo: 'robo:' + arq.split('/').pop(), loja, linhas: linhas.length, detalhe: `${a} a ${b} (robô)` }).then(() => {}, () => {})
  log(`loja ${loja}: ${linhas.length} compras gravadas (${a} a ${b}), R$ ${linhas.reduce((s, x) => s + (x.valor || 0), 0).toFixed(2)}`)
}

async function main() {
  if (!process.env.TOTVS_USUARIO || !process.env.TOTVS_SENHA) throw new Error('Faltam os segredos TOTVS_USUARIO e TOTVS_SENHA no GitHub')
  const fim = hojeSP(), ini = new Date(fim); ini.setDate(ini.getDate() - DIAS)
  log(`baixando compras de ${ddmmaaaa(ini)} a ${ddmmaaaa(fim)}`)
  const br = await chromium.launch()
  const ctx = await br.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
  const pg = await ctx.newPage()
  let gdi = pg
  try {
    await login(pg)
    gdi = await abrirRelatorio(ctx, pg)
    const erros = []
    // o relatório aceita no máximo 30 dias por consulta: divide em blocos
    const blocos = []
    for (let a = new Date(ini); a <= fim; ) {
      const b = new Date(a); b.setDate(b.getDate() + 29)
      blocos.push([new Date(a), b > fim ? new Date(fim) : b])
      a = new Date(b); a.setDate(a.getDate() + 1)
    }
    for (const loja of LOJAS) {
      for (const [bi, bf] of blocos) {
        try {
          const arq = await baixarLoja(gdi, loja, bi, bf)
          const linhas = lerCompras(arq, loja.id)
          if (!linhas.length) { log(loja.nome, ddmmaaaa(bi), '-', ddmmaaaa(bf), ': nenhuma compra (nada gravado)'); continue }
          await gravar(loja.id, bi, bf, linhas.filter((l) => l.data >= isoDe(bi) && l.data <= isoDe(bf)), arq)
        } catch (e) { erros.push(`${loja.nome} ${ddmmaaaa(bi)}: ${e.message}`); log('ERRO', loja.nome, e.message); await foto(gdi, 'erro-' + loja.nome) }
      }
    }
    if (erros.length) throw new Error(erros.join(' | '))
  } catch (e) {
    await foto(gdi, 'erro-final'); throw e
  } finally { await br.close() }
}

main().then(() => log('fim'), (e) => { console.error('FALHOU:', e.message); process.exit(1) })
