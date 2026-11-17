import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { bloquearScroll } from '@/hooks/useScrollSuave'
import { TRAZOS } from '@/lib/trazosKanji'

/*
  La apertura de la página: 領域展開. Pantalla negra; se escribe 領域展開 y después 伏魔御廚子 trazo a trazo
  (en el orden real de escritura) y cae el sello de Sukuna, 閻魔天印. Mientras, se descarga el santuario.
  Al soltarla (clic, tecla o rueda), un tajo como los del anime cruza la pantalla, las dos mitades se separan
  y detrás aparece la escena con la primera ráfaga. El clic además enciende el audio.
  Si existe /img/sello.webp (un cuadro del sello de manos de Sukuna), se muestra arriba, en tinta.
*/

type Fase = 'escribe' | 'abre' | 'fin'

const ENCABEZADO = ['領', '域', '展', '開']
const TITULO = ['伏', '魔', '御', '廚', '子']
// el tajo de la apertura: de (0, 63 %) a (100 %, 37 %) de la pantalla
const IZQ = 63
const DER = 37

type Props = {
  progreso: number
  listo: boolean
  error: string | null
  /** Se soltó la apertura; `conGesto` = fue un clic o una tecla (el audio puede arrancar). */
  onAbrir: (conGesto: boolean) => void
}

function Kanji({ k, fila, className, estatico }: { k: string; fila?: 'encabezado' | 'titulo'; className?: string; estatico?: boolean }) {
  return (
    <svg viewBox="0 0 109 109" className={className} aria-hidden fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      {TRAZOS[k].map((d, i) => (
        <path
          key={i}
          d={d}
          pathLength={1}
          data-trazo={estatico ? undefined : fila}
          data-kanji={k}
          style={estatico ? undefined : { strokeDasharray: '1 1', strokeDashoffset: 1, opacity: 0 }}
        />
      ))}
    </svg>
  )
}

/** Todo lo escrito. `estatico` = ya terminado (para las dos mitades del corte). */
function Lamina({ sello, escrito, estatico }: { sello: boolean; escrito: boolean; estatico?: boolean }) {
  const listo = estatico || escrito
  return (
    <div className="flex flex-col items-center px-5 text-center">
      {sello && (
        <img
          src="/img/sello.webp"
          alt=""
          draggable={false}
          className="mb-6 h-[24svh] w-auto opacity-80 mix-blend-screen [mask-image:radial-gradient(closest-side,#000_55%,transparent)] grayscale-[0.4] contrast-125"
        />
      )}
      <div lang="ja" className="flex gap-[0.6vw] text-sukuna [filter:drop-shadow(0_0_10px_oklch(0.6_0.24_24/0.6))]">
        {ENCABEZADO.map((k) => (
          <Kanji key={k} k={k} fila="encabezado" estatico={estatico} className="size-[clamp(2rem,4.4vw,3.4rem)] [stroke-width:7.5]" />
        ))}
      </div>
      <p className="etiqueta mt-4 text-foreground/45">Expansión de dominio</p>
      <div lang="ja" className="mt-[4svh] flex gap-[0.4vw] text-foreground [filter:drop-shadow(0_0_14px_oklch(0.6_0.24_24/0.45))]">
        {TITULO.map((k) => (
          <Kanji key={k} k={k} fila="titulo" estatico={estatico} className="size-[min(17vw,19svh)] [stroke-width:6]" />
        ))}
      </div>
      <div className="mt-[3.5svh] flex items-center gap-4">
        <span
          className={`font-display text-[clamp(1.4rem,2.6vw,2.2rem)] text-foreground/80 italic transition-[opacity,transform] duration-700 ${
            listo ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
          }`}
        >
          Santuario Malévolo
        </span>
        {/* el sello de Sukuna, estampado como un hanko */}
        <span
          aria-hidden
          lang="ja"
          className={`grid size-[clamp(2.6rem,4.2vw,3.4rem)] rotate-[-4deg] grid-cols-2 place-items-center rounded-[6px] bg-sukuna p-1 font-kanji text-[clamp(0.85rem,1.4vw,1.1rem)] leading-none font-extrabold text-black shadow-[0_0_30px_oklch(0.6_0.24_24/0.55)] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.2,1.6,0.4,1)] ${
            listo ? 'scale-100 opacity-100' : 'scale-[1.8] opacity-0'
          }`}
        >
          <span>閻</span>
          <span>魔</span>
          <span>天</span>
          <span>印</span>
        </span>
      </div>
    </div>
  )
}

export function Apertura({ progreso, listo, error, onAbrir }: Props) {
  const raiz = useRef<HTMLDivElement>(null)
  const [fase, setFase] = useState<Fase>('escribe')
  const [escrito, setEscrito] = useState(false)
  const [sello, setSello] = useState(false)
  const animaciones = useRef<Animation[]>([])
  const listoRef = useRef(listo)
  listoRef.current = listo
  const faseRef = useRef(fase)
  faseRef.current = fase
  const onAbrirRef = useRef(onAbrir)
  onAbrirRef.current = onAbrir
  const escritoRef = useRef(escrito)
  escritoRef.current = escrito

  // el scroll queda quieto mientras dure la apertura
  useEffect(() => {
    bloquearScroll(true)
    return () => bloquearScroll(false)
  }, [])

  // el sello de manos, si está la imagen
  useEffect(() => {
    const im = new Image()
    im.onload = () => setSello(im.naturalWidth > 0)
    im.src = '/img/sello.webp'
  }, [])

  // trazo a trazo: cada trazo dura según su largo; pausa entre kanji y entre las dos líneas
  useEffect(() => {
    const el = raiz.current
    if (!el) return
    const caminos = [...el.querySelectorAll<SVGPathElement>('path[data-trazo]')]
    let t = 450
    let antes = ''
    let filaAntes = ''
    for (const p of caminos) {
      const fila = p.dataset.trazo!
      const k = p.dataset.kanji!
      if (filaAntes && fila !== filaAntes) t += 380
      else if (antes && k !== antes) t += fila === 'titulo' ? 110 : 45
      antes = k
      filaAntes = fila
      const largo = p.getTotalLength()
      const rapido = fila === 'encabezado'
      const dur = rapido ? 12 + largo * 0.5 : 20 + largo * 0.95
      animaciones.current.push(
        p.animate(
          [
            { strokeDashoffset: 1, opacity: 0, offset: 0 },
            { strokeDashoffset: 0.999, opacity: 1, offset: 0.001 },
            { strokeDashoffset: 0, opacity: 1, offset: 1 },
          ],
          { duration: dur, delay: t, fill: 'both', easing: 'cubic-bezier(0.45, 0.05, 0.35, 1)' },
        ),
      )
      t += dur + (rapido ? 6 : 12)
    }
    const fin = window.setTimeout(() => setEscrito(true), t + 120)
    const lista = animaciones.current
    return () => {
      window.clearTimeout(fin)
      lista.forEach((a) => a.cancel())
    }
  }, [])

  const abrir = useCallback((conGesto: boolean) => {
    if (faseRef.current !== 'escribe') return
    // sin el santuario cargado, el clic solo apura la escritura
    animaciones.current.forEach((a) => a.finish())
    setEscrito(true)
    if (!listoRef.current) return
    setFase('abre')
    window.setTimeout(() => onAbrirRef.current(conGesto), 170)
    window.setTimeout(() => {
      setFase('fin')
      bloquearScroll(false)
    }, 1450)
  }, [])

  // también se suelta con cualquier tecla, o con la rueda / el dedo si ya está listo
  useEffect(() => {
    if (fase !== 'escribe') return
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return
      abrir(true)
    }
    const rueda = () => listoRef.current && escritoRef.current && abrir(false)
    window.addEventListener('keydown', tecla)
    window.addEventListener('wheel', rueda, { passive: true })
    window.addEventListener('touchmove', rueda, { passive: true })
    return () => {
      window.removeEventListener('keydown', tecla)
      window.removeEventListener('wheel', rueda)
      window.removeEventListener('touchmove', rueda)
    }
  }, [fase, abrir])

  if (fase === 'fin') return null
  const pct = Math.round(progreso * 100)

  if (fase === 'abre') {
    const mitad = (arriba: boolean) => (
      <motion.div
        className="absolute inset-0 grid place-items-center bg-black"
        style={{ clipPath: arriba ? `polygon(0 0, 100% 0, 100% ${DER}%, 0 ${IZQ}%)` : `polygon(0 ${IZQ}%, 100% ${DER}%, 100% 100%, 0 100%)` }}
        initial={{ x: 0, y: 0 }}
        animate={arriba ? { x: '-4vw', y: '-78vh' } : { x: '4vw', y: '78vh' }}
        transition={{ delay: 0.2, duration: 1.05, ease: [0.7, 0, 0.84, 0] }}
      >
        <Lamina sello={sello} escrito estatico />
      </motion.div>
    )
    return (
      <div className="pointer-events-none fixed inset-0 z-[70]" aria-hidden>
        {mitad(true)}
        {mitad(false)}
        {/* el tajo: grieta negra con filo blanco, como los cortes de la portada */}
        <motion.svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ delay: 0.45, duration: 0.5 }}
        >
          <motion.line
            x1={-2}
            y1={IZQ + 0.5}
            x2={102}
            y2={DER - 0.5}
            stroke="#fff"
            strokeWidth={14}
            vectorEffect="non-scaling-stroke"
            className="blur-[6px]"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.13, ease: 'easeOut' }}
          />
          <motion.line
            x1={-2}
            y1={IZQ + 0.5}
            x2={102}
            y2={DER - 0.5}
            stroke="#000"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.13, ease: 'easeOut' }}
          />
        </motion.svg>
        <motion.div className="absolute inset-0 bg-white" initial={{ opacity: 0 }} animate={{ opacity: [0, 0.5, 0] }} transition={{ delay: 0.12, duration: 0.4, times: [0, 0.2, 1] }} />
      </div>
    )
  }

  return (
    <div
      ref={raiz}
      role="dialog"
      aria-modal="true"
      aria-label="Expansión de dominio: Santuario Malévolo"
      className="fixed inset-0 z-[70] grid cursor-pointer place-items-center bg-black select-none"
      onClick={() => abrir(true)}
    >
      <Lamina sello={sello} escrito={escrito} />

      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 px-5 pb-[max(2rem,env(safe-area-inset-bottom))]">
        {error ? (
          <div className="flex max-w-sm flex-col items-center gap-3 text-center" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm">No se pudo cargar la escena 3D.</p>
            <p className="text-xs text-muted-foreground">{error}</p>
            <button type="button" className="etiqueta rounded-full border border-border px-4 py-2 hover:bg-foreground/10" onClick={() => window.location.reload()}>
              Reintentar
            </button>
          </div>
        ) : listo && escrito ? (
          <motion.button
            type="button"
            autoFocus
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => {
              e.stopPropagation()
              abrir(true)
            }}
            className="group etiqueta flex items-center gap-3 rounded-full border border-sukuna/50 bg-sukuna/10 px-6 py-3 text-foreground transition-colors hover:bg-sukuna/25 focus-visible:outline-2 focus-visible:outline-sukuna"
          >
            <span aria-hidden className="relative flex size-1.5">
              <span className="absolute inset-0 animate-ping rounded-full bg-sukuna/70 motion-reduce:animate-none" />
              <span className="relative size-1.5 rounded-full bg-sukuna" />
            </span>
            Expandir el dominio
          </motion.button>
        ) : (
          <div className="flex w-56 flex-col items-center gap-3" role="status" aria-live="polite">
            <div className="h-px w-full overflow-hidden bg-foreground/15">
              <div className="h-full bg-sukuna transition-[width] duration-300" style={{ width: `${pct}%` }} />
            </div>
            <p className="etiqueta tabular-nums text-foreground/45">{listo ? 'Listo' : `Invocando el santuario · ${pct}%`}</p>
          </div>
        )}
        <p className="text-[0.7rem] text-foreground/30">{listo && escrito ? 'Clic o cualquier tecla · con sonido' : ' '}</p>
      </div>
    </div>
  )
}
