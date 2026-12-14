import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { installVisualViewportVars } from './utils/visualViewport'

// Lets popups fit the area above the iPhone keyboard (see visualViewport.ts).
installVisualViewportVars()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
