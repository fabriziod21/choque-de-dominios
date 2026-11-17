import * as THREE from 'three'

/*
  El cielo del choque de dominios del relicario.blend, traducido de su árbol de nodos.
  En Blender es un fondo en el plano de la cámara de héroe: azul estrellado a la izquierda, rojo a la derecha,
  una costura brillante y un estallido de rayos en el centro del choque.
  Aquí está anclado al mundo: cada píxel calcula su dirección y la expresa en el plano de esa cámara de héroe,
  así que desde "Plano" se ve igual que en Blender y al girar la cámara el cielo se queda en su sitio.
  Encima: relámpagos en la costura, núcleo que late (más con los cortes), estrellas que titilan, brasas rojas.
*/

const VERT = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`

const FRAG = /* glsl */ `
uniform vec3 uCamR, uCamU, uCamF;  // base de la cámara actual (mundo)
uniform vec2 uTan;                 // tan(fov/2) horizontal y vertical
uniform vec3 uR0, uU0, uF0;        // base de la cámara de héroe del .blend
uniform vec2 uCentro;              // centro del choque en su plano (CHOQUE_CENTRO)
uniform float uT;
uniform float uIntensidad;
uniform float uRojo;               // destello cuando caen los cortes de Sukuna
varying vec2 vNdc;

vec3 hash3(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}
float hash1(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float perlin(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(dot(hash3(i), f), dot(hash3(i + vec3(1, 0, 0)), f - vec3(1, 0, 0)), u.x),
                 mix(dot(hash3(i + vec3(0, 1, 0)), f - vec3(0, 1, 0)), dot(hash3(i + vec3(1, 1, 0)), f - vec3(1, 1, 0)), u.x), u.y),
             mix(mix(dot(hash3(i + vec3(0, 0, 1)), f - vec3(0, 0, 1)), dot(hash3(i + vec3(1, 0, 1)), f - vec3(1, 0, 1)), u.x),
                 mix(dot(hash3(i + vec3(0, 1, 1)), f - vec3(0, 1, 1)), dot(hash3(i + vec3(1, 1, 1)), f - vec3(1, 1, 1)), u.x), u.y), u.z);
}
float fbm(vec3 p, int octavas, float rugosidad) {
  float s = 0.0, a = 1.0, n = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= octavas) break;
    s += a * perlin(p);
    n += a;
    p *= 2.0;
    a *= rugosidad;
  }
  return clamp(0.5 + 0.75 * s / n, 0.0, 1.0);
}
float rango(float v, float a, float b) { return clamp((v - a) / (b - a), 0.0, 1.0); }

vec3 rampaAzul(float t) {
  vec3 c = mix(vec3(0.0, 0.002, 0.012), vec3(0.002, 0.02, 0.16), rango(t, 0.0, 0.25));
  c = mix(c, vec3(0.01, 0.12, 0.75), rango(t, 0.25, 0.55));
  c = mix(c, vec3(0.08, 0.42, 1.0), rango(t, 0.55, 0.8));
  return mix(c, vec3(0.65, 0.9, 1.0), rango(t, 0.8, 1.0));
}
vec3 rampaRoja(float t) {
  vec3 c = mix(vec3(0.012, 0.0, 0.001), vec3(0.14, 0.002, 0.004), rango(t, 0.0, 0.25));
  c = mix(c, vec3(0.6, 0.008, 0.01), rango(t, 0.25, 0.55));
  c = mix(c, vec3(1.0, 0.06, 0.03), rango(t, 0.55, 0.8));
  return mix(c, vec3(1.0, 0.5, 0.3), rango(t, 0.8, 1.0));
}

// estrellas en el espacio de direcciones: quedan fijas al girar la cámara, y titilan
float estrellas(vec3 d) {
  vec3 g = d * 170.0;
  vec3 i = floor(g), f = fract(g);
  float h = hash1(i);
  vec3 c = 0.25 + 0.5 * vec3(hash1(i + 7.1), hash1(i + 3.7), hash1(i + 1.3));
  float punto = 1.0 - rango(length(f - c), 0.0, 0.16);
  float titilar = 0.55 + 0.45 * sin(uT * (1.5 + 3.0 * h) + h * 60.0);
  return punto * rango(h, 0.8, 1.0) * titilar;
}

// brasas: chispas rojas que suben despacio del lado de Sukuna
float brasas(vec2 s) {
  vec2 g = (s + vec2(0.0, -uT * 0.018)) * 30.0;
  vec2 i = floor(g), f = fract(g);
  float h = hash1(vec3(i, 4.0));
  vec2 c = 0.25 + 0.5 * vec2(hash1(vec3(i, 9.0)), hash1(vec3(i, 2.0)));
  c.x += 0.12 * sin(uT * 0.8 + h * 20.0);
  float punto = 1.0 - rango(length(f - c), 0.0, 0.08);
  return punto * rango(h, 0.9, 1.0) * (0.5 + 0.5 * sin(uT * 2.0 + h * 40.0));
}

void main() {
  // dirección del píxel en el mundo y su posición en el plano de la cámara de héroe
  vec3 d = normalize(uCamR * vNdc.x * uTan.x + uCamU * vNdc.y * uTan.y + uCamF);
  float fz = dot(d, uF0);
  float frente = smoothstep(0.02, 0.35, fz);
  vec2 s = vec2(dot(d, uR0), dot(d, uU0)) / max(fz, 0.12);

  // ---- el cielo de Blender
  vec2 dd = s - uCentro;
  float largo = length(dd);
  vec2 dir = dd / max(largo, 1e-4);
  float giro = uT * 0.012;
  dir = mat2(cos(giro), -sin(giro), sin(giro), cos(giro)) * dir;

  float n0 = fbm(vec3(s * 2.4, uT * 0.01), 5, 0.62);
  vec3 polar = vec3(dir * 5.0, log(largo + 0.04) * 0.7 - uT * 0.03);
  float n1 = fbm(polar, 5, 0.6);
  float n2 = fbm(polar * 3.5, 3, 0.5);
  float remolino = rango(n1 * 0.65 + n2 * 0.35, 0.42, 0.72);
  float f1 = 1.0 / (1.0 + pow(largo / 0.55, 2.0));
  float v = (rango(n0, 0.32, 0.78) * 0.55 + remolino * (f1 + 0.25)) * (f1 * 0.9 + 0.35);

  // costura que hierve entre los dominios
  float n3 = fbm(vec3(s.x, s.y * 1.6, 3.0 + uT * 0.05) * 1.7, 4, 0.55);
  float costuraX = dd.x + (n3 - 0.5) * 0.55;
  float lado = rango(costuraX, -0.07, 0.07);
  vec3 col = mix(rampaAzul(v), rampaRoja(v), lado);

  float costura = pow(1.0 - rango(abs(costuraX), 0.0, 0.16), 2.5) * (n1 * 1.3 + 0.35);
  float pulso = 1.0 + 0.12 * sin(uT * 2.1) + 0.06 * sin(uT * 5.3) + uRojo * 0.9;
  float nucleo = pulso / (1.0 + pow(largo / (0.13 * pulso), 2.0));
  col = mix(col, vec3(1.0, 0.72, 1.0), clamp(costura * 0.8 + nucleo, 0.0, 1.0));

  // relámpagos: filamentos finos que reptan a lo largo de la costura
  float r = fbm(vec3(s * vec2(7.0, 4.0) + vec2(0.0, uT * 0.35), uT * 0.9), 4, 0.55);
  float filamento = pow(1.0 - abs(2.0 * r - 1.0), 22.0) * (1.0 - rango(abs(costuraX), 0.0, 0.2));
  filamento *= 0.6 + 0.4 * step(0.5, fract(sin(floor(uT * 9.0) * 12.9898) * 437.5)); // parpadeo eléctrico

  float est = estrellas(d) * (1.0 - lado);
  float bra = brasas(s) * lado * (1.0 - rango(largo, 0.25, 1.6) * 0.3);
  col = mix(col, vec3(0.8, 0.92, 1.0), min(est, 1.0));

  float fuerza = (v * v * 3.0 + 0.5) + costura * 5.0 + nucleo * 14.0 + est * 6.0;
  col *= fuerza * uIntensidad;
  col += vec3(1.0, 0.82, 1.0) * filamento * 2.2;
  col += vec3(1.0, 0.25, 0.08) * bra * 1.1;

  // ---- detrás de la cámara de héroe: noche estrellada, azul de un lado y rojo del otro
  float ladoMundo = smoothstep(-0.35, 0.35, dot(d, uR0));
  vec3 atras = mix(vec3(0.01, 0.025, 0.09), vec3(0.08, 0.008, 0.012), ladoMundo) * (0.6 + 0.4 * fbm(d * 3.0, 4, 0.55));
  atras += vec3(0.8, 0.92, 1.0) * estrellas(d) * 0.9 * (1.0 - ladoMundo * 0.7);
  col = mix(atras, col, frente);

  // destello rojo de los cortes, tono, viñeta y un poco de ruido contra las bandas
  col = mix(col, col * vec3(1.8, 0.3, 0.25) + vec3(0.32, 0.0, 0.01), uRojo);
  col = 1.0 - exp(-col * 1.15);
  col *= 1.0 - 0.28 * smoothstep(0.55, 1.45, length(vNdc * vec2(0.85, 1.0)));
  col = pow(col, vec3(1.0 / 2.2)) * 0.94;
  col += (hash1(vec3(gl_FragCoord.xy, uT)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`

export type Cielo = { malla: THREE.Mesh; actualizar: (camara: THREE.PerspectiveCamera, t: number, rojo?: number) => void }

/** `heroe`: base (derecha, arriba, frente) de la cámara de héroe en el espacio del visor. */
export function crearCielo(heroe: { derecha: THREE.Vector3; arriba: THREE.Vector3; frente: THREE.Vector3 }, intensidad = 0.32): Cielo {
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uCamR: { value: new THREE.Vector3(1, 0, 0) },
      uCamU: { value: new THREE.Vector3(0, 1, 0) },
      uCamF: { value: new THREE.Vector3(0, 0, -1) },
      uTan: { value: new THREE.Vector2(1, 1) },
      uR0: { value: heroe.derecha.clone().normalize() },
      uU0: { value: heroe.arriba.clone().normalize() },
      uF0: { value: heroe.frente.clone().normalize() },
      uCentro: { value: new THREE.Vector2(0.02, 0.14) },
      uT: { value: 0 },
      uIntensidad: { value: intensidad },
      uRojo: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
  })
  const malla = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  malla.frustumCulled = false
  malla.renderOrder = -1000

  const u = material.uniforms
  return {
    malla,
    actualizar(camara, t, rojo = 0) {
      const tanY = Math.tan(THREE.MathUtils.degToRad(camara.fov / 2))
      u.uTan.value.set(tanY * camara.aspect, tanY)
      const e = camara.matrixWorld.elements
      u.uCamR.value.set(e[0], e[1], e[2]).normalize()
      u.uCamU.value.set(e[4], e[5], e[6]).normalize()
      u.uCamF.value.set(-e[8], -e[9], -e[10]).normalize()
      u.uT.value = t
      u.uRojo.value = rojo
    },
  }
}
