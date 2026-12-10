import React from 'react'
import { createRoot } from 'react-dom/client'

import App from './App.tsx'
import { bootstrapReport } from './data/bootstrap.ts'
import './viewer.css'

const bootstrap = bootstrapReport(document)

const root = document.getElementById('root')
if (!root) throw new Error('Missing report root')

createRoot(root).render(
  <React.StrictMode>
    <App bootstrap={bootstrap} />
  </React.StrictMode>
)
