import { useEffect, useRef } from 'react'
import { animate, useInView } from 'motion/react'
import { Revelar } from '@/components/Revelar'
import { useMovimientoReducido } from '@/hooks/usePreferencias'
import { CIFRAS, ESPIRAL, numero } from '@/lib/escena'

const ITEMS = [
  { valor: CIFRAS.gaussianasWeb, dec: 0, sufijo: '', titulo: 'Gaussianas', texto: 'dibujadas por tu navegador en cada cuadro' },
  { valor: ESPIRAL.vistas, dec: 0, sufijo: '', titulo: 'Vistas', texto: 'renderizadas en Blender para entrenar' },
  { valor: CIFRAS.iteraciones, dec: 0, sufijo: '', titulo: 'Iteraciones', texto: 'de entrenamiento en una GPU de Colab' },
  { valor: CIFRAS.megabytes, dec: 1, sufijo: 'MB', titulo: 'Peso', texto: 'del modelo 3D completo, ya comprimido' },
]

export function Cifras() {
  return (
    <section id="cifras" aria-labelledby="cifras-titulo" className="mx-auto max-w-6xl scroll-mt-8 px-5 pb-28 sm:px-8 sm:pb-40">
      <Revelar className="flex items-end justify-between gap-6 border-b border-foreground/15 pb-5">
        <h2 id="cifras-titulo" className="etiqueta text-muted-foreground">
          Ficha técnica
        </h2>
        <p aria-hidden className="font-kanji text-sm tracking-[0.5em] text-foreground/40">
          記録
        </p>
      </Revelar>
      <dl className="grid sm:grid-cols-2 lg:grid-cols-4">
        {ITEMS.map((it, i) => (
          <Revelar
            key={it.titulo}
            retraso={i * 0.09}
            className="flex flex-col border-b border-foreground/10 py-9 sm:odd:pr-6 sm:even:border-l sm:even:pl-6 lg:border-b-0 lg:border-l lg:px-6 lg:first:border-l-0 lg:first:pl-0"
          >
            <dt className="etiqueta flex gap-3 text-muted-foreground">
              <span className="text-foreground/45">0{i + 1}</span>
              {it.titulo}
            </dt>
            <dd className="mt-7 font-display text-[clamp(3.1rem,5.2vw,4.6rem)] leading-none tracking-[-0.02em]">
              <Contador valor={it.valor} dec={it.dec} />
              {it.sufijo && <span className="ml-2 font-mono text-[0.26em] tracking-[0.15em] text-muted-foreground">{it.sufijo}</span>}
            </dd>
            <dd className="mt-5 max-w-[15rem] text-sm leading-relaxed text-muted-foreground">{it.texto}</dd>
          </Revelar>
        ))}
      </dl>
    </section>
  )
}

/** Cuenta desde cero cuando entra en pantalla. El valor final está siempre disponible para lectores de pantalla. */
function Contador({ valor, dec }: { valor: number; dec: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const visto = useInView(ref, { once: true, margin: '-12% 0px' })
  const quieto = useMovimientoReducido()

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (quieto) {
      el.textContent = numero(valor, dec)
      return
    }
    if (!visto) return
    const c = animate(0, valor, { duration: 2.2, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => (el.textContent = numero(v, dec)) })
    return () => c.stop()
  }, [visto, quieto, valor, dec])

  return (
    <>
      <span ref={ref} aria-hidden>
        {numero(0, dec)}
      </span>
      <span className="sr-only">{numero(valor, dec)}</span>
    </>
  )
}
