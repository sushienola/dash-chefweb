import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import '../semanal/semanal.css'
import './auditoria.css'
import Auditoria from './Auditoria.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Auditoria />
  </StrictMode>,
)
