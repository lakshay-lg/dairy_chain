/**
 * Milk Run animals — procedural low-poly jointed animal rigs + baked
 * AnimationClips for Three.js. Companion to character.js; same patterns:
 * named group hierarchies (no skinning), quaternion + position keyframe
 * tracks (the glTF-exportable subset), faceted() geometry, standard
 * materials only.
 *
 * Species: 'cow', 'sheep', 'goat', 'dog' (quadruped rig — two-segment
 * legs, diagonal-pair walk gait) and 'chicken', 'duck' (biped rig —
 * alternating steps with a waddle roll). Every species ships two clips:
 *   Idle — grazing (cow/sheep/goat), tail-wag look-around (dog),
 *          pecking (chicken), look-around (duck)
 *   Walk — proper gait cycle, loopable
 *
 * Facing convention: forward = local -X (matches the whole set).
 * Feet rest at y = 0.
 *
 * Usage:
 *   import { createAnimal, ANIMAL_TYPES } from './animals.js';
 *   const { group, clips } = createAnimal('sheep');
 *   scene.add(group);
 *   const mixer = new THREE.AnimationMixer(group);
 *   mixer.clipAction(clips.walk).play();   // per frame: mixer.update(dt)
 *
 * Export with animations:
 *   new GLTFExporter().parse(group, done, err,
 *     { binary: true, animations: [clips.idle, clips.walk] });
 */
import * as THREE from 'three';

export const ANIMAL_TYPES = ['cow', 'sheep', 'goat', 'dog', 'chicken', 'duck'];

function faceted(g) {
  const n = g.toNonIndexed();
  n.computeVertexNormals();
  g.dispose();
  return n;
}
// pure-math XYZ euler -> quaternion (runs under the offline stub too)
function quat(ex, ey, ez) {
  const cx = Math.cos(ex / 2), sx = Math.sin(ex / 2);
  const cy = Math.cos(ey / 2), sy = Math.sin(ey / 2);
  const cz = Math.cos(ez / 2), sz = Math.sin(ez / 2);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}
const TAU = Math.PI * 2;

// sample a continuous pose function into keyframe tracks.
// pose(u) returns { 'Node': [ex,ey,ez], 'Node.pos': [x,y,z], ... }
function makeClip(name, duration, pose, keys = 17) {
  const times = [], samples = {};
  for (let k = 0; k <= keys; k++) {
    times.push((k / keys) * duration);
    for (const [node, val] of Object.entries(pose(k / keys)))
      (samples[node] = samples[node] || []).push(val);
  }
  const tracks = [];
  for (const [node, vals] of Object.entries(samples)) {
    if (node.endsWith('.pos'))
      tracks.push(new THREE.VectorKeyframeTrack(node.replace('.pos', '.position'), times, vals.flat()));
    else
      tracks.push(new THREE.QuaternionKeyframeTrack(node + '.quaternion', times,
        vals.flatMap(([x, y, z]) => quat(x, y, z))));
  }
  return new THREE.AnimationClip(name, duration, tracks);
}

export function createAnimal(type = 'cow', options = {}) {
  const GEO = {
    box: faceted(new THREE.BoxGeometry(1, 1, 1)),
    ico: faceted(new THREE.IcosahedronGeometry(0.5, 1)),
  };
  const std = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, metalness: 0.03, flatShading: true });
  function mesh(parent, geo, mat, sx, sy, sz, x, y, z, rz = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.z = rz;
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  function joint(parent, name, x, y, z) {
    const g = new THREE.Group(); g.name = name; g.position.set(x, y, z);
    parent.add(g); return g;
  }

  const group = new THREE.Group();
  group.name = 'Animal_' + type;

  // ============================================================ quadruped
  function quadruped(S) {
    const bodyY = S.bodyH / 2 - 0.02 + S.upper + S.lower;
    const body = joint(group, 'Body', 0, bodyY, 0);
    mesh(body, GEO.box, S.matBody, S.L, S.bodyH, S.D, 0, 0, 0);
    const head = joint(body, 'Head', -S.L / 2 + 0.02, S.bodyH * 0.32, 0);
    const tail = joint(body, 'Tail', S.L / 2 - 0.02, S.bodyH * 0.34, 0);
    const legs = {};
    for (const [k, sx, sz] of [['FL', -1, -1], ['FR', -1, 1], ['BL', 1, -1], ['BR', 1, 1]]) {
      const lg = joint(body, 'Leg' + k, sx * (S.L / 2 - S.legIn), -S.bodyH / 2 + 0.02, sz * S.spread);
      mesh(lg, GEO.box, S.matLeg, S.legW, S.upper, S.legW, 0, -S.upper / 2, 0);
      const lo = joint(lg, 'Low' + k, 0, -S.upper, 0);
      mesh(lo, GEO.box, S.matLeg, S.legW * 0.85, S.lower, S.legW * 0.85, 0, -S.lower / 2, 0);
      mesh(lo, GEO.box, S.matHoof, S.legW * 1.15, 0.06, S.legW * 1.05, -0.015, -S.lower + 0.03, 0);
      legs[k] = { lg, lo };
    }
    S.dress(body, head, tail);

    const walk = makeClip('Walk', S.walkT, (u) => {
      const p = {
        'Body.pos': [0, bodyY + Math.abs(Math.cos(u * TAU)) * S.bob, 0],
        Body: [0, 0, Math.sin(u * TAU * 2) * 0.03],
        Head: [0, 0, S.headBase + Math.sin(u * TAU * 2 + 1) * 0.08],
        Tail: [0, Math.sin(u * TAU) * 0.3, S.tailBase],
      };
      for (const [k, ph] of [['FL', 0], ['BR', 0], ['FR', Math.PI], ['BL', Math.PI]]) {
        p['Leg' + k] = [0, 0, Math.sin(u * TAU + ph) * S.swing];
        // lower leg folds BACK (+z) mid-swing, extended at contact
        p['Low' + k] = [0, 0, S.knee * Math.max(0, Math.sin(u * TAU + ph - 1.26))];
      }
      return p;
    });

    const idle = makeClip('Idle', S.idleT, (u) => {
      const b = Math.sin(u * TAU);
      const p = {
        'Body.pos': [0, bodyY + b * 0.004, 0],
        Body: [b * 0.01, 0, 0],
        Tail: [0, Math.sin(u * TAU * S.tailWagHz) * S.tailWag, S.tailBase],
      };
      if (S.idle === 'graze') {
        const g = Math.min(1, Math.max(0, Math.sin(u * TAU) * 1.6 + 0.4));   // dips into grass twice-ish
        p.Head = [0, Math.sin(u * TAU * 0.5) * 0.1, S.graze * g + 0.08 * Math.sin(u * TAU * 6) * g];
      } else {                                                                // dog: look around, wag
        p.Head = [0, Math.sin(u * TAU) * 0.45, -0.08 + Math.sin(u * TAU * 2) * 0.05];
      }
      for (const k of ['FL', 'FR', 'BL', 'BR']) { p['Leg' + k] = [0, 0, 0]; p['Low' + k] = [0, 0, 0]; }
      return p;
    });
    return { idle, walk };
  }

  // ============================================================ biped
  function biped(S) {
    const bodyY = S.legLen + S.bodyH * 0.42;
    const body = joint(group, 'Body', 0, bodyY, 0);
    mesh(body, GEO.box, S.matBody, S.L, S.bodyH, S.D, 0, 0, 0, S.bodyTilt);
    const head = joint(body, 'Head', -S.L / 2 + 0.03, S.bodyH * 0.45, 0);
    const tail = joint(body, 'Tail', S.L / 2 - 0.02, S.bodyH * 0.3, 0);
    for (const [k, sz] of [['L', -1], ['R', 1]]) {
      const lg = joint(body, 'Leg' + k, 0.02, -S.bodyH * 0.4, sz * S.D * 0.28);
      mesh(lg, GEO.box, S.matLeg, 0.035, S.legLen + S.bodyH * 0.1, 0.035, 0, -(S.legLen + S.bodyH * 0.1) / 2, 0);
      mesh(lg, GEO.box, S.matLeg, 0.11, 0.03, 0.08, -0.03, -(S.legLen + S.bodyH * 0.1) + 0.015, 0);
    }
    S.dress(body, head, tail);

    const walk = makeClip('Walk', S.walkT, (u) => ({
      'Body.pos': [0, bodyY + Math.abs(Math.cos(u * TAU)) * S.bob, 0],
      Body: [Math.sin(u * TAU) * S.waddle, 0, S.bodyTilt * 0],
      Head: [0, 0, 0.25 * Math.sin(u * TAU * 2)],
      Tail: [0, Math.sin(u * TAU) * 0.25, S.tailBase],
      LegL: [0, 0, Math.sin(u * TAU) * S.swing],
      LegR: [0, 0, -Math.sin(u * TAU) * S.swing],
    }));

    const idle = makeClip('Idle', S.idleT, (u) => {
      const p = {
        'Body.pos': [0, bodyY + Math.sin(u * TAU) * 0.003, 0],
        Body: [0, 0, 0],
        Tail: [0, Math.sin(u * TAU * S.tailWagHz) * S.tailWag, S.tailBase],
        LegL: [0, 0, 0], LegR: [0, 0, 0],
      };
      if (S.idle === 'peck') {
        const k = Math.pow(Math.max(0, Math.sin(u * TAU * 2)), 3);
        p.Head = [0, Math.sin(u * TAU * 0.5) * 0.3, 0.95 * k];
      } else {
        p.Head = [0, Math.sin(u * TAU) * 0.6, Math.sin(u * TAU * 2 + 1) * 0.1];
      }
      return p;
    });
    return { idle, walk };
  }

  // ============================================================ species
  let clips;
  if (type === 'cow') {
    const white = std(0xf2f3f5), spot = std(0x2b2e33), pink = std(0xd9a09a), horn = std(0xe8ddc4);
    clips = quadruped({
      L: 1.05, bodyH: 0.5, D: 0.46, upper: 0.24, lower: 0.2, legW: 0.1, legIn: 0.15, spread: 0.15,
      matBody: white, matLeg: spot, matHoof: spot,
      swing: 0.5, knee: 0.55, bob: 0.02, walkT: 1.1, idleT: 3.4,
      idle: 'graze', graze: 0.62, headBase: 0.05, tailBase: 0.25, tailWag: 0.35, tailWagHz: 1,
      dress(body, head, tail) {
        for (let i = 0; i < 3; i++)
          mesh(body, GEO.box, spot, 0.24 + i * 0.05, 0.28, 0.48, -0.25 + i * 0.3, 0.08 - i * 0.05, 0);
        mesh(head, GEO.box, white, 0.32, 0.3, 0.28, -0.14, 0.06, 0);
        mesh(head, GEO.box, pink, 0.14, 0.14, 0.29, -0.31, -0.02, 0);
        for (const s of [-1, 1]) {
          mesh(head, GEO.box, spot, 0.08, 0.12, 0.1, -0.06, 0.1, s * 0.18);      // ears
          mesh(head, GEO.box, horn, 0.06, 0.1, 0.06, -0.04, 0.22, s * 0.1);      // horn nubs
        }
        mesh(body, GEO.box, pink, 0.2, 0.14, 0.2, 0.3, -0.3, 0);                 // udder
        mesh(tail, GEO.box, spot, 0.05, 0.4, 0.05, 0.02, -0.2, 0);
        mesh(tail, GEO.ico, spot, 0.1, 0.12, 0.1, 0.02, -0.42, 0);
      },
    });
  } else if (type === 'sheep') {
    const wool = std(0xefe9dc), dark = std(0x4a4038);
    clips = quadruped({
      L: 0.8, bodyH: 0.42, D: 0.42, upper: 0.16, lower: 0.15, legW: 0.07, legIn: 0.13, spread: 0.12,
      matBody: wool, matLeg: dark, matHoof: dark,
      swing: 0.55, knee: 0.6, bob: 0.018, walkT: 0.9, idleT: 3.0,
      idle: 'graze', graze: 0.68, headBase: 0.08, tailBase: 0.35, tailWag: 0.3, tailWagHz: 1,
      dress(body, head, tail) {
        mesh(body, GEO.ico, wool, 0.95, 0.58, 0.55, 0, 0.06, 0);                 // fluff
        mesh(head, GEO.box, dark, 0.24, 0.22, 0.2, -0.12, 0.02, 0);
        mesh(head, GEO.ico, wool, 0.24, 0.2, 0.26, 0.02, 0.12, 0);               // wool cap
        for (const s of [-1, 1]) mesh(head, GEO.box, dark, 0.06, 0.1, 0.07, -0.04, 0.02, s * 0.13);
        mesh(tail, GEO.ico, wool, 0.13, 0.15, 0.13, 0.03, -0.05, 0);
      },
    });
  } else if (type === 'goat') {
    const tan = std(0xcbb79a), dark = std(0x6e5b45), horn = std(0x8d8073);
    clips = quadruped({
      L: 0.75, bodyH: 0.36, D: 0.3, upper: 0.18, lower: 0.16, legW: 0.06, legIn: 0.12, spread: 0.1,
      matBody: tan, matLeg: tan, matHoof: dark,
      swing: 0.6, knee: 0.65, bob: 0.02, walkT: 0.82, idleT: 2.8,
      idle: 'graze', graze: 0.66, headBase: -0.05, tailBase: -0.5, tailWag: 0.5, tailWagHz: 2,
      dress(body, head, tail) {
        mesh(head, GEO.box, tan, 0.24, 0.22, 0.18, -0.12, 0.05, 0);
        mesh(head, GEO.box, dark, 0.08, 0.1, 0.06, -0.23, -0.05, 0);             // beard
        for (const s of [-1, 1]) {
          mesh(head, GEO.box, horn, 0.16, 0.05, 0.05, 0.04, 0.19, s * 0.07, -0.6); // swept-back horns
          mesh(head, GEO.box, tan, 0.06, 0.11, 0.05, -0.03, 0.06, s * 0.12);
        }
        mesh(tail, GEO.box, tan, 0.05, 0.16, 0.05, 0.02, 0.06, 0);               // stubby tail up
      },
    });
  } else if (type === 'dog') {
    const brown = std(0x8a5f3e), cream = std(0xe9dfd0), dark = std(0x4a3b2c);
    clips = quadruped({
      L: 0.62, bodyH: 0.28, D: 0.22, upper: 0.16, lower: 0.14, legW: 0.055, legIn: 0.1, spread: 0.08,
      matBody: brown, matLeg: brown, matHoof: dark,
      swing: 0.7, knee: 0.75, bob: 0.025, walkT: 0.6, idleT: 2.6,
      idle: 'look', graze: 0, headBase: -0.12, tailBase: -0.7, tailWag: 0.6, tailWagHz: 3,
      dress(body, head, tail) {
        mesh(body, GEO.box, cream, 0.26, 0.22, 0.26, -0.18, -0.05, 0);           // chest
        mesh(head, GEO.box, brown, 0.22, 0.2, 0.18, -0.08, 0.06, 0);
        mesh(head, GEO.box, cream, 0.12, 0.09, 0.1, -0.22, 0.0, 0);              // snout
        mesh(head, GEO.box, dark, 0.05, 0.05, 0.06, -0.28, 0.02, 0);             // nose
        for (const s of [-1, 1]) mesh(head, GEO.box, dark, 0.07, 0.14, 0.04, 0.0, 0.13, s * 0.09, 0.35);
        mesh(tail, GEO.box, brown, 0.05, 0.26, 0.05, 0.04, 0.1, 0, 0.5);
      },
    });
  } else if (type === 'chicken') {
    const white = std(0xf4f2ec), red = std(0xc4574d), orange = std(0xe0952d);
    clips = biped({
      L: 0.3, bodyH: 0.24, D: 0.22, legLen: 0.14, bodyTilt: 0.18,
      matBody: white, matLeg: orange,
      swing: 0.75, bob: 0.012, waddle: 0.16, walkT: 0.5, idleT: 2.4,
      idle: 'peck', tailBase: -0.45, tailWag: 0.2, tailWagHz: 2,
      dress(body, head, tail) {
        mesh(head, GEO.box, white, 0.13, 0.15, 0.12, -0.03, 0.09, 0);
        mesh(head, GEO.box, orange, 0.08, 0.04, 0.05, -0.13, 0.07, 0);           // beak
        mesh(head, GEO.box, red, 0.09, 0.06, 0.03, -0.01, 0.19, 0);              // comb
        mesh(head, GEO.box, red, 0.03, 0.06, 0.03, -0.09, 0.0, 0);               // wattle
        mesh(tail, GEO.box, white, 0.1, 0.16, 0.14, 0.04, 0.06, 0, 0.6);         // tail fan
        for (const s of [-1, 1]) mesh(body, GEO.box, white, 0.2, 0.14, 0.03, 0.0, 0.0, s * 0.12); // wings
      },
    });
  } else if (type === 'duck') {
    const white = std(0xf2f3ee), orange = std(0xe0952d);
    clips = biped({
      L: 0.42, bodyH: 0.2, D: 0.2, legLen: 0.1, bodyTilt: 0.1,
      matBody: white, matLeg: orange,
      swing: 0.65, bob: 0.01, waddle: 0.3, walkT: 0.62, idleT: 2.8,
      idle: 'look', tailBase: -0.35, tailWag: 0.35, tailWagHz: 2,
      dress(body, head, tail) {
        mesh(body, GEO.box, white, 0.09, 0.26, 0.1, -0.18, 0.14, 0);             // neck reaches the head
        mesh(head, GEO.box, white, 0.15, 0.13, 0.13, -0.01, 0.19, 0);            // head seated on neck top
        mesh(head, GEO.box, orange, 0.12, 0.035, 0.09, -0.13, 0.18, 0);          // flat bill
        mesh(tail, GEO.box, white, 0.09, 0.05, 0.1, 0.03, 0.04, 0, 0.45);
        for (const s of [-1, 1]) mesh(body, GEO.box, white, 0.26, 0.1, 0.03, 0.02, 0.02, s * 0.11);
      },
    });
  } else {
    throw new Error('Unknown animal type: ' + type);
  }

  return { group, clips };
}
