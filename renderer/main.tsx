import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { GraphWisp } from './components/GraphWisp'
import { Launcher } from './components/Launcher'
import { WispCheck } from './components/WispCheck'
import './styles.css'

const view = new URLSearchParams(window.location.search).get('view')

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {view === 'wisp' ? <App /> : view === 'graphwisp' ? <GraphWisp /> : view === 'wispcheck' ? <WispCheck /> : <Launcher />}
  </React.StrictMode>,
)
