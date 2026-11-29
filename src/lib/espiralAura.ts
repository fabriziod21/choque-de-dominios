import { dyno, type SplatMesh } from '@sparkjsdev/spark'

/*
  Las auras de los puños, encendidas (referencia: la portada coloreada de la pelea, la misma pose del modelo: el puño
  de Sukuna envuelto en rojo y el de Gojo en celeste casi blanco). Sin animación: solo color y luz, fijos.
  Las auras son las gaussianas blancas que el splat ya trae dentro de las piezas del aura del .glb de Tripo; se tiñen
  del color de cada uno y su luz tiñe el puño y el antebrazo de cada uno. Todo en la GPU, una sola vez.
*/

type V3 = readonly [number, number, number]

// coordenadas del splat (three, el centro del choque en el origen). Cajas = las piezas del aura en el .blend;
// centro = el promedio de sus gaussianas blancas
const AURAS = {
  sukuna: { lo: [-0.04, 0.165, -0.122] as V3, hi: [0.114, 0.393, 0.094] as V3, centro: [0.055, 0.283, 0.007] as V3, color: [1.0, 0.16, 0.06] as V3, blanco: 0.28 },
  gojo: { lo: [0.32, 0.018, 0.013] as V3, hi: [0.501, 0.201, 0.213] as V3, centro: [0.42, 0.118, 0.135] as V3, color: [0.45, 0.82, 1.0] as V3, blanco: 0.6 },
} as const

const vec = (p: V3) => `vec3(${p.map((x) => x.toFixed(3)).join(', ')})`
const caja = (a: (typeof AURAS)[keyof typeof AURAS]) =>
  `step(${vec(a.lo)}.x, c.x) * step(c.x, ${vec(a.hi)}.x) * step(${vec(a.lo)}.y, c.y) * step(c.y, ${vec(a.hi)}.y) * step(${vec(a.lo)}.z, c.z) * step(c.z, ${vec(a.hi)}.z)`

export function encenderAuras(malla: SplatMesh) {
  const S = AURAS.sukuna, G = AURAS.gojo
  malla.worldModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const encender = new dyno.Dyno({
      inTypes: { gsplat: dyno.Gsplat },
      outTypes: { gsplat: dyno.Gsplat },
      statements: ({ inputs, outputs }) => {
        const g = inputs.gsplat
        return [
          `${outputs.gsplat} = ${g};`,
          `vec3 c = ${g}.center;`,
          `vec3 col = ${g}.rgba.rgb;`,
          // el aura: blanca en el splat (las gaussianas casi blancas dentro de su caja)
          `float blanco = smoothstep(0.6, 0.78, min(col.r, min(col.g, col.b)));`,
          `float enS = ${caja(S)};`,
          `float enG = ${caja(G)};`,
          `float wAura = blanco * max(enS, enG);`,
          `vec3 aura = enS * mix(${vec(S.color)}, vec3(1.0), ${S.blanco.toFixed(2)}) + enG * mix(${vec(G.color)}, vec3(1.0), ${G.blanco.toFixed(2)});`,
          // su luz sobre lo que está cerca (el puño, el antebrazo)
          `float lS = (1.0 - smoothstep(0.04, 0.26, distance(c, ${vec(S.centro)}))) * (1.0 - wAura);`,
          `float lG = (1.0 - smoothstep(0.04, 0.26, distance(c, ${vec(G.centro)}))) * (1.0 - wAura);`,
          `vec3 luz = col * (1.0 + lS * (${vec(S.color)} * 1.1 - 0.25) + lG * (${vec(G.color)} * 0.9 - 0.1)) + (lS * ${vec(S.color)} + lG * ${vec(G.color)}) * 0.06;`,
          `${outputs.gsplat}.rgba.rgb = mix(luz, aura * 1.15, wAura);`,
        ]
      },
    })
    return { gsplat: encender.apply({ gsplat }).gsplat }
  })
  malla.updateVersion()
}
