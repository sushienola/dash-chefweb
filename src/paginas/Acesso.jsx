import { useEffect, useState } from 'react'
import { sb } from '../lib'

// Os dados financeiros (F360) só aparecem para quem entrou com um e-mail autorizado.
export function useSessao() {
  const [s, setS] = useState(undefined)
  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setS(data.session || null))
    const { data } = sb.auth.onAuthStateChange((_e, sess) => setS(sess || null))
    return () => data.subscription.unsubscribe()
  }, [])
  return s
}

export function Protegido({ children }) {
  const s = useSessao()
  const [email, setEmail] = useState('')
  const [msg, setMsg] = useState('')
  if (s === undefined) return <div className="carregando">Carregando…</div>
  if (s) return children
  const entrar = async (e) => {
    e.preventDefault()
    setMsg('Enviando…')
    const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: window.location.origin + window.location.pathname + window.location.hash, shouldCreateUser: true } })
    setMsg(error ? 'Erro: ' + error.message : 'Pronto! Abra o e-mail ' + email + ' e clique no link para entrar.')
  }
  return (
    <div className="card" style={{ maxWidth: 460 }}>
      <h3 style={{ marginTop: 0 }}>Área financeira</h3>
      <p className="muted">Recebimentos, contas a pagar e notas fiscais só aparecem para e-mails autorizados. Digite seu e-mail e você recebe um link para entrar (sem senha).</p>
      <form onSubmit={entrar} style={{ display: 'flex', gap: 8 }}>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="seu@email.com" style={{ flex: 1, padding: 8 }} />
        <button className="btn" type="submit">Receber link</button>
      </form>
      {msg && <p style={{ marginTop: 10 }}>{msg}</p>}
    </div>
  )
}

export function Sair() {
  const s = useSessao()
  if (!s) return null
  return <span className="muted" style={{ fontSize: 12 }}>{s.user.email} · <a href="#" onClick={(e) => { e.preventDefault(); sb.auth.signOut() }}>sair</a></span>
}
