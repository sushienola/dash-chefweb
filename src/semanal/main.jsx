import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import './semanal.css'
import CmvSemanal from './CmvSemanal.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <CmvSemanal />
  </StrictMode>,
)
