import { useMemo } from 'react'
import { rpcAll, R0, N, brCurto, diaSemana, soma } from '../lib'
import { useDados, Card, Tabela, Aviso } from '../ui'
import { Protegido, tokenAcesso } from './Acesso'

// Aviso diário: dias em que caixa (TOTVS) e maquininha (F360) não fecharam
function ConciliacaoIn({ loja, ini, fim }) {
  const st = useDados(() => rpcAll('f360_pendencias', { p_loja: loja, p_ini: ini, p_fim: fim, p_token: tokenAcesso() }), [loja, ini, fim])
  const c = useMemo(() => {
    if (!st.dados) return null
    const l = st.dados.map((r) => ({ chave: r.dia, total: Number(r.maq_total), mq: Number(r.maq_pend_qtd), mv: Number(r.maq_pend), cq: Number(r.caixa_sem_maq_qtd), cv: Number(r.caixa_sem_maq) }))
      .filter((r) => r.mv > 50 || r.cv > 50)
    return { l, mv: soma(l, 'mv'), cv: soma(l, 'cv') }
  }, [st.dados])
  if (st.erro) return <Card titulo="Conciliação caixa × maquininha" ico="!"><Aviso tipo="erro">{st.erro}</Aviso></Card>
  if (!c) return <Card titulo="Conciliação caixa × maquininha" ico="!"><p className="muted">Carregando…</p></Card>
  if (!c.l.length) return <Card titulo="Conciliação caixa × maquininha" ico="✓"><p style={{ margin: 0 }}><b style={{ color: '#3d8f5f' }}>Tudo conciliado no período.</b> Caixa e maquininha bateram todos os dias.</p></Card>
  const vermelho = (v) => (v > 50 ? <b style={{ color: '#c94a3d', fontWeight: 600 }}>{R0(v)}</b> : <span className="muted">—</span>)
  return (
    <Card titulo="Conciliação caixa × maquininha" ico="!" extra={<span className="tag laranja">{c.l.length} dia(s) com pendência</span>}>
      <p className="muted" style={{ margin: '0 0 10px' }}>
        <b>Na maquininha sem par no caixa</b>: venda que passou no cartão e o F360 não achou na TOTVS (é o vermelho do F360). <b>No caixa sem par na maquininha</b>: pagamento lançado no caixa que não apareceu em nenhuma maquininha (ex.: BRB que não chegou no F360).
        Para resolver: F360 → Conciliação de cartões → clicar no dia → Detalhes.
      </p>
      <Tabela ordemInicial={{ k: 'chave', asc: false }} colunas={[
        { k: 'chave', t: 'Dia', f: (v) => brCurto(v) + ' ' + diaSemana(v) },
        { k: 'total', t: 'Maquininha no dia', num: true, f: R0 },
        { k: 'mv', t: 'Na maquininha sem par no caixa', num: true, f: (v, r) => (v > 50 ? <>{vermelho(v)} <span className="muted">({N(r.mq)})</span></> : vermelho(v)) },
        { k: 'cv', t: 'No caixa sem par na maquininha', num: true, f: (v, r) => (v > 50 ? <>{vermelho(v)} <span className="muted">({N(r.cq)})</span></> : vermelho(v)) },
      ]} linhas={c.l} rodape={{ chave: 'Total', mv: R0(c.mv), cv: R0(c.cv) }} />
    </Card>
  )
}

export default function Conciliacao(props) {
  return <Protegido><ConciliacaoIn {...props} /></Protegido>
}
