// ============================================================
// RIVER SYSTEM — curve-driven, single draw call, GPU-animated
// ============================================================
import * as THREE from 'three';

/**
 * Builds a river mesh + bridge following a CatmullRom curve.
 * Designed for mid-range Android: one merged BufferGeometry,
 * vertex-shader wave displacement (no CPU per-frame vertex work),
 * cheap fragment shader (no reflections/refractions).
 */

// ---- 1. Define the river path ----
// Author these points to match your city layout (world units).
// Keep Y near 0 (or your river floor height) — displacement happens in-shader.
function createRiverCurve(points) {
  if (!points) {
    points = [
      new THREE.Vector3(-325, 1, 28.6),
      new THREE.Vector3(-162, 1, 81),
      new THREE.Vector3(-186, 1, -17),

    ];
  }
  return new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);
}

// ---- 2. Build the river ribbon geometry ----
// One long strip of quads following the curve, subdivided across width
// so vertex-shader wave displacement can actually bend the surface
// (a 2-vert-wide strip can only tilt rigidly, never bump/curve).
function createRiverGeometry(curve, {
  width = 8,
  segments = 60,       // lower = cheaper, along-length resolution
  widthSegments = 4,    // verts across width = widthSegments + 1. Keep low; this is what lets waves show real curvature.
} = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const up = new THREE.Vector3(0, 1, 0);
  const cols = widthSegments + 1;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();

    // perpendicular (in XZ plane) to tangent = river cross direction
    const side = new THREE.Vector3().crossVectors(up, tangent).normalize();

    for (let j = 0; j < cols; j++) {
      const wT = j / widthSegments; // 0 = left bank, 1 = right bank
      const offset = (0.5 - wT) * width; // +width/2 at left, -width/2 at right
      const p = point.clone().addScaledVector(side, offset);

      positions.push(p.x, p.y, p.z);
      // U across width (0..1), V along length — used for scroll direction
      uvs.push(wT, t * segments * 0.5);
    }

    if (i < segments) {
      for (let j = 0; j < widthSegments; j++) {
        const a = i * cols + j;
        const b = a + 1;
        const c = (i + 1) * cols + j;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return geometry;
}

// ---- 3. Water shader material ----
// Vertex shader: real height displacement (GPU-only cost, cheap now that
// geometry has a few verts across width to actually curve, not just tilt).
// Fragment shader: depth gradient, layered scrolling noise, current streaks,
// bank foam — same approach as before, now paired with real geometric bumps.
function createWaterMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uColorShallow: { value: new THREE.Color(0x6fc6e0) },
    uColorDeep: { value: new THREE.Color(0x0d3a52) },
    uFlowSpeed: { value: 0.5 },
    uWaveHeight: { value: 0.35 },
    // Base lift above the mesh's authored Y so the lowest wave trough
    // (max combined amplitude ~1.0 * uWaveHeight) still stays above ground.
    uBaseHeight: { value: 0.45 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float uTime;
      uniform float uFlowSpeed;
      uniform float uWaveHeight;
      uniform float uBaseHeight;

      varying vec2 vUv;
      varying float vWave;

      void main() {
        vUv = uv;

        // uv.y = distance along river, uv.x = position across width
        float flowCoord = uv.y - uTime * uFlowSpeed;

        // stacked sine waves, cheap and now visible since width has real verts
        float w =
          sin(flowCoord * 1.6 + uv.x * 2.0) * 0.5 +
          sin(flowCoord * 3.1 - uv.x * 3.5) * 0.3 +
          sin(flowCoord * 5.4 + uv.x * 1.2) * 0.2;

        vWave = w;

        vec3 pos = position;
        pos.y += uBaseHeight + w * uWaveHeight;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColorShallow;
      uniform vec3 uColorDeep;
      uniform float uFlowSpeed;

      varying vec2 vUv;
      varying float vWave;

      // cheap pseudo-noise, single sine-based hash, no texture sampling
      float wave(vec2 uv, float freq, float speed, float angle) {
        vec2 dir = vec2(cos(angle), sin(angle));
        float coord = dot(uv, dir) * freq - uTime * speed;
        return sin(coord);
      }

      void main() {
        // ---- depth gradient: strong dark center, lighter banks ----
        float edge = abs(vUv.x - 0.5) * 2.0; // 0 at center, 1 at banks
        float depth = 1.0 - pow(edge, 1.6);  // steeper falloff toward center
        vec3 color = mix(uColorShallow, uColorDeep, depth);

        // ---- layered scrolling noise: two speeds/angles = turbulent read ----
        float n1 = wave(vUv, 6.0, uFlowSpeed, 0.15) * 0.5 + 0.5;
        float n2 = wave(vUv, 11.0, uFlowSpeed * 1.7, -0.25) * 0.5 + 0.5;
        float turbulence = (n1 * 0.6 + n2 * 0.4);
        color += turbulence * 0.10;

        // ---- directional current streaks along flow ----
        float streak = wave(vUv, 22.0, uFlowSpeed * 2.2, 0.0);
        float streakMask = smoothstep(0.85, 1.0, streak) * (1.0 - edge * 0.6);
        color += streakMask * 0.35;

        // ---- bank foam: brighten right at the edges ----
        float foam = smoothstep(0.88, 1.0, edge);
        color = mix(color, vec3(0.9, 0.97, 1.0), foam * 0.5);

        // ---- sunlit highlight on wave crests, sells the geometric bump ----
        float crest = smoothstep(0.5, 0.9, vWave);
        color += crest * 0.15;

        gl_FragColor = vec4(color, 0.88);
      }
    `,
  });

  return material;
}

// ---- 3b. River trough (bed + side walls), wave-synced ----
// Gives the river real vertical depth AND keeps the wall tops welded to the
// animated water surface: the top edge of each wall is displaced by the SAME
// wave math (same flow coordinate + amplitude) as the water surface at the
// bank, so there's no seam — they move as one body. The bed floor stays fixed.
// Still one geometry / one draw call. Wave cost is only on the top-edge verts.
function createRiverbed(curve, {
  width = 8,
  segments = 60,
  wallHeight = 1.1,
  depthBelowSurface = 0.75,
  // These MUST match the water material so wall tops line up with the surface.
  waveHeight = 0.35,
  baseHeight = 0.45,
  flowSpeed = 0.5,
} = {}) {
  const positions = [];
  const aFlow = [];   // along-river coordinate (matches water uv.y) per vertex
  const aEdge = [];   // which bank: 0 = left edge, 1 = right edge (matches water uv.x)
  const aTop = [];    // 1 = wall top (waves), 0 = bed floor (static)
  const indices = [];

  const up = new THREE.Vector3(0, 1, 0);
  const bedY = -depthBelowSurface;
  const topY = -depthBelowSurface + wallHeight; // resting height of wall top (before wave)

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const side = new THREE.Vector3().crossVectors(up, tangent).normalize();

    const halfW = (width * 1.02) / 2;
    const left = point.clone().addScaledVector(side, halfW);
    const right = point.clone().addScaledVector(side, -halfW);

    // Same flow coordinate the water surface uses: uv.y = t * segments * 0.5
    const flow = t * segments * 0.5;

    // 4 verts: [0] leftTop, [1] leftBed, [2] rightBed, [3] rightTop
    positions.push(left.x, topY, left.z); aFlow.push(flow); aEdge.push(0.0); aTop.push(1.0);
    positions.push(left.x, bedY, left.z); aFlow.push(flow); aEdge.push(0.0); aTop.push(0.0);
    positions.push(right.x, bedY, right.z); aFlow.push(flow); aEdge.push(1.0); aTop.push(0.0);
    positions.push(right.x, topY, right.z); aFlow.push(flow); aEdge.push(1.0); aTop.push(1.0);

    if (i < segments) {
      const base = i * 4;
      const nb = (i + 1) * 4;
      indices.push(base + 0, base + 1, nb + 0, base + 1, nb + 1, nb + 0); // left wall
      indices.push(base + 1, base + 2, nb + 1, base + 2, nb + 2, nb + 1); // floor
      indices.push(base + 2, base + 3, nb + 2, base + 3, nb + 3, nb + 2); // right wall
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aFlow', new THREE.Float32BufferAttribute(aFlow, 1));
  geometry.setAttribute('aEdge', new THREE.Float32BufferAttribute(aEdge, 1));
  geometry.setAttribute('aTop', new THREE.Float32BufferAttribute(aTop, 1));
  geometry.setIndex(indices);

  const uniforms = {
    uTime: { value: 0 },
    uWaveHeight: { value: waveHeight },
    uBaseHeight: { value: baseHeight },
    uFlowSpeed: { value: flowSpeed },
    uColorTop: { value: new THREE.Color(0x2a5a6e) },   // near-surface, lighter
    uColorBed: { value: new THREE.Color(0x0a1e28) },   // deep floor, dark
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float uTime;
      uniform float uWaveHeight;
      uniform float uBaseHeight;
      uniform float uFlowSpeed;

      attribute float aFlow;
      attribute float aEdge;
      attribute float aTop;

      varying float vTop;

      void main() {
        vTop = aTop;

        vec3 pos = position;

        // Reproduce the EXACT wave the water surface computes at this bank edge.
        // Water uses: flowCoord = uv.y - uTime*uFlowSpeed, with uv.x = aEdge.
        float flowCoord = aFlow - uTime * uFlowSpeed;
        float w =
          sin(flowCoord * 1.6 + aEdge * 2.0) * 0.5 +
          sin(flowCoord * 3.1 - aEdge * 3.5) * 0.3 +
          sin(flowCoord * 5.4 + aEdge * 1.2) * 0.2;

        // Water surface height at this point (identical formula to the surface).
        float surfaceY = uBaseHeight + w * uWaveHeight;

        // Top verts: snap Y to the water surface so wall + water weld together.
        // Bed verts (aTop = 0): keep their resting floor Y untouched.
        pos.y = mix(position.y, surfaceY, aTop);

        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColorTop;
      uniform vec3 uColorBed;
      varying float vTop;

      void main() {
        // Gradient from dark bed up to lighter near-surface, sells depth.
        vec3 color = mix(uColorBed, uColorTop, vTop);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.waterSyncMaterial = material; // so update() can drive uTime
  return mesh;
}


// ---- 4. Arch bridge, auto-oriented to the curve ----
// Faceted (low-poly) arch: a chain of short deck segments tracing an arc,
// rising from the banks to a peak at center so water passes under a rounded
// opening. All segments are merged into ONE BufferGeometry => one draw call.
// Built in local space (X = across river, Z = along flow), then rotated and
// positioned via the curve tangent so it spans perpendicular to the river.
function createStandaloneBridge(pointA, pointB, span = 20) {
  // center of the bridge is exactly between the two road edges
  const center = new THREE.Vector3().addVectors(pointA, pointB).multiplyScalar(0.5);
  
  // Vector from point A to point B represents the road width
  const roadWidthVec = new THREE.Vector3().subVectors(pointB, pointA);
  const deckWidth = roadWidthVec.length(); 
  const dirZ = roadWidthVec.clone().normalize();
  
  const archSegments = 7;           // facets across the arch
  const archRise = 4.0;             // how high the crown sits above bank level
  const bankBase = 0.4;             // deck height at the banks
  const deckThickness = 0.6;

  // Collect box specs (center, size, rotation) then merge into one geometry.
  const boxes = [];

  // Arc profile: y as a function of x across the span, using a cosine hump.
  // x in [-span/2, span/2] -> height rises to archRise at x=0.
  function archHeight(x) {
    const t = x / (span / 2); // -1..1
    return bankBase + Math.cos(t * Math.PI * 0.5) * archRise;
  }

  // Deck facets: place a short box between consecutive sample points along the arc.
  for (let i = 0; i < archSegments; i++) {
    const x0 = -span / 2 + (span * i) / archSegments;
    const x1 = -span / 2 + (span * (i + 1)) / archSegments;
    const y0 = archHeight(x0);
    const y1 = archHeight(x1);

    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const segLen = Math.sqrt(dx * dx + dy * dy) + 0.15; // slight overlap, no gaps
    const angle = Math.atan2(dy, dx); // tilt of this facet

    boxes.push({
      pos: [cx, cy, 0],
      size: [segLen, deckThickness, deckWidth],
      rotZ: angle,
    });

    // Railings: two thin bars per facet, following the same tilt, offset in Z.
    // Made slightly thicker for a larger bridge.
    [deckWidth / 2 - 0.2, -deckWidth / 2 + 0.2].forEach((z) => {
      boxes.push({
        pos: [cx, cy + 0.6, z],
        size: [segLen, 0.6, 0.4],
        rotZ: angle,
      });
    });
  }

  // Abutments: short blocks at each bank where the arch meets the ground.
  [-span / 2 + 0.6, span / 2 - 0.6].forEach((x) => {
    boxes.push({
      pos: [x, bankBase / 2, 0],
      size: [1.6, bankBase + 0.6, deckWidth + 0.4],
      rotZ: 0,
    });
  });

  // --- Merge all boxes into one BufferGeometry ---
  const merged = mergeBoxes(boxes);

  const material = new THREE.MeshStandardMaterial({
    color: 0x9c8b73,
    roughness: 0.95,
    flatShading: true, // emphasizes the faceted look, cheap
  });
  const bridge = new THREE.Mesh(merged, material);
  bridge.castShadow = true;

  bridge.position.copy(center);
  // Lower the bridge slightly so it isn't floating above the ground
  bridge.position.y -= 0.6;
  
  // In Three.js, bridge.lookAt points the local -Z axis towards the target.
  // We must ensure the target has the same Y coordinate so the bridge doesn't tilt sideways!
  const target = center.clone().add(dirZ);
  target.y = bridge.position.y;
  bridge.lookAt(target);

  return bridge;
}

// Merge an array of box specs {pos:[x,y,z], size:[w,h,d], rotZ} into a single
// BufferGeometry. Keeps the whole bridge to ONE draw call. No external deps.
function mergeBoxes(boxes) {
  const geoms = [];
  for (const b of boxes) {
    const g = new THREE.BoxGeometry(b.size[0], b.size[1], b.size[2]);
    if (b.rotZ) g.rotateZ(b.rotZ);
    g.translate(b.pos[0], b.pos[1], b.pos[2]);
    geoms.push(g);
  }
  // Manual merge (avoids depending on BufferGeometryUtils being loaded).
  let totalVerts = 0, totalIndices = 0;
  for (const g of geoms) {
    totalVerts += g.getAttribute('position').count;
    totalIndices += g.index ? g.index.count : 0;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = [];
  let vOffset = 0;
  for (const g of geoms) {
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    positions.set(pos.array, vOffset * 3);
    normals.set(nor.array, vOffset * 3);
    const idx = g.index.array;
    for (let k = 0; k < idx.length; k++) indices.push(idx[k] + vOffset);
    vOffset += pos.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(indices);
  return merged;
}

// ---- 5. Public setup function ----
// Call this once with your scene; keep the returned `update(dt)` in your render loop.
function setupRiverScene(scene, points) {
  const curve = createRiverCurve(points);

  // Automatically scale the resolution based on how long the river is.
  // ~1 segment every 2 world units keeps the curve perfectly smooth!
  const riverLength = curve.getLength();
  const autoSegments = Math.max(30, Math.floor(riverLength / 2));

  const riverGeometry = createRiverGeometry(curve, { width: 8, segments: autoSegments });
  const waterMaterial = createWaterMaterial();

  const river = new THREE.Mesh(riverGeometry, waterMaterial);
  river.receiveShadow = true;
  scene.add(river);

  // River trough (bed + side walls) beneath the water surface, giving it
  // real vertical depth. wallHeight/depthBelowSurface tuned so the walls
  // meet the water edge and the bed sits clearly below the lowest wave trough.
  const riverbed = createRiverbed(curve, {
    width: 8,
    segments: autoSegments,
    wallHeight: 1.1,
    depthBelowSurface: 0.75,
  });
  scene.add(riverbed);

  const troughMaterial = riverbed.userData.waterSyncMaterial;

  return {
    river,
    riverbed,
    update(deltaSeconds) {
      waterMaterial.uniforms.uTime.value += deltaSeconds;
      if (troughMaterial) {
        troughMaterial.uniforms.uTime.value = waterMaterial.uniforms.uTime.value;
      }
    }
  };
}

export { setupRiverScene, createStandaloneBridge };
