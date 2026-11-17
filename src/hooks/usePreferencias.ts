import { useEffect, useState, type RefObject } from 'react'

/** prefers-reduced-motion, o `?quieto` en la URL (capturas y pruebas). */
export function useMovimientoReducido() {
  const consulta = '(prefers-reduced-motion: reduce)'
  const forzado = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('quieto')
  const [reducido, setReducido] = useState(() => forzado || window.matchMedia(consulta).matches)
  useEffect(() => {
    if (forzado) return
    const mq = window.matchMedia(consulta)
    const cambio = () => setReducido(mq.matches)
    mq.addEventListener('change', cambio)
    return () => mq.removeEventListener('change', cambio)
  }, [forzado])
  return reducido
}

/**
 * true mientras el elemento esté (aunque sea un poco) en pantalla.
 * Arranca en false: si arrancara en true, al montar todas las secciones se creerían en pantalla hasta la primera
 * respuesta del observador y dispararían sus cargas (modelos, three.js) junto con la portada.
 */
export function useEnPantalla<T extends Element>(ref: RefObject<T | null>, margen = '0px') {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: margen })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, margen])
  return visible
}
