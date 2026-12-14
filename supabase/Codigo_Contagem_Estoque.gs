
// ═════════════════════════════════════════════════════════════
//  CONTROLE DE ESTOQUE → dash (Supabase)
//  Sobe a cada 10 min: contagens deste formulário, a planilha CONTAGEM DIARIA - SUSHI
//  (saldo/entradas/saídas dos freezers) e as requisições do site de comandas.
//  Ativar uma vez: rode estAtivar().  Senha do admin das requisições: Configurações do projeto → Propriedades do script → REQ_SENHA.
// ═════════════════════════════════════════════════════════════
var EST = {
  url: 'https://qnoubpzzlvteezfsvpmi.supabase.co',
  chave: 'sb_publishable_fmOhjHKKriej3N3Vf9cVVA_Scw4606I',
  token: 'COLOQUE_O_TOKEN_DE_INTEGRACAO',
  loja: 1,
  dias: 10,
  planilhaFreezers: '1LebrKVUFs2ANEk1a3DZ9BLbh4ITa_xhJjEKh-J54oxY',
  requisicoesApi: 'https://requisicoes-five.vercel.app/api/comandas',
  requisicoesCliente: 'cli_1778867615686'
};

function estAtivar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'estSync') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('estSync').timeBased().everyMinutes(10).create();
  estSync();
}

function estSync() {
  var corte = new Date(); corte.setDate(corte.getDate() - EST.dias); corte.setHours(0, 0, 0, 0);
  var log = [];
  try { log.push('contagens ' + _estEnviar('contagens', _estContagens(corte))); } catch (e) { log.push('contagens ERRO ' + e); }
  try { log.push('movimentos ' + _estEnviar('movimentos', _estMovimentos(corte))); } catch (e) { log.push('movimentos ERRO ' + e); }
  try { log.push('requisicoes ' + _estEnviar('requisicoes', _estRequisicoes(corte))); } catch (e) { log.push('requisicoes ERRO ' + e); }
  Logger.log(log.join(' | '));
  return log.join(' | ');
}

function _estData(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'America/Sao_Paulo', 'yyyy-MM-dd');
  var s = String(v || '').trim(); var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : null;
}
function _estNum(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  var s = String(v).trim();
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  var n = Number(s);
  return isNaN(n) ? '' : String(n);
}
function _estHora(v) { return v instanceof Date ? Utilities.formatDate(v, 'America/Sao_Paulo', 'HH:mm') : String(v || ''); }
function _estCorte(d, corte) { return d && d >= Utilities.formatDate(corte, 'America/Sao_Paulo', 'yyyy-MM-dd'); }

function _estContagens(corte) {
  var sh = SpreadsheetApp.openById('16rC9LpyP3ydnCcV5QcMGLYcwFqA3dQKzrQGTEB5B7VI').getSheetByName('Contagens');
  var v = sh.getDataRange().getValues(); var out = [];
  for (var i = 1; i < v.length; i++) {
    var r = v[i]; var d = _estData(r[0]);
    if (!_estCorte(d, corte) || !r[6]) continue;
    out.push({ data: d, hora: _estHora(r[1]), turno: String(r[2]), setor: String(r[3]), responsavel: String(r[4] || ''), grupo: String(r[5] || ''),
               produto: String(r[6]), unidade: String(r[7] || ''), qtd: _estNum(r[8]), obs: String(r[9] || '') });
  }
  return out;
}

function _estMovimentos(corte) {
  var sh = SpreadsheetApp.openById(EST.planilhaFreezers).getSheets()[0];
  var n = sh.getLastRow(); var ini = Math.max(2, n - 4000);
  var v = sh.getRange(ini, 1, n - ini + 1, 7).getValues(); var out = [];
  for (var i = 0; i < v.length; i++) {
    var r = v[i]; var d = _estData(r[2]) || _estData(r[0]);
    if (!_estCorte(d, corte) || !r[5]) continue;
    out.push({ data: d, registrado: _estData(r[0]) || '', responsavel: String(r[1] || ''), tipo: String(r[3] || ''), local: String(r[4] || ''),
               produto: String(r[5]), qtd: _estNum(r[6]) });
  }
  return out;
}

function _estRequisicoes(corte) {
  var senha = PropertiesService.getScriptProperties().getProperty('REQ_SENHA');
  if (!senha) return [];
  var resp = UrlFetchApp.fetch(EST.requisicoesApi, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-senha': senha }, payload: JSON.stringify({ acao: 'admin_pedidos', clienteId: EST.requisicoesCliente, limite: 1000 }) });
  var j = JSON.parse(resp.getContentText());
  if (!j.ok) throw new Error(j.erro || ('HTTP ' + resp.getResponseCode()));
  var out = [];
  (j.pedidos || []).forEach(function (p) {
    var d = Utilities.formatDate(new Date(p.criado_em), 'America/Sao_Paulo', 'yyyy-MM-dd');
    if (!_estCorte(d, corte)) return;
    String(p.itens || '').split('\n').forEach(function (l) {
      var m = l.match(/^\s*([\d.,]+)\s*x\s+(.+?)\s*$/i); if (!m) return;
      out.push({ data: d, pedido: String(p.numero || p.id), setor: String(p.setor || ''), solicitante: String(p.solicitante || ''),
                 item: m[2], qtd: _estNum(m[1]), impresso: String(p.impresso || '') });
    });
  });
  return out;
}

function _estEnviar(fonte, linhas) {
  if (!linhas.length) return 0;
  var resp = UrlFetchApp.fetch(EST.url + '/rest/v1/rpc/est_ingerir', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: EST.chave, Authorization: 'Bearer ' + EST.chave },
    payload: JSON.stringify({ p_token: EST.token, p_fonte: fonte, p_loja: EST.loja, p_linhas: linhas }) });
  if (resp.getResponseCode() >= 300) throw new Error('HTTP ' + resp.getResponseCode() + ' ' + resp.getContentText().substring(0, 300));
  return resp.getContentText();
}
