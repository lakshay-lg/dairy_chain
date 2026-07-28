import * as THREE from 'three';

// Procedural river-bank surface: damp silt with scattered gravel and faint
// sediment banding, generated as a tileable DataTexture.
//
// Cloning the terrain material for the cut looked wrong for two reasons: the
// terrain's own map tiles at a scale meant for wide ground, so on a 1.25-unit
// bank it reads as a repeating lattice, and real ground does not simply
// continue down a cut face — it exposes the silt underneath. Generating the
// surface keeps it dependency-free and lets the bank tile at its own scale,
// while the per-vertex tint still blends the top edge into whatever colour the
// surrounding terrain happens to be.

function hashGrid(x, y, seed) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// Value noise on a wrapping grid, so every octave tiles at the texture edge.
function valueNoise(x, y, cells, seed) {
    const gx = x * cells;
    const gy = y * cells;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const wrap = (v) => ((v % cells) + cells) % cells;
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

function fbm(x, y, seed, base = 5) {
    return valueNoise(x, y, base, seed) * 0.52
        + valueNoise(x, y, base * 2, seed + 11) * 0.28
        + valueNoise(x, y, base * 4, seed + 29) * 0.13
        + valueNoise(x, y, base * 8, seed + 53) * 0.07;
}

const SILT = [0.34, 0.28, 0.21];
const SAND = [0.68, 0.59, 0.44];
const GRAVEL = [0.56, 0.54, 0.50];

/**
 * @returns {{ map: THREE.DataTexture, roughnessMap: THREE.DataTexture }}
 */
export function createRiverbankTextures(size = 256) {
    const albedo = new Uint8Array(size * size * 4);
    const rough = new Uint8Array(size * size * 4);

    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const u = x / size;
            const v = y / size;
            const offset = (y * size + x) * 4;

            // Base silt/sand mix.
            const grain = fbm(u, v, 7, 6);
            let r = THREE.MathUtils.lerp(SILT[0], SAND[0], THREE.MathUtils.smoothstep(grain, 0.32, 0.72));
            let g = THREE.MathUtils.lerp(SILT[1], SAND[1], THREE.MathUtils.smoothstep(grain, 0.32, 0.72));
            let b = THREE.MathUtils.lerp(SILT[2], SAND[2], THREE.MathUtils.smoothstep(grain, 0.32, 0.72));

            // Faint sediment banding: stretched noise, so the bank reads as
            // deposited layers rather than uniform static.
            const band = valueNoise(u * 0.35, v, 9, 31);
            const bandMix = (band - 0.5) * 0.13;
            r += bandMix; g += bandMix * 0.9; b += bandMix * 0.7;

            // Scattered gravel: isolated high spots of a second field.
            const stones = fbm(u, v, 71, 14);
            const pebble = THREE.MathUtils.smoothstep(stones, 0.74, 0.88);
            r = THREE.MathUtils.lerp(r, GRAVEL[0], pebble * 0.85);
            g = THREE.MathUtils.lerp(g, GRAVEL[1], pebble * 0.85);
            b = THREE.MathUtils.lerp(b, GRAVEL[2], pebble * 0.85);

            // Fine speckle so it does not go flat up close.
            const speck = (hashGrid(x, y, 97) - 0.5) * 0.05;
            r += speck; g += speck; b += speck;

            albedo[offset] = Math.round(THREE.MathUtils.clamp(r, 0, 1) * 255);
            albedo[offset + 1] = Math.round(THREE.MathUtils.clamp(g, 0, 1) * 255);
            albedo[offset + 2] = Math.round(THREE.MathUtils.clamp(b, 0, 1) * 255);
            albedo[offset + 3] = 255;

            // Gravel reads slightly polished, silt stays matte.
            const roughness = THREE.MathUtils.clamp(0.97 - pebble * 0.3 - grain * 0.08, 0, 1);
            const packed = Math.round(roughness * 255);
            rough[offset] = packed;
            rough[offset + 1] = packed;
            rough[offset + 2] = packed;
            rough[offset + 3] = 255;
        }
    }

    const make = (data, name, colorSpace) => {
        const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
        texture.name = name;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.magFilter = THREE.LinearFilter;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.generateMipmaps = true;
        texture.colorSpace = colorSpace;
        texture.anisotropy = 4;
        texture.needsUpdate = true;
        return texture;
    };

    return {
        map: make(albedo, 'SceneEditor_RiverBank_Albedo', THREE.SRGBColorSpace),
        roughnessMap: make(rough, 'SceneEditor_RiverBank_Roughness', THREE.NoColorSpace),
    };
}
