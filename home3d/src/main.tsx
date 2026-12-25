import { createRoot } from 'react-dom/client'
import App from './App'
import { applyPalette } from './palette'
import './styles.css'

applyPalette()
createRoot(document.getElementById('root')!).render(<App />)
