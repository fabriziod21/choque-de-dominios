import { useEffect, useRef, useState } from 'react'
import { animate, useInView } from 'motion/react'
import { Encabezado } from '@/components/Revelar'
import { useMovimientoReducido } from '@/hooks/usePreferencias'

/*
  Epílogo II: el original contra lo que se ve en vivo, separados por un corte de Sukuna.
  El divisor es un tajo rojo inclinado; al entrar en pantalla cruza la imagen solo (de derecha a la mitad)
  y después se arrastra.
*/

const SESGO = 8 // % de ancho que se inclina el corte de arriba a abajo

export function Comparador() {
  const quieto = useMovimientoReducido()
  const [corte, setCorte] = useState(quieto ? 50 : 100)
  const figura = useRef<HTMLElement>(null)
  const visto = useInView(figura, { once: true, margin: '-20% 0px' })
  const tocado = useRef(false)

  // el tajo que abre la comparación
  useEffect(() => {
    if (!visto || quieto) return
    const c = animate(100, 50, {
      duration: 1.1,
      delay: 0.25,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        if (!tocado.current) setCorte(v)
      },
    })
    return () => c.stop()
  }, [visto, quieto])

  const arriba = corte + SESGO / 2
  const abajo = corte - SESGO / 2

  return (
    <section id="comparar" className="relative scroll-mt-8 overflow-hidden px-5 py-28 sm:px-8 sm:py-36">
      <div aria-hidden className="pointer-events-none absolute top-1/3 -left-1/4 size-[60vmax] rounded-full bg-[radial-gradient(closest-side,oklch(0.5_0.2_24/0.14),transparent)]" />
      <div aria-hidden className="pointer-events-none absolute top-1/4 -right-1/4 size-[60vmax] rounded-full bg-[radial-gradient(closest-side,oklch(0.55_0.14_243/0.12),transparent)]" />

      <div className="relative mx-auto flex max-w-6xl flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <Encabezado marca="02 · El corte" titulo="Original contra *en vivo*" />
        <p className="max-w-xs text-[1.05rem] leading-relaxed text-pretty text-muted-foreground lg:pb-3 lg:text-right">
          Arrastra el tajo. A un lado, el fotograma original; al otro, la misma escena dibujada en este momento.
        </p>
      </div>

      <figure
        ref={figura}
        className="relative mx-auto mt-14 aspect-[4/3] w-[min(100%,calc(80svh*4/3))] overflow-hidden rounded-[1.25rem] border border-white/10 bg-black select-none"
      >
        <img src="/img/compara-splat.webp" alt="La escena en vivo" width={800} height={600} className="absolute inset-0 size-full object-cover" draggable={false} />
        <img
          src="/img/compara-blender.webp"
          alt="El fotograma original"
          width={800}
          height={600}
          className="absolute inset-0 size-full object-cover"
          style={{ clipPath: `polygon(0 0, ${arriba}% 0, ${abajo}% 100%, 0 100%)` }}
          draggable={false}
        />

        {/* el tajo: brillo carmesí difuso + filo al rojo blanco */}
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full blur-[7px]">
          <line x1={arriba} y1={-2} x2={abajo} y2={102} stroke="var(--sukuna)" strokeWidth={14} vectorEffect="non-scaling-stroke" />
        </svg>
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full">
          <line x1={arriba} y1={-2} x2={abajo} y2={102} stroke="oklch(0.7 0.22 24)" strokeWidth={3} vectorEffect="non-scaling-stroke" />
          <line x1={arriba} y1={-2} x2={abajo} y2={102} stroke="#ffe8e4" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        </svg>
        <span
          aria-hidden
          lang="ja"
          className="pointer-events-none absolute top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-sukuna/60 bg-black/65 font-kanji text-2xl font-extrabold text-sukuna shadow-[0_0_36px_oklch(0.6_0.22_24/0.65)] backdrop-blur-sm"
          style={{ left: `${corte}%` }}
        >
          斬
        </span>

        <figcaption className="pointer-events-none absolute inset-x-0 top-0 flex justify-between p-4 sm:p-5">
          <span className="etiqueta rounded-md bg-black/55 px-2.5 py-1.5 text-foreground/85 backdrop-blur-sm">
            <span lang="ja" className="font-kanji tracking-[0.2em]">原画</span> · Original
          </span>
          <span className="etiqueta rounded-md bg-black/55 px-2.5 py-1.5 text-foreground/85 backdrop-blur-sm">
            En vivo · <span lang="ja" className="font-kanji tracking-[0.2em]">再現</span>
          </span>
        </figcaption>

        <input
          type="range"
          min={0}
          max={100}
          step={0.5}
          value={corte}
          onPointerDown={() => (tocado.current = true)}
          onKeyDown={() => (tocado.current = true)}
          onChange={(e) => setCorte(Number(e.target.value))}
          aria-label="Cuánto se ve del fotograma original"
          className="absolute inset-0 size-full cursor-ew-resize appearance-none opacity-0"
        />
      </figure>
    </section>
  )
}
