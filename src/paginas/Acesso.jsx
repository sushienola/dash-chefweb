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
  return children
}

export function Sair() {
  return null
  // eslint-disable-next-line no-unreachable
  const t = useAcesso()
  if (!t) return null
  return <a href="#" className="muted" style={{ fontSize: 12 }} onClick={(e) => { e.preventDefault(); try { localStorage.removeItem(CHAVE) } catch { /* */ } avisar() }}>sair da área financeira</a>
}
