import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import IntroSplash from './components/IntroSplash.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <IntroSplash />
    <App />
  </StrictMode>,
)
