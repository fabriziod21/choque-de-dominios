import { createRoot } from 'react-dom/client'
import App from '@/App'
import '@/index.css'

// Sin StrictMode a propósito: en desarrollo montaría el visor dos veces (dos contextos WebGL y dos descargas del splat).
createRoot(document.getElementById('root')!).render(<App />)
