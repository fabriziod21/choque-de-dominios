import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Pause, Play, RotateCw } from 'lucide-react'
import { Apertura } from '@/components/Apertura'
import { Mascara } from '@/components/Revelar'
import { VinetasManga } from '@/components/VinetasManga'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useEnPantalla, useMovimientoReducido } from '@/hooks/usePreferencias'
import { VISTAS, type VistaId } from '@/lib/escena'
import { desbloquear } from '@/lib/sonidoRueda'

// three.js + Spark pesan ~3 MB: van en su propio chunk para que el texto y los controles aparezcan antes
const SplatViewer = lazy(() => import('@/components/SplatViewer').then((m) => ({ default: m.SplatViewer })))

const NAV = [
  { href: '#infinito', label: 'Infinito' },
  { href: '#purpura', label: 'Púrpura' },
  { href: '#dos-contra-uno', label: 'Sombras' },
  { href: '#shinjuku', label: 'Shinjuku' },
  { href: '#comparar', label: 'Comparar' },
]

const limitar = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const suave = (a: number, b: number, x: number) => {
  const t = limitar((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const tramo = (p: number, a: number, b: number, c: number, d: number) => suave(a, b, p) * (1 - suave(c, d, p))
/** La portada mide 420svh (la escena queda fija): se recorren 320svh. Los tramos van en svh recorridos (`s`). */
const ALTO_SVH = 420
const RECORRIDO = ALTO_SVH - 100
/** Tramo en que el Vacío Infinito se expande (0 → 1); después se queda para recorrerlo. */
const vacioDe = (s: number) => limitar((s - 13.8) / 138)
/** Dónde queda el vacío completo (para el enlace "Infinito" del menú). */
const S_VACIO = 170
/** Al final, la caída al agujero (0 → 1): la cámara pasa junto a Gojo y Sukuna y entra al negro. */
const caidaDe = (s: number) => limitar((s - 222) / 88)

function mostrar(el: HTMLElement | null, opacidad: number, y = 0) {
  if (!el) return
  el.style.opacity = opacidad.toFixed(3)
  el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`
  el.style.visibility = opacidad < 0.005 ? 'hidden' : 'visible'
  el.style.pointerEvents = opacidad < 0.5 ? 'none' : ''
}

function vistaInicial(): VistaId {
  const v = new URLSearchParams(window.location.search).get('vista')
  return VISTAS.some((x) => x.id === v) ? (v as VistaId) : 'plano'
}

export function Hero() {
  const seccion = useRef<HTMLElement>(null)
  const enPantalla = useEnPantalla(seccion)
  const quieto = useMovimientoReducido()

  const [vista, setVista] = useState<VistaId>(vistaInicial)
  const [seleccion, setSeleccion] = useState<VistaId | ''>(vistaInicial)
  const [pedido, setPedido] = useState(0)
  // la cámara se queda quieta en el plano (el encuadre de la viñeta del manga); el vaivén se activa con el botón
  const [autoGiro, setAutoGiro] = useState(false)
  const [progreso, setProgreso] = useState(0)
  const [listo, setListo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tocado, setTocado] = useState(false)
  // la apertura 領域展開 (sin ella con movimiento reducido o ?quieto)
  const [abierto, setAbierto] = useState(quieto)

  // el scroll de la portada: expande el Vacío Infinito sobre el santuario y al final cae al agujero (lo lee el visor
  // en cada cuadro)
  const vacio = useRef(0)
  const caida = useRef(0)
  // svh recorridos (para las viñetas del manga), la escena 3D que se entinta y la barra que se invierte sobre el papel
  const sActual = useRef(0)
  const leerS = useCallback(() => sActual.current, [])
  const lienzo = useRef<HTMLDivElement>(null)
  const cabecera = useRef<HTMLElement>(null)
  // si la persona movió la cámara, al bajar hacia la viñeta del santuario vuelve sola al plano (para que calce)
  const fueraDelPlano = useRef(vistaInicial() !== 'plano')
  const volverAlPlano = useRef(() => {})
  volverAlPlano.current = () => {
    fueraDelPlano.current = false
    setAutoGiro(false)
    setVista('plano')
    setSeleccion('plano')
    setPedido((n) => n + 1)
  }
  const capaPortada = useRef<HTMLDivElement>(null)
  const capaDominio = useRef<HTMLDivElement>(null)
  const capaVacio = useRef<HTMLDivElement>(null)
  const salida = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = seccion.current
    if (!el || !enPantalla) return
    let raf = 0
    let sAntes = 0
    const tick = () => {
      const r = el.getBoundingClientRect()
      const p = quieto ? 0 : limitar(-r.top / Math.max(1, r.height - window.innerHeight))
      const s = p * RECORRIDO
      // bajando hacia la viñeta (empieza a entintarse en s 22): el viaje de vuelta al plano dura ~2.6 s
      if (sAntes < 8 && s >= 8 && fueraDelPlano.current) volverAlPlano.current()
      sAntes = s
      sActual.current = s
      vacio.current = vacioDe(s)
      caida.current = caidaDe(s)
      mostrar(capaPortada.current, 1 - suave(4.6, 20.7, s))
      mostrar(capaDominio.current, tramo(s, 62.1, 73.6, 92, 105.8))
      mostrar(capaVacio.current, tramo(s, S_VACIO - 6.9, S_VACIO + 4.6, 200, 214), 18 * (1 - suave(S_VACIO - 6.9, S_VACIO + 4.6, s)))
      // ya dentro del agujero: el negro se funde con el color de la página, como entran las secciones siguientes
      mostrar(salida.current, suave(303, 315, s))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [enPantalla, quieto])

  function soltarApertura(conGesto: boolean) {
    setAbierto(true)
    // el clic habilita el audio para la rueda de Mahoraga (la portada no tiene sonido de fondo: molestaba)
    if (conGesto) void desbloquear()
  }

  function pedirVista(v: string) {
    // en un grupo "single" de Radix, tocar el ítem activo lo deselecciona: lo tratamos como "volver a esa vista"
    const id = (v || seleccion || 'plano') as VistaId
    fueraDelPlano.current = id !== 'plano'
    setVista(id)
    setSeleccion(id)
    setPedido((n) => n + 1)
  }

  return (
    // la portada mide varias pantallas: la escena queda fija y el scroll expande el Vacío Infinito sobre el santuario
    <section ref={seccion} id="inicio" className={quieto ? 'relative h-svh min-h-[600px]' : 'relative h-[420svh]'}>
      {/* destino del enlace "Infinito": el vacío ya completo */}
      <div id="infinito" aria-hidden className="pointer-events-none absolute inset-x-0 h-px" style={{ top: `${S_VACIO}svh` }} />
      <div className="sticky top-0 h-svh min-h-[600px] w-full overflow-hidden bg-background">
      {/* el splat del relicario; el cielo, los cortes y el vacío se dibujan dentro de la misma escena 3D
          (todo junto se entinta cuando entra una viñeta del manga) */}
      <div ref={lienzo} className="absolute inset-0">
      <Suspense fallback={null}>
        <SplatViewer
          className="absolute inset-0"
          vista={vista}
          pedido={pedido}
          autoGiro={autoGiro}
          activo={enPantalla}
          quieto={quieto}
          abierto={abierto}
          leerVacio={() => vacio.current}
          leerCaida={() => caida.current}
          onProgreso={setProgreso}
          onListo={() => setListo(true)}
          onError={setError}
          onInteraccion={() => {
            fueraDelPlano.current = true
            setTocado(true)
            setAutoGiro(false)
            setSeleccion('')
          }}
        />
      </Suspense>

      {/* luz de los dos dominios sobre los bordes, y viñeta para leer el texto */}
      <div aria-hidden className="pointer-events-none absolute inset-0 mix-blend-screen">
        <div className="absolute -left-1/4 top-1/4 size-[70vmax] rounded-full bg-[radial-gradient(closest-side,oklch(0.6_0.22_24/0.16),transparent)]" />
        <div className="absolute -right-1/4 top-1/5 size-[70vmax] rounded-full bg-[radial-gradient(closest-side,oklch(0.7_0.14_243/0.14),transparent)]" />
      </div>
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-background via-background/60 to-transparent" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-background/80 to-transparent" />

      <p
        aria-hidden
        className="kanji-vertical pointer-events-none absolute top-1/2 right-6 hidden -translate-y-1/2 text-6xl leading-none font-semibold tracking-[0.3em] text-foreground/[0.07] select-none lg:block"
      >
        領域展開
      </p>

      {/* las viñetas del manga: 伏魔御廚子 antes de la barrera, 無量空処 ya dentro del vacío */}
      {!quieto && <VinetasManga leerS={leerS} activo={enPantalla} lienzo={lienzo} cabecera={cabecera} />}

      {/* barra superior */}
      <header ref={cabecera} className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-4 px-5 pt-[max(1rem,env(safe-area-inset-top))] sm:px-8">
        <a href="#inicio" className="pointer-events-auto flex items-baseline gap-3 rounded-md">
          <span className="font-kanji text-lg font-extrabold">領域</span>
          <span className="font-display text-xl italic">Choque de dominios</span>
        </a>
        <nav aria-label="Secciones" className="pointer-events-auto hidden items-center gap-7 sm:flex">
          {NAV.map((n, i) => (
            <a
              key={n.href}
              href={n.href}
              className="etiqueta group relative flex gap-2 rounded-sm py-1 text-foreground/70 transition-colors hover:text-foreground"
            >
              <span className="text-foreground/35">0{i + 1}</span>
              {n.label}
              <span aria-hidden className="absolute inset-x-0 -bottom-0.5 h-px origin-left scale-x-0 bg-foreground transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-x-100" />
            </a>
          ))}
        </nav>
      </header>

      {/* título y controles: se montan al soltarse la apertura, para que entren con la escena; se van con el scroll */}
      {abierto && (
      <div ref={capaPortada} className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-5 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <motion.p
            initial={quieto ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1.2, delay: 0.1 }}
            className="etiqueta mb-6 flex items-center gap-3 text-foreground/70"
          >
            <span aria-hidden className="relative flex size-1.5">
              <span className="absolute inset-0 animate-ping rounded-full bg-sukuna/70 motion-reduce:animate-none" />
              <span className="relative size-1.5 rounded-full bg-sukuna" />
            </span>
            Santuario Malévolo · <span lang="ja" className="font-kanji tracking-[0.3em]">伏魔御廚子</span>
          </motion.p>
          <h1 aria-label="Sukuna contra Gojo" className="font-display text-[clamp(3.6rem,9.5vw,9rem)] leading-[0.86] tracking-[-0.025em]">
            <span aria-hidden className="block">
              <Mascara alCargar retraso={0.25}>Sukuna</Mascara>
              <Mascara alCargar retraso={0.55} className="ml-[0.18em] align-top">
                <span lang="ja" className="font-kanji text-[0.15em] font-extrabold tracking-[0.25em] text-sukuna">
                  両面宿儺
                </span>
              </Mascara>
            </span>
            <span aria-hidden className="block pl-[0.9em]">
              <Mascara alCargar retraso={0.4} className="mr-[0.22em]">
                <em className="text-[0.38em] text-foreground/55 italic">contra</em>
              </Mascara>
              <Mascara alCargar retraso={0.45}>Gojo</Mascara>
              <Mascara alCargar retraso={0.7} className="ml-[0.18em] align-top">
                <span lang="ja" className="font-kanji text-[0.15em] font-extrabold tracking-[0.25em] text-gojo">
                  五条悟
                </span>
              </Mascara>
            </span>
          </h1>
          <motion.p
            initial={quieto ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.9, ease: [0.16, 1, 0.3, 1] }}
            className="mt-6 max-w-md text-sm leading-relaxed text-foreground/65 sm:text-base"
          >
            El Santuario Malévolo de Sukuna contra el Vacío Infinito de Gojo, a un instante de chocar. Gíralo, acércate, míralo
            desde cualquier ángulo.
          </motion.p>
        </div>

        <motion.div
          initial={quieto ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-auto flex flex-col items-start gap-2 lg:items-end"
        >
          <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-border bg-card/70 p-1 backdrop-blur-md">
            <ToggleGroup type="single" size="sm" spacing={1} value={seleccion} onValueChange={pedirVista} aria-label="Encuadre de cámara">
              {VISTAS.map((v) => (
                <ToggleGroupItem
                  key={v.id}
                  value={v.id}
                  aria-label={v.descripcion}
                  className="px-2.5 font-mono text-[0.68rem] tracking-[0.14em] uppercase data-[state=on]:bg-foreground data-[state=on]:text-background sm:px-3"
                >
                  {v.corta ? (
                    <>
                      <span className="sm:hidden">{v.corta}</span>
                      <span className="hidden sm:inline">{v.etiqueta}</span>
                    </>
                  ) : (
                    v.etiqueta
                  )}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-pressed={autoGiro}
                  aria-label={autoGiro ? 'Pausar el giro automático' : 'Activar el giro automático'}
                  onClick={() => setAutoGiro((g) => !g)}
                >
                  {autoGiro ? <Pause /> : <Play />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={6}>
                {autoGiro ? 'Pausar giro' : 'Girar sola'}
              </TooltipContent>
            </Tooltip>
          </div>
          <AnimatePresence>
            {listo && !tocado && (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground"
              >
                <RotateCw className="size-3" aria-hidden />
                Arrastra para orbitar · Ctrl + rueda para acercar · baja para entrar al Vacío
              </motion.p>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
      )}

      {/* 領域展開: cuando la barrera del vacío alcanza la cámara */}
      <div ref={capaDominio} aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center text-center" style={{ opacity: 0, visibility: 'hidden' }}>
        <div>
          <p lang="ja" className="font-kanji text-[clamp(3rem,10vw,8rem)] leading-none font-extrabold tracking-[0.12em] text-foreground [text-shadow:0_0_40px_oklch(0.75_0.14_243/0.8)]">
            領域展開
          </p>
          <p className="etiqueta mt-5 text-gojo">Expansión de dominio</p>
        </div>
      </div>

      {/* dentro del vacío: se puede recorrer */}
      <div
        ref={capaVacio}
        className="pointer-events-none absolute inset-x-0 bottom-0 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-12"
        style={{ opacity: 0, visibility: 'hidden' }}
      >
        <div className="max-w-xl">
          <p className="etiqueta mb-6 flex items-center gap-3 text-gojo">
            <span aria-hidden className="h-px w-10 bg-gojo/50" />
            Interludio · <span lang="ja" className="font-kanji tracking-[0.3em]">無量空処</span>
          </p>
          <h2 className="font-display text-[clamp(3.2rem,7.5vw,7rem)] leading-[0.9] tracking-[-0.02em]">
            El Vacío <em className="text-gojo italic">Infinito</em>
          </h2>
          <p className="mt-5 max-w-md text-base leading-relaxed text-pretty text-foreground/75">
            Gojo expandió su dominio sobre el santuario. Adentro no hay arriba ni abajo: solo un espacio sin fondo y todo lo que existe, a la vez.
          </p>
          <p className="mt-5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <RotateCw className="size-3" aria-hidden />
            Arrastra para recorrerlo · Ctrl + rueda para acercar
          </p>
        </div>
      </div>

      {/* sale hacia el color de la página, como entran las secciones siguientes */}
      <div ref={salida} aria-hidden className="pointer-events-none absolute inset-0 bg-background" style={{ opacity: 0, visibility: 'hidden' }} />
      </div>

      {!quieto && <Apertura progreso={progreso} listo={listo} error={error} onAbrir={soltarApertura} />}

      {/* carga (solo sin apertura: movimiento reducido o capturas) */}
      <AnimatePresence>
        {quieto && !listo && (
          <motion.div
            key="carga"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute inset-0 grid place-items-center"
          >
            {error ? (
              <div className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-xl border border-destructive/40 bg-card/80 p-5 text-center backdrop-blur">
                <p className="text-sm">No se pudo cargar la escena 3D.</p>
                <p className="text-xs text-muted-foreground">{error}</p>
                <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
                  Reintentar
                </Button>
              </div>
            ) : (
              <div className="flex w-56 flex-col items-center gap-3">
                <div className="h-px w-full overflow-hidden bg-border">
                  <div
                    className="h-full bg-gradient-to-r from-sukuna via-foreground to-gojo transition-[width] duration-300"
                    style={{ width: `${Math.round(progreso * 100)}%` }}
                  />
                </div>
                <p className="text-xs tabular-nums tracking-wide text-muted-foreground">
                  Expandiendo el dominio · {Math.round(progreso * 100)}%
                </p>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
