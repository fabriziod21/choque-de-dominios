import { MotionConfig } from 'motion/react'
import { Comparador } from '@/components/Comparador'
import { DosContraUno } from '@/components/DosContraUno'
import { Espiral } from '@/components/Espiral'
import { Final } from '@/components/Final'
import { Hero } from '@/components/Hero'
import { Pie } from '@/components/Pie'
import { Purpura } from '@/components/Purpura'
import { RuedaMahoraga } from '@/components/RuedaMahoraga'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useMovimientoReducido } from '@/hooks/usePreferencias'
import { useScrollSuave } from '@/hooks/useScrollSuave'

// el manifiesto, las cifras y el proceso quedaron en _retirado/; la espiral y el comparador se quedan (le gustan).
// El Vacío Infinito ya no es una sección aparte: se expande dentro de la escena de la portada (vacioMundo.ts)
export default function App() {
  const quieto = useMovimientoReducido()
  useScrollSuave(!quieto)

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={200}>
        <main>
          <Hero />
          <Purpura />
          <DosContraUno />
          <Espiral />
          <Comparador />
          <Final />
        </main>
        <Pie />
        <RuedaMahoraga />
        <div aria-hidden className="pelicula" />
      </TooltipProvider>
    </MotionConfig>
  )
}
