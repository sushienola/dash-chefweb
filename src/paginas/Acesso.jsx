import { useEffect, useState } from 'react'
import { sb } from '../lib'

// Área financeira protegida por senha. A senha nunca fica salva: o banco devolve um código de acesso
// que fica guardado neste navegador por 90 dias.
const CHAVE = 'dash_acesso'
export const tokenAcesso = () => { try { return localStorage.getItem(CHAVE) || '' } catch { return '' } }
const ouvintes = new Set()
const avisar = () => ouvintes.forEach((f) => f())

export function useAcesso() {
  const [t, setT] = useState(tokenAcesso())
  useEffect(() => { const f = () => setT(tokenAcesso()); ouvintes.add(f); return () => ouvintes.delete(f) }, [])
  return t
}

export function Protegido({ children }) {
  const t = useAcesso()
  const [temSenha, setTemSenha] = useState(null)
  const [senha, setSenha] = useState('')
  const [senha2, setSenha2] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { if (!t) sb.rpc('dash_tem_senha').then(({ data }) => setTemSenha(!!data)) }, [t])
  if (t) return children
  if (temSenha === null) return <div className="carregando">Carregando…</div>
  const guardar = (tok) => { try { localStorage.setItem(CHAVE, tok) } catch { /* */ } avisar() }
  const enviar = async (e) => {
    e.preventDefault(); setMsg('')
    if (!temSenha) {
      if (senha.length < 6) return setMsg('A senha precisa ter pelo menos 6 caracteres.')
      if (senha !== senha2) return setMsg('As duas senhas não são iguais.')
      const { data, error } = await sb.rpc('dash_definir_senha', { p_senha: senha })
      if (error) return setMsg('Erro: ' + error.message)
      return guardar(data)
    }
    const { data, error } = await sb.rpc('dash_entrar', { p_senha: senha })
    if (error) return setMsg('Erro: ' + error.message)
    if (!data) return setMsg('Senha errada.')
    guardar(data)
  }
  return (
    <div className="card" style={{ maxWidth: 420 }}>
      <h3 style={{ marginTop: 0 }}>Área financeira</h3>
      <p className="muted">{temSenha ? 'Digite a senha para ver recebimentos, contas a pagar e notas fiscais. Neste computador ela só é pedida de novo daqui a 90 dias.' : 'Primeiro acesso: crie a senha da área financeira. Quem tiver essa senha vê recebimentos, contas a pagar e notas fiscais.'}</p>
      <form onSubmit={enviar} style={{ display: 'grid', gap: 8 }}>
        <input type="password" required value={senha} onChange={(e) => setSenha(e.target.value)} placeholder={temSenha ? 'Senha' : 'Nova senha'} style={{ padding: 8 }} autoComplete={temSenha ? 'current-password' : 'new-password'} />
        {!temSenha && <input type="password" required value={senha2} onChange={(e) => setSenha2(e.target.value)} placeholder="Repita a senha" style={{ padding: 8 }} autoComplete="new-password" />}
        <button className="btn" type="submit">{temSenha ? 'Entrar' : 'Criar senha'}</button>
      </form>
      {msg && <p style={{ marginTop: 10, color: '#c94a3d' }}>{msg}</p>}
    </div>
  )
}

export function Sair() {
  const t = useAcesso()
  if (!t) return null
  return <a href="#" className="muted" style={{ fontSize: 12 }} onClick={(e) => { e.preventDefault(); try { localStorage.removeItem(CHAVE) } catch { /* */ } avisar() }}>sair da área financeira</a>
}
