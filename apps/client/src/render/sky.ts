import * as THREE from 'three';

/**
 * Cielo de tarde con nubes. Se calcula una vez al arrancar y se guarda en un cubo:
 * dibujarlo luego cuesta lo mismo que una textura.
 */
/** Color del horizonte: lo fija el paisaje al crear el entorno. */
export const HORIZON = new THREE.Color(0.62, 0.68, 0.74);

const material = (sun: THREE.Vector3, clear: number) => new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { sol: { value: sun }, disco: { value: 0 }, horizonte: { value: HORIZON }, claro: { value: clear } },
  vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform vec3 sol, horizonte; uniform float disco, claro; varying vec3 vDir;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float ruido(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);
    float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int k = 0; k < 7; k++) { s += a * ruido(p); p = R * p * 2.03 + 17.1; a *= 0.5; } return s; }
    float cumulo(vec2 p) { vec2 w = vec2(fbm(p * 0.9 + 3.1), fbm(p * 0.9 + 9.7)); return fbm(p + w * 0.9); }
    void main() {
      vec3 d = normalize(vDir); float y = max(d.y, 0.0), c = max(dot(d, sol), 0.0);
      vec3 cielo = mix(vec3(0.085, 0.2, 0.47), vec3(0.24, 0.42, 0.68), exp(-y * 3.4));
      cielo = mix(cielo, horizonte, exp(-y * 9.0));
      // Calima cálida alrededor del sol
      cielo += vec3(1.0, 0.72, 0.42) * (0.5 * pow(c, 6.0) * exp(-y * 1.6) + 0.55 * pow(c, 48.0) + 1.6 * pow(c, 600.0));
      if (d.y > 0.012) {
        float lejos = exp(-0.16 / (y + 0.012));
        vec2 p = d.xz / (y + 0.11) * 1.15 + 4.0, hs = normalize(sol.xz) * 0.16;
        // Cirros altos, peinados por el viento
        vec2 q = d.xz / (y + 0.2) * vec2(0.9, 2.6);
        float ci = smoothstep(0.5, 0.86, fbm(q + fbm(q * 1.7) * 0.8)) * 0.42;
        cielo = mix(cielo, vec3(1.02, 0.98, 0.94) * (0.95 + 0.7 * pow(c, 5.0)), ci * lejos);
        // Cúmulos: la luz sale de comparar la densidad hacia el sol
        float a = cumulo(p), b = cumulo(p + hs), dens = smoothstep(0.53 + claro, 0.7 + claro, a);
        float luz = clamp(0.62 + (a - b) * 3.4, 0.0, 1.0) * (1.0 - 0.45 * smoothstep(0.62, 0.85, a));
        vec3 nube = mix(vec3(0.42, 0.48, 0.58), vec3(1.5, 1.36, 1.18), luz) + vec3(1.4, 0.95, 0.55) * pow(c, 9.0) * (1.0 - dens) * 1.3;
        cielo = mix(cielo, mix(horizonte * 1.08, nube, smoothstep(0.02, 0.2, y)), dens * lejos * 0.95);
      }
      cielo += disco * vec3(40.0, 32.0, 22.0) * smoothstep(0.99992, 0.99997, dot(d, sol));
      cielo = mix(cielo, horizonte * vec3(0.42, 0.44, 0.36), smoothstep(0.0, -0.06, d.y));
      gl_FragColor = vec4(cielo, 1.0);
    }`,
});

export function bakeSky(r: THREE.WebGLRenderer, sun: THREE.Vector3, size: number, clear = 0): { background: THREE.Texture; environment: THREE.Texture } {
  const mat = material(sun, clear), scene = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat);
  scene.add(dome);
  const pmrem = new THREE.PMREMGenerator(r), environment = pmrem.fromScene(scene, 0, 0.1, 100).texture;
  mat.uniforms.disco.value = 1;
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
  new THREE.CubeCamera(0.1, 100, rt).update(r, scene);
  dome.geometry.dispose(); mat.dispose(); pmrem.dispose();
  return { background: rt.texture, environment };
}
