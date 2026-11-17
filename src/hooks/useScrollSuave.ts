import { useEffect } from 'react'
import Lenis from 'lenis'

let lenis: Lenis | null = null
let bloqueado = false

/** Scroll con inercia (Lenis) para toda la página; los anclajes #seccion también se deslizan. Apagado con movimiento reducido. */
export function useScrollSuave(activo: boolean) {
  useEffect(() => {
    if (!activo) return
    lenis = new Lenis({ lerp: 0.09, anchors: { offset: -16 }, autoRaf: true })
    if (bloqueado) lenis.stop()
    return () => {
      lenis?.destroy()
      lenis = null
    }
  }, [activo])
}

/** Congela el scroll de la página (durante la apertura del dominio) y lo devuelve. */
export function bloquearScroll(si: boolean) {
  bloqueado = si
  document.documentElement.style.overflow = si ? 'hidden' : ''
  if (si) lenis?.stop()
  else lenis?.start()
}
