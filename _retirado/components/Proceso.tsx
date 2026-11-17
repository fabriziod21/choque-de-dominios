import { Box, Cpu, Globe, Orbit, type LucideIcon } from 'lucide-react'
import { Encabezado, Revelar } from '@/components/Revelar'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CIFRAS, ESPIRAL, numero } from '@/lib/escena'

type Paso = { icono: LucideIcon; titulo: string; texto: string; datos: string[] }

const PASOS: Paso[] = [
  {
    icono: Box,
    titulo: 'Escena en Blender',
    texto: 'Los dos personajes, generados con Tripo3D, iluminados con una luz roja y otra azul que salen de los puños.',
    datos: [`${numero(CIFRAS.triangulosModelo / 1e6, 2)} M triángulos`, 'Texturas 4K', 'EEVEE'],
  },
  {
    icono: Orbit,
    titulo: `${ESPIRAL.vistas} vistas en espiral`,
    texto: 'La cámara da dos vueltas completas. Las poses se exportan desde Blender, así que no hace falta estimarlas con COLMAP.',
    datos: [`${ESPIRAL.resolucion} × ${ESPIRAL.resolucion}`, `~${CIFRAS.segundosPorVista} s por render`, 'Poses exactas'],
  },
  {
    icono: Cpu,
    titulo: 'Entrenamiento',
    texto: `3D Gaussian Splatting en Google Colab: parte de ${numero(CIFRAS.puntosIniciales)} puntos y aprende ${numero(CIFRAS.gaussianasEntrenadas)} gaussianas que reproducen cada vista.`,
    datos: ['GPU T4', `${numero(CIFRAS.iteraciones)} iteraciones`, '~30 min'],
  },
  {
    icono: Globe,
    titulo: 'Limpieza y web',
    texto: 'Fuera las gaussianas casi transparentes, los flotantes y el piso. Se recentra y se comprime a PLY conservando el color que cambia con el ángulo.',
    datos: [`${numero(CIFRAS.gaussianasWeb)} gaussianas`, `${numero(CIFRAS.megabytes, 1)} MB`, 'Spark + three.js'],
  },
]

export function Proceso() {
  return (
    <section id="proceso" className="scroll-mt-8 border-t border-border bg-card/20">
      <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8 sm:py-32">
        <Encabezado marca="02 · El proceso" titulo="Del modelo 3D al navegador, en *cuatro pasos*">
            <p>
              Un gaussian splat no es una malla: son cientos de miles de manchas semitransparentes con posición, forma y color.
              Se entrenan comparándolas con los renders hasta que, vistas desde cualquier cámara, reproducen la imagen.
            </p>
        </Encabezado>

        <ol className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PASOS.map((p, i) => (
            <li key={p.titulo} className="h-full">
              <Revelar retraso={i * 0.08} className="h-full">
                <Card className="h-full gap-5 bg-card/60 py-5 [--card-spacing:--spacing(5)]">
                  <CardHeader className="gap-3">
                    <div className="flex items-center justify-between">
                      <span className="grid size-9 place-items-center rounded-lg border border-border bg-background/60">
                        <p.icono className="size-4" aria-hidden />
                      </span>
                      <span className="text-xs tabular-nums text-muted-foreground">0{i + 1}</span>
                    </div>
                    <CardTitle className="text-lg font-semibold tracking-tight">{p.titulo}</CardTitle>
                    <CardDescription className="leading-relaxed">{p.texto}</CardDescription>
                  </CardHeader>
                  <CardContent className="mt-auto flex flex-wrap gap-1.5">
                    {p.datos.map((d) => (
                      <Badge key={d} variant="outline" className="h-6 px-2.5 font-normal text-muted-foreground">
                        {d}
                      </Badge>
                    ))}
                  </CardContent>
                </Card>
              </Revelar>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
