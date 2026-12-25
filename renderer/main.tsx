import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { Launcher } from './components/Launcher'
import './styles.css'

const view = new URLSearchParams(window.location.search).get('view')

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {view === 'wisp' ? <App /> : <Launcher />}
  </React.StrictMode>,
)
