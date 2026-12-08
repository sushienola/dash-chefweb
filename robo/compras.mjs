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
  // tela "Escolha o ambiente": escolhe o ambiente (o primeiro, ou o que tiver o serial/nome) e clica "Acessar ambiente"
  if (await pg.getByText(/Selecione o ambiente|Escolha o ambiente/i).first().isVisible().catch(() => false)) {
    await foto(pg, 'escolha-ambiente')
    const pref = new RegExp(process.env.TOTVS_AMBIENTE || 'SUSHI LEBLON|SUSHI|NOLA', 'i')
    // a lista de ambientes é carregada depois que a tela abre: espera até ter opções (20s)
    await pg.waitForFunction(() => [...document.querySelectorAll('select')].some((s) => s.options.length > 1), null, { timeout: 20000 }).catch(() => {})
    await pg.waitForTimeout(1000)
    log('html da escolha de ambiente:', (await pg.locator('form, main, body').first().innerHTML()).replace(/\s+/g, ' ').slice(0, 3000))
    const sel = pg.locator('select').filter({ has: pg.locator('option') }).first()
    if (await sel.count() && (await sel.locator('option').count()) > 0) {
      const ops = await sel.locator('option').evaluateAll((os) => os.map((o) => ({ v: o.value, t: o.textContent.trim() })))
      log('ambientes:', JSON.stringify(ops))
      const validas = ops.filter((o) => o.v && !/selecione/i.test(o.t))
      const alvo = validas.find((o) => pref.test(o.t)) || validas[0]
      if (alvo) {
        await sel.selectOption(alvo.v, { force: true }).catch(async () => {
          await sel.evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })) }, alvo.v)
        })
        log('ambiente escolhido:', alvo.t)
      }
    } else {
      // lista/combobox customizado
      const combo = pg.locator('[role="combobox"]:visible, .select2-selection:visible, .dropdown-toggle:visible, input[placeholder*="mbiente"]:visible').first()
      if (await combo.count()) { await combo.click(); await pg.waitForTimeout(800) }
      const opcoes = pg.locator('[role="option"]:visible, .select2-results__option:visible, .dropdown-menu:visible li:visible, li[data-value]:visible')
      const n = await opcoes.count()
      const textos = []
      for (let i = 0; i < n; i++) textos.push((await opcoes.nth(i).innerText()).trim())
      log('ambientes:', JSON.stringify(textos))
      let k = textos.findIndex((t) => pref.test(t) && !/selecione/i.test(t))
      if (k < 0) k = textos.findIndex((t) => t && !/selecione/i.test(t))
      if (k >= 0) await opcoes.nth(k).click()
      else {
        // pode ser uma lista de cartões/botões de ambiente: clica no primeiro que não é o "Acessar"
        const cartao = pg.locator('.ambiente:visible, [class*="ambiente"]:visible, [class*="environment"]:visible').first()
        if (await cartao.count()) await cartao.click()
      }
    }
    await pg.waitForTimeout(800)
    await foto(pg, 'ambiente-escolhido')
    await pg.locator('button:has-text("Acessar"):visible, a:has-text("Acessar"):visible, input[value*="Acessar"]:visible').first().click()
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
  const nova = ctx.waitForEvent('page', { timeout: 20000 }).catch(() => null)
  await pg.goto(RELATORIO, { waitUntil: 'networkidle', timeout: 90000 })
  let gdi = pg
  const outra = await nova
  if (outra) gdi = outra
  await gdi.waitForURL(/chefreports/, { timeout: 90000 }).catch(() => {})
  await gdi.waitForLoadState('networkidle').catch(() => {})
  await gdi.locator('text=Data Inicial').first().waitFor({ timeout: 90000 })
  await foto(gdi, 'relatorio-aberto')
  return gdi
}

async function campoData(gdi, rotulo) {
  // input logo abaixo do rótulo
  const bloco = gdi.locator(`xpath=//*[normalize-space(text())="${rotulo}"]/following::input[1]`).first()
  return bloco
}

async function baixarLoja(gdi, loja, ini, fim) {
  // filtros: se o painel não estiver aberto, abre pelo "Atualizar"
  if (!(await gdi.locator('text=Data Inicial').first().isVisible().catch(() => false))) {
    await gdi.locator('button:has-text("Atualizar")').first().click()
    await gdi.locator('text=Data Inicial').first().waitFor({ timeout: 30000 })
  }
  for (const [rot, val] of [['Data Inicial', ddmmaaaa(ini)], ['Data Final', ddmmaaaa(fim)]]) {
    const c = await campoData(gdi, rot)
    await c.click({ clickCount: 3 }); await c.fill(''); await c.type(val, { delay: 40 }); await c.press('Tab').catch(() => {})
  }
  // lojas: abre o menu, desmarca tudo e marca só a loja
  await gdi.locator(`xpath=//*[normalize-space(text())="Lojas"]/following::button[1]`).first().click()
  await gdi.waitForTimeout(500)
  const itens = gdi.locator('.dropdown-menu:visible li, .multiselect-container:visible li')
  const n = await itens.count()
  for (let i = 0; i < n; i++) {
    const li = itens.nth(i)
    const t = (await li.innerText()).trim().toUpperCase()
    const cb = li.locator('input[type="checkbox"]')
    if (!(await cb.count())) continue
    const quer = t === loja.nome
    if ((await cb.isChecked()) !== quer) await li.click()
  }
  // confere: só a loja marcada
  for (let i = 0; i < n; i++) {
    const li = itens.nth(i), cb = li.locator('input[type="checkbox"]')
    if (await cb.count() && (await li.innerText()).trim().toUpperCase() !== loja.nome && await cb.isChecked()) await li.click()
  }
  await gdi.keyboard.press('Escape').catch(() => {})
  await foto(gdi, `filtro-${loja.nome}`)
  await gdi.locator('button:has-text("Filtrar"), a:has-text("Filtrar")').first().click()
  await gdi.waitForLoadState('networkidle').catch(() => {})
  await gdi.waitForTimeout(5000)
  await foto(gdi, `grade-${loja.nome}`)
  // Imprimir ▸ Salvar em Excel
  const imprimir = gdi.locator('button:has-text("Imprimir")').first()
  await imprimir.locator('xpath=following-sibling::button[1]').click()
  const [down] = await Promise.all([
    gdi.waitForEvent('download', { timeout: 120000 }),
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
