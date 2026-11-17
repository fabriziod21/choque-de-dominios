import { useEffect, useRef, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { useMovimientoReducido } from '@/hooks/usePreferencias'
import type { EscenaRueda } from '@/lib/ruedaEscena'
import { desbloquear, setSonidoActivo, sonarGiro, sonidoListo } from '@/lib/sonidoRueda'

/*
  La rueda de Mahoraga fija arriba durante toda la página. El scroll es la pelea: cada octavo del
  recorrido es una adaptación y la rueda gira un octavo, con su golpe metálico. Al llegar al final,
  la adaptación se completa (適応完了).
*/

const PASOS = 8
const CLAVE_SONIDO = 'rueda-sonido'

function leerSonido() {
  try {
    return localStorage.getItem(CLAVE_SONIDO) !== 'no'
  } catch {
    return true
  }
}

export function RuedaMahoraga() {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const cuenta = useRef<HTMLSpanElement>(null)
  const quieto = useMovimientoReducido()
  const [listo, setListo] = useState(false)
  const [completa, setCompleta] = useState(false)
  const [sonido, setSonido] = useState(leerSonido)
  const sonidoRef = useRef(sonido)
  sonidoRef.current = sonido
  useEffect(() => setSonidoActivo(sonido), [sonido])
  // el navegador bloquea el audio hasta un clic, toque o tecla (girar la rueda del mouse no cuenta)
  const [bloqueado, setBloqueado] = useState(() => !sonidoListo())

  useEffect(() => {
    const EVENTOS = ['pointerdown', 'keydown', 'touchend', 'click'] as const
    const quitar = () => EVENTOS.forEach((t) => window.removeEventListener(t, gesto, true))
    const gesto = () => {
      if (!sonidoRef.current) return
      void desbloquear().then((ok) => {
        if (!ok) return
        setBloqueado(false)
        quitar()
      })
    }
    EVENTOS.forEach((t) => window.addEventListener(t, gesto, { capture: true, passive: true }))
    return quitar
  }, [])

  useEffect(() => {
    const canvas = lienzo.current
    if (!canvas) return
    let escena: EscenaRueda | null = null
    let vivo = true
    let paso = -1

    const actualizar = (inmediato = false) => {
      // la adaptación se completa en la marca #adaptacion (el tajo del final); sin ella, al fondo de la página
      const marca = document.getElementById('adaptacion')
      const meta = marca ? marca.getBoundingClientRect().top + window.scrollY : document.documentElement.scrollHeight - window.innerHeight
      const p = meta > 0 ? window.scrollY / meta : 0
      const n = Math.min(PASOS, Math.floor(p * PASOS + 1e-6))
      if (n === paso) return
      const habia = paso
      paso = n
      escena?.ponerPaso(n, inmediato || quieto)
      if (!inmediato && habia >= 0 && sonidoRef.current) sonarGiro(n >= PASOS)
      if (cuenta.current) cuenta.current.textContent = `${n} / ${PASOS}`
      setCompleta(n >= PASOS)
    }

    // resplandor cálido alrededor de la rueda en cada adaptación (y constante cuando se completa)
    const brillo = (v: number) => {
      const a = Math.min(0.85, v * 0.5)
      canvas.style.filter = a < 0.01 ? '' : `drop-shadow(0 0 ${(6 + 16 * Math.min(v, 1.6)).toFixed(1)}px rgba(255, 190, 130, ${a.toFixed(3)}))`
    }

    // la rueda pesa ~5 MB: se carga cuando la portada ya está lista (el visor avisa con 'portada-lista'), para no
    // competir con el splat; si el aviso no llega (el visor falló), igual a los 8 s
    let cargada = false
    const cargar = () => {
      if (cargada || !vivo) return
      cargada = true
      window.clearTimeout(espera)
      window.removeEventListener('portada-lista', cargar)
      import('@/lib/ruedaEscena')
        .then((m) => m.crearRueda(canvas, brillo))
        .then((e) => {
          if (!vivo) return e.destruir()
          escena = e
          setListo(true)
          paso = -1
          actualizar(true)
        })
        .catch((err) => console.error('Rueda:', err))
    }
    const espera = window.setTimeout(cargar, 8000)
    if (document.documentElement.dataset.portada === 'lista') cargar()
    else window.addEventListener('portada-lista', cargar)

    const alScroll = () => actualizar()
    const alCambiar = () => {
      escena?.ajustar()
      actualizar()
    }
    window.addEventListener('scroll', alScroll, { passive: true })
    window.addEventListener('resize', alCambiar)
    return () => {
      vivo = false
      window.clearTimeout(espera)
      window.removeEventListener('portada-lista', cargar)
      window.removeEventListener('scroll', alScroll)
      window.removeEventListener('resize', alCambiar)
      escena?.destruir()
    }
  }, [quieto])

  // con el audio todavía bloqueado, el botón no silencia: lo enciende
  const invitar = sonido && bloqueado

  function alternarSonido() {
    const nuevo = invitar ? true : !sonido
    setSonido(nuevo)
    setSonidoActivo(nuevo)
    try {
      localStorage.setItem(CLAVE_SONIDO, nuevo ? 'si' : 'no')
    } catch {
      /* sin almacenamiento: solo dura esta visita */
    }
    if (!nuevo) return
    // se espera a que el audio arranque de verdad antes de sonar la muestra
    void desbloquear().then((ok) => {
      if (!ok) return
      setBloqueado(false)
      sonarGiro(false, 0.45)
    })
  }

  return (
    <div
      className="pointer-events-none fixed top-1 right-1 z-50 flex flex-col items-center transition-opacity duration-1000 sm:right-auto sm:left-1/2 sm:-translate-x-1/2"
      style={{ opacity: listo ? 1 : 0 }}
    >
      <canvas ref={lienzo} aria-hidden className="size-24 sm:size-36" />
      <div className="-mt-3 flex items-center gap-2">
        <span aria-hidden className={`etiqueta flex items-center gap-1.5 text-[0.56rem] tracking-[0.28em] ${completa ? 'text-sukuna' : 'text-foreground/55'}`}>
          <span lang="ja" className="font-kanji tracking-[0.15em]">
            {completa ? '適応完了' : '適応'}
          </span>
          <span ref={cuenta} className={`tabular-nums ${completa ? 'hidden' : ''}`}>
            0 / {PASOS}
          </span>
        </span>
        <button
          type="button"
          onClick={alternarSonido}
          aria-pressed={sonido && !bloqueado}
          aria-label={invitar ? 'Activar el sonido de la rueda' : sonido ? 'Silenciar la rueda' : 'Activar el sonido de la rueda'}
          className={`pointer-events-auto grid size-6 place-items-center rounded-full transition-colors hover:text-foreground focus-visible:outline-2 ${invitar ? 'animate-pulse text-sukuna' : 'text-foreground/50'}`}
        >
          {sonido && !bloqueado ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
        </button>
      </div>
      {/* aviso hasta el primer clic: el scroll solo no puede encender el audio */}
      <button
        type="button"
        onClick={alternarSonido}
        tabIndex={-1}
        aria-hidden
        className={`etiqueta mt-1 rounded-full border border-sukuna/40 bg-black/50 px-2.5 py-1 text-[0.5rem] tracking-[0.25em] text-sukuna backdrop-blur-sm transition-opacity duration-700 ${invitar && listo ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`}
      >
        Clic para sonido
      </button>
    </div>
  )
}
