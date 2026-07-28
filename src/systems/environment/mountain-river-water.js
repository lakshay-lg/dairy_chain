// Cozy toon water materials for MountainRiver_Runtime.glb (Three.js r170).
// COLOR_1.r stores water depth, COLOR_1.g stores painted foam, and
// COLOR_0.a stores artist-authored fall/impact opacity.
import * as THREE from 'three';

const DEFAULT_PALETTE = Object.freeze({
  deep: 0x1e6a61,
  mid: 0x58ada9,
  light: 0x9ddcd1,
  foam: 0xecf2e5,
  mist: 0xcfe9df,
});

function color(value) {
  return value && value.isColor ? value.clone() : new THREE.Color(value);
}

function palette(overrides = {}) {
  return {
    deep: color(overrides.deep ?? DEFAULT_PALETTE.deep),
    mid: color(overrides.mid ?? DEFAULT_PALETTE.mid),
    light: color(overrides.light ?? DEFAULT_PALETTE.light),
    foam: color(overrides.foam ?? DEFAULT_PALETTE.foam),
    mist: color(overrides.mist ?? DEFAULT_PALETTE.mist),
  };
}

function hashGrid(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x, y, cells, seed) {
  const gx = x * cells;
  const gy = y * cells;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const wrap = value => ((value % cells) + cells) % cells;
  const a = hashGrid(wrap(ix), wrap(iy), seed);
  const b = hashGrid(wrap(ix + 1), wrap(iy), seed);
  const c = hashGrid(wrap(ix), wrap(iy + 1), seed);
  const d = hashGrid(wrap(ix + 1), wrap(iy + 1), seed);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(a, b, sx),
    THREE.MathUtils.lerp(c, d, sx),
    sy,
  );
}

// `monochrome` writes one noise value into R, G and B instead of four
// independently seeded channels. The four-channel form is what the water
// shaders sample per-channel; used as a colour map it renders as coloured
// static, so surfaces that tint it (river banks) want the monochrome form.
export function createNoiseTexture(size = 64, { monochrome = false } = {}) {
  const data = new Uint8Array(size * size * 4);
  const seeds = [17, 43, 89, 137];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const offset = (y * size + x) * 4;
      if (monochrome) {
        const n =
          valueNoise(u, v, 4, seeds[0]) * 0.56 +
          valueNoise(u, v, 8, seeds[0] + 19) * 0.29 +
          valueNoise(u, v, 16, seeds[0] + 47) * 0.15;
        // Compress into the upper half so tinting it stays readable as mud
        // rather than swinging all the way to black.
        const value = Math.round(THREE.MathUtils.clamp(0.5 + n * 0.5, 0, 1) * 255);
        data[offset] = value;
        data[offset + 1] = value;
        data[offset + 2] = value;
        data[offset + 3] = 255;
        continue;
      }
      for (let channel = 0; channel < 4; channel += 1) {
        const seed = seeds[channel];
        const n =
          valueNoise(u, v, 4, seed) * 0.56 +
          valueNoise(u, v, 8, seed + 19) * 0.29 +
          valueNoise(u, v, 16, seed + 47) * 0.15;
        data[offset + channel] = Math.round(THREE.MathUtils.clamp(n, 0, 1) * 255);
      }
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = 'MountainRiver_CozyNoise64';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createWaterMaterial(options = {}) {
  const p = palette(options.palette);
  const noiseTexture = options.noiseTexture ?? createNoiseTexture(options.noiseSize);
  const material = new THREE.ShaderMaterial({
    name: 'MountainRiver_CozySurface',
    side: THREE.DoubleSide,
    transparent: false,
    depthTest: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uNoise: { value: noiseTexture },
      uDeep: { value: p.deep },
      uMid: { value: p.mid },
      uLight: { value: p.light },
      uFoam: { value: p.foam },
      uSpeed: { value: options.speed ?? 0.035 },
    },
    vertexShader: /* glsl */`
      attribute vec4 color_1;
      varying vec2 vUv;
      varying vec2 vWaterData;
      void main() {
        vUv = uv;
        vWaterData = color_1.rg;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform float uSpeed;
      uniform sampler2D uNoise;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uLight;
      uniform vec3 uFoam;
      varying vec2 vUv;
      varying vec2 vWaterData;

      float aastep(float threshold, float value) {
        float width = max(fwidth(value) * 0.8, 0.006);
        return smoothstep(threshold - width, threshold + width, value);
      }

      void main() {
        vec2 flowA = vUv * vec2(1.55, 4.5) + vec2(uTime * 0.008, uTime * uSpeed);
        vec2 flowB = vUv * vec2(4.2, 2.1) + vec2(-uTime * 0.013, uTime * uSpeed * 0.63);
        float n1 = texture2D(uNoise, flowA).r;
        float n2 = texture2D(uNoise, flowB + vec2(0.31, 0.17)).g;
        float n3 = texture2D(uNoise, vUv * 7.0 + vec2(uTime * 0.011, -uTime * 0.009)).b;

        float depth = smoothstep(0.06, 0.9, vWaterData.r);
        vec3 water = mix(uMid, uDeep, depth * 0.72);
        water = mix(water, uLight, (n3 - 0.35) * 0.08);
        float brokenWave = n1 * n2 + n3 * 0.16;
        float crest = aastep(0.57, brokenWave);
        float fineCrest = aastep(0.7, n2 * n3);
        water = mix(water, uLight, clamp(crest * 0.48 + fineCrest * 0.2, 0.0, 0.62));

        float paintedFoam = clamp(vWaterData.g, 0.0, 1.0);
        float foamField = paintedFoam * (0.7 + n1 * 0.38) + crest * paintedFoam * 0.22;
        float foam = aastep(0.48, foamField);
        water = mix(water, uFoam, foam * 0.94);
        gl_FragColor = vec4(water, 1.0);
      }`,
  });
  material.userData.outlineParameters = { visible: false };
  material.userData.ownsNoiseTexture = !options.noiseTexture;
  return material;
}

export function createWaterfallMaterial(options = {}) {
  const p = palette(options.palette);
  const noiseTexture = options.noiseTexture ?? createNoiseTexture(options.noiseSize);
  const material = new THREE.ShaderMaterial({
    name: 'MountainRiver_CozyWaterfall',
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uNoise: { value: noiseTexture },
      uDeep: { value: p.deep },
      uMid: { value: p.mid },
      uLight: { value: p.light },
      uFoam: { value: p.foam },
      uSpeed: { value: options.speed ?? 0.055 },
    },
    vertexShader: /* glsl */`
      attribute vec4 color;
      uniform float uTime;
      varying vec2 vUv;
      varying vec4 vColor;
      void main() {
        vUv = uv;
        vColor = color;
        vec3 p = position;
        float down = 1.0 - uv.y;
        p.x += sin(uv.y * 17.0 + uTime * 2.1) * 0.022 * down;
        p.x += sin(uv.y * 31.0 - uTime * 1.35) * 0.009 * down;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform float uSpeed;
      uniform sampler2D uNoise;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uLight;
      uniform vec3 uFoam;
      varying vec2 vUv;
      varying vec4 vColor;

      float aastep(float threshold, float value) {
        float width = max(fwidth(value) * 0.8, 0.006);
        return smoothstep(threshold - width, threshold + width, value);
      }

      void main() {
        vec2 streakUv = vec2(vUv.x * 1.8 + uTime * 0.008, vUv.y * 0.12 + uTime * uSpeed);
        float n1 = texture2D(uNoise, streakUv).r;
        float n2 = texture2D(uNoise, vUv * vec2(3.7, 0.38) + vec2(-uTime * 0.012, uTime * 0.041)).g;
        float n3 = texture2D(uNoise, vUv * vec2(1.2, 1.8) + vec2(uTime * 0.019, -uTime * 0.027)).b;

        float edgeGradient = 1.0 - abs(vUv.x - 0.5) * 2.0;
        edgeGradient -= (n3 - 0.5) * 0.17;
        if (edgeGradient < 0.035 || vColor.a < 0.015) discard;
        float edgeHighlight = 1.0 - aastep(0.17, edgeGradient);
        float strand = 1.0 - abs(n1 - 0.5) * 2.0;
        strand = aastep(0.61, strand * strand * strand);

        float shine1 = 1.0 - clamp(abs(vUv.y - 0.62) * 4.5, 0.0, 1.0);
        float shine2 = 1.0 - clamp(abs(vUv.y - 0.31) * 5.0, 0.0, 1.0);
        float shine = aastep(0.84, max(shine1 - n2 * 0.16, shine2 - n2 * 0.22));
        float baseShadow = 1.0 - smoothstep(0.06, 0.3, vUv.y + (n2 - 0.5) * 0.08);
        float baseFoam = 1.0 - aastep(0.055, vUv.y - n3 * 0.025);

        vec3 water = uMid;
        water = mix(water, uDeep, baseShadow * 0.9);
        water = mix(water, uLight, shine * 0.72);
        water = mix(water, uFoam, max(max(strand, edgeHighlight), baseFoam));
        float alpha = smoothstep(0.015, 0.34, vColor.a) * (0.84 + n2 * 0.14);
        gl_FragColor = vec4(water, alpha);
      }`,
  });
  material.userData.outlineParameters = { visible: false };
  material.userData.ownsNoiseTexture = !options.noiseTexture;
  return material;
}

export function createImpactFoamMaterial(options = {}) {
  const p = palette(options.palette);
  const noiseTexture = options.noiseTexture ?? createNoiseTexture(options.noiseSize);
  const material = new THREE.ShaderMaterial({
    name: 'MountainRiver_CozyImpactFoam',
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uTime: { value: 0 },
      uNoise: { value: noiseTexture },
      uLight: { value: p.light },
      uFoam: { value: p.foam },
      uSpeed: { value: options.speed ?? 0.34 },
    },
    vertexShader: /* glsl */`
      attribute vec4 color;
      varying vec2 vUv;
      varying vec4 vColor;
      void main() {
        vUv = uv;
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform float uSpeed;
      uniform sampler2D uNoise;
      uniform vec3 uLight;
      uniform vec3 uFoam;
      varying vec2 vUv;
      varying vec4 vColor;

      float aastep(float threshold, float value) {
        float width = max(fwidth(value) * 0.75, 0.008);
        return smoothstep(threshold - width, threshold + width, value);
      }

      void main() {
        vec2 centred = (vUv - 0.5) * 2.0;
        float radial = length(centred);
        float noiseA = texture2D(uNoise, vUv * 3.2 + vec2(-uTime * 0.018, uTime * 0.013)).r;
        float noiseB = texture2D(uNoise, vUv * 7.0 + vec2(uTime * 0.022, -uTime * 0.017)).g;
        float phase = fract(radial * 3.15 - uTime * uSpeed + noiseA * 0.14);
        float ring = 1.0 - abs(phase - 0.5) * 2.0;
        ring = aastep(0.66, ring * ring * ring);
        float centre = pow(max(1.0 - radial, 0.0), 3.0);
        float broken = aastep(0.42, noiseA * 0.72 + noiseB * 0.38);
        float rimFade = 1.0 - smoothstep(0.64, 1.0, radial);
        float alpha = max(ring * broken * 0.86, centre * 0.62) * rimFade;
        alpha *= clamp(vColor.a * 2.7, 0.0, 1.0);
        if (alpha < 0.015) discard;
        vec3 foam = mix(uLight, uFoam, 0.72 + noiseB * 0.2);
        gl_FragColor = vec4(foam, alpha);
      }`,
  });
  material.userData.outlineParameters = { visible: false };
  material.userData.ownsNoiseTexture = !options.noiseTexture;
  return material;
}

export function createMistMaterial(options = {}) {
  const p = palette(options.palette);
  const noiseTexture = options.noiseTexture ?? createNoiseTexture(options.noiseSize);
  const material = new THREE.ShaderMaterial({
    name: 'MountainRiver_CozyMist',
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uNoise: { value: noiseTexture },
      uMist: { value: p.mist },
      uOpacity: { value: options.opacity ?? 0.2 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform float uOpacity;
      uniform sampler2D uNoise;
      uniform vec3 uMist;
      varying vec2 vUv;

      void main() {
        float n1 = texture2D(uNoise, vUv * 1.8 + vec2(uTime * 0.018, -uTime * 0.012)).b;
        float n2 = texture2D(uNoise, vUv * 3.6 + vec2(-uTime * 0.013, uTime * 0.019)).a;
        vec2 p = (vUv - 0.5) * vec2(1.0, 1.55);
        p.x += (n1 - 0.5) * 0.16;
        p.y += (n2 - 0.5) * 0.1;
        float body = 1.0 - smoothstep(0.23, 0.72, length(p));
        float edgeFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        edgeFade *= smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
        float alpha = body * edgeFade * (0.56 + n1 * 0.3 + n2 * 0.14) * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uMist, alpha);
      }`,
  });
  material.userData.outlineParameters = { visible: false };
  material.userData.ownsNoiseTexture = !options.noiseTexture;
  return material;
}

export function createWaterMaterialSet(options = {}) {
  const noiseTexture = options.noiseTexture ?? createNoiseTexture(options.noiseSize);
  const shared = { noiseTexture, palette: options.palette };
  const surface = createWaterMaterial({ ...shared, speed: options.surfaceSpeed });
  const waterfall = createWaterfallMaterial({ ...shared, speed: options.waterfallSpeed });
  const impactFoam = createImpactFoamMaterial({ ...shared, speed: options.foamSpeed });
  const mist = createMistMaterial({ ...shared, opacity: options.mistOpacity });
  const materials = [surface, waterfall, impactFoam, mist];

  return {
    surface,
    waterfall,
    impactFoam,
    mist,
    update(time) {
      for (const material of materials) material.uniforms.uTime.value = time;
    },
    dispose() {
      for (const material of materials) material.dispose();
      if (!options.noiseTexture) noiseTexture.dispose();
    },
  };
}
