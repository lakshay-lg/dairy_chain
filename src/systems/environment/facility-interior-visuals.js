import * as THREE from 'three';

const MPP_MATERIAL_TREATMENT = Object.freeze({
    MPP_MAT_YardConcrete: Object.freeze({ color: 0xc7d3d2, roughness: 0.94, metalness: 0 }),
    MPP_MAT_EquipmentSteel: Object.freeze({ color: 0xa9c0c5, roughness: 0.3, metalness: 0.68 }),
    MPP_MAT_DarkMetal: Object.freeze({ color: 0x1c3039, roughness: 0.46, metalness: 0.62 }),
    MPP_MAT_DarkBlue: Object.freeze({ color: 0x16536d, roughness: 0.48, metalness: 0.34 }),
    MPP_MAT_PaleBluePanel: Object.freeze({ color: 0xa9d9e5, roughness: 0.68, metalness: 0.08 }),
    MPP_MAT_VehicleWhite: Object.freeze({ color: 0xf0f5ef, roughness: 0.5, metalness: 0.2 }),
    MPP_MAT_SafetyYellow: Object.freeze({ color: 0xf0ae35, roughness: 0.58, metalness: 0.08 }),
    MPP_MAT_TintedGlass: Object.freeze({ color: 0x4f8fa2, roughness: 0.2, metalness: 0.05 }),
    MPP_MAT_BrandNeutral: Object.freeze({ color: 0x2b887f, roughness: 0.55, metalness: 0.18 }),
    MPP_MAT_ScreenGlow: Object.freeze({
        color: 0x85f6ef,
        emissive: 0x2cc9c4,
        emissiveIntensity: 1.7,
        roughness: 0.25,
        metalness: 0,
        toneMapped: false,
    }),
});

const COLD_STORAGE_MATERIAL_TREATMENT = Object.freeze({
    DC_MAT_InsulatedColdPanel: Object.freeze({ color: 0xc8e4e9, roughness: 0.76, metalness: 0.04 }),
    DC_MAT_AntiSlipFloor: Object.freeze({ color: 0x425c67, roughness: 0.96, metalness: 0.05 }),
    DC_MAT_RefrigerationSteel: Object.freeze({ color: 0xa6c7cf, roughness: 0.34, metalness: 0.66 }),
    COLD_MAT_RefrigerationSteel: Object.freeze({ color: 0xa6c7cf, roughness: 0.34, metalness: 0.66 }),
    COLD_MAT_BlueGreyMetal: Object.freeze({ color: 0x426778, roughness: 0.52, metalness: 0.48 }),
    DC_MAT_LED_Emission: Object.freeze({
        color: 0xbcefff,
        emissive: 0x56cce9,
        emissiveIntensity: 1.5,
        toneMapped: false,
    }),
});

// The combined GPP export has no environment map and previously relied on the
// outdoor sun. Its highly metallic dark structure therefore rendered almost
// black indoors, while the hygienic shell, walls and floor collapsed into one
// flat grey value. Keep the authored textures, but give the untextured plant
// materials a brighter, more diffuse industrial palette with readable accents.
const GPP_MATERIAL_TREATMENT = Object.freeze({
    GPP_MAT_HygienicFloor: Object.freeze({ color: 0x82999d, roughness: 0.84, metalness: 0.02 }),
    GPP_MAT_DarkStructure: Object.freeze({ color: 0x294550, roughness: 0.5, metalness: 0.28 }),
    GPP_MAT_EquipmentSteel: Object.freeze({ color: 0xaebfc2, roughness: 0.32, metalness: 0.42 }),
    GPP_MAT_ProcessBlue: Object.freeze({ color: 0x087fa8, roughness: 0.43, metalness: 0.12 }),
    MCC_MAT_DarkIndustrial: Object.freeze({ color: 0x324a53, roughness: 0.5, metalness: 0.3 }),
    'MCC_MAT_Stainless304.001': Object.freeze({ color: 0xb9cbce, roughness: 0.3, metalness: 0.52 }),
    MCC_MAT_GasketRubber: Object.freeze({ color: 0x172329, roughness: 0.82, metalness: 0 }),
    IOT_MAT_Atlas: Object.freeze({ emissiveIntensity: 1.35 }),
});

const GPP_COLD_ROOM_WALLS = Object.freeze([
    Object.freeze({ name: 'Cube.003', id: 'CREAM' }),
    Object.freeze({ name: 'Cube.004', id: 'PACKED' }),
]);
const GPP_COLD_ROOM_WALL_COLOR = 0xc8e4e9;

function applyMaterialProperties(material, properties) {
    if (properties.color != null && material.color) material.color.setHex(properties.color);
    if (properties.emissive != null && material.emissive) material.emissive.setHex(properties.emissive);
    for (const key of ['roughness', 'metalness', 'emissiveIntensity', 'toneMapped']) {
        if (properties[key] != null && key in material) material[key] = properties[key];
    }
    material.needsUpdate = true;
}

function applyMaterialTreatment(visual, treatment) {
    const adjusted = new Set();
    visual.traverse((object) => {
        if (!object.material) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
            // Blender appends .001/.002 when otherwise identical material
            // slots are duplicated. Let those variants inherit the deliberate
            // base treatment while preserving their maps and UVs.
            const baseName = material.name.replace(/\.\d{3}$/, '');
            const properties = treatment[material.name] ?? treatment[baseName];
            if (!properties || adjusted.has(material)) continue;
            applyMaterialProperties(material, properties);
            adjusted.add(material);
        }
    });
    return [...adjusted].map((material) => material.name).sort();
}

function applyGppColdRoomWallTreatment(visual) {
    const objectNames = [];
    const materialNames = [];
    const replacedMaterials = new Set();

    for (const definition of GPP_COLD_ROOM_WALLS) {
        const wall = visual.getObjectByName(definition.name)
            ?? visual.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(definition.name));
        if (!wall) continue;
        let wallMeshCount = 0;
        wall.traverse((object) => {
            if (!object.isMesh || !object.material) return;
            const sourceMaterials = Array.isArray(object.material)
                ? object.material
                : [object.material];
            const treatedMaterials = sourceMaterials.map((source, index) => {
                replacedMaterials.add(source);
                const material = source.clone();
                material.name = `GPP_MAT_COLD_ROOM_WALL_${definition.id}${
                    sourceMaterials.length > 1 ? `_${index + 1}` : ''
                }`;
                applyMaterialProperties(material, {
                    color: GPP_COLD_ROOM_WALL_COLOR,
                    roughness: 0.78,
                    metalness: 0.02,
                });
                // The source shells contain only inward/outward boundary
                // surfaces, not wall thickness. Double-sided shading keeps
                // their insulated finish visible from inside both rooms.
                material.side = THREE.DoubleSide;
                material.shadowSide = THREE.DoubleSide;
                material.needsUpdate = true;
                materialNames.push(material.name);
                return material;
            });
            object.material = Array.isArray(object.material)
                ? treatedMaterials
                : treatedMaterials[0];
            wallMeshCount += 1;
        });
        if (wallMeshCount) objectNames.push(definition.name);
    }

    // GLTFLoader may share its fallback material between unmaterialed nodes.
    // Dispose it only when replacing the cold-room walls made it unreachable.
    const activeMaterials = new Set();
    visual.traverse((object) => {
        if (!object.material) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) activeMaterials.add(material);
    });
    for (const material of replacedMaterials) {
        if (!activeMaterials.has(material)) material.dispose();
    }

    return { objectNames, materialNames };
}

function createGppHygienicTextures() {
    const size = 128;
    const colorData = new Uint8Array(size * size * 4);
    const roughnessData = new Uint8Array(size * size * 4);
    const rng = seededRandom(0x47505046);
    for (let index = 0; index < size * size; index += 1) {
        const grain = rng();
        const fleck = rng() > 0.986;
        const color = fleck ? 210 + Math.floor(grain * 18) : 238 + Math.floor(grain * 17);
        const roughness = 198 + Math.floor(rng() * 57);
        const offset = index * 4;
        colorData[offset] = color - 4;
        colorData[offset + 1] = color;
        colorData[offset + 2] = Math.min(255, color + 2);
        colorData[offset + 3] = 255;
        roughnessData[offset] = roughness;
        roughnessData[offset + 1] = roughness;
        roughnessData[offset + 2] = roughness;
        roughnessData[offset + 3] = 255;
    }
    const color = new THREE.DataTexture(colorData, size, size, THREE.RGBAFormat);
    color.name = 'GPP_HYGIENIC_EPOXY_COLOR';
    color.colorSpace = THREE.SRGBColorSpace;
    const roughness = new THREE.DataTexture(roughnessData, size, size, THREE.RGBAFormat);
    roughness.name = 'GPP_HYGIENIC_EPOXY_ROUGHNESS';
    for (const texture of [color, roughness]) {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(8, 5);
        texture.magFilter = THREE.LinearFilter;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = 8;
        texture.needsUpdate = true;
    }
    return { color, roughness };
}

function applyGppHygienicTexture(visual) {
    const textures = createGppHygienicTextures();
    const materials = new Set();
    visual.traverse((object) => {
        if (!object.material) return;
        const objectMaterials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of objectMaterials) {
            if (material.name.replace(/\.\d{3}$/, '') !== 'GPP_MAT_HygienicFloor') continue;
            // Never override an authored base texture added by a future export.
            if (!material.map) material.map = textures.color;
            if (!material.roughnessMap) material.roughnessMap = textures.roughness;
            material.needsUpdate = true;
            materials.add(material.name);
        }
    });
    if (!materials.size) {
        textures.color.dispose();
        textures.roughness.dispose();
        return { materialNames: [], textures: [] };
    }
    return { materialNames: [...materials].sort(), textures: Object.values(textures) };
}

function seededRandom(seed = 0x434f4c44) {
    let value = seed >>> 0;
    return () => {
        value += 0x6d2b79f5;
        let result = value;
        result = Math.imul(result ^ (result >>> 15), result | 1);
        result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
        return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
    };
}

function createColdAtmosphere(config) {
    if (!config?.bounds) return null;
    const min = new THREE.Vector3().fromArray(config.bounds.min);
    const max = new THREE.Vector3().fromArray(config.bounds.max);
    const center = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5);
    const size = new THREE.Vector3().subVectors(max, min);
    const particleCount = Math.max(24, Number(config.particleCount) || 96);
    const rng = seededRandom(Number(config.seed) || 0x434f4c44);
    const positions = new Float32Array(particleCount * 3);
    for (let index = 0; index < particleCount; index += 1) {
        positions[index * 3] = (rng() - 0.5) * size.x;
        positions[index * 3 + 1] = (rng() - 0.5) * size.y;
        positions[index * 3 + 2] = (rng() - 0.5) * size.z;
    }

    const group = new THREE.Group();
    group.name = 'INTERIOR_CHILL_ATMOSPHERE';
    group.position.copy(center);
    group.userData.ignoreCollision = true;
    group.userData.ignoreEditorSelection = true;

    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    particleGeometry.computeBoundingSphere();
    const particleMaterial = new THREE.PointsMaterial({
        color: config.particleColor ?? 0xc5efff,
        size: Number(config.particleSize) || 0.1,
        sizeAttenuation: true,
        transparent: true,
        opacity: Number(config.particleOpacity) || 0.24,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(particleGeometry, particleMaterial);
    particles.name = 'INTERIOR_CHILL_CRYSTALS';
    particles.userData.ignoreCollision = true;
    particles.frustumCulled = true;
    group.add(particles);

    const hazeGeometry = new THREE.PlaneGeometry(size.x * 0.94, size.z * 0.94);
    const hazeMaterial = new THREE.MeshBasicMaterial({
        color: config.hazeColor ?? 0x7bc9df,
        transparent: true,
        opacity: Number(config.hazeOpacity) || 0.055,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
    });
    const haze = new THREE.Mesh(hazeGeometry, hazeMaterial);
    haze.name = 'INTERIOR_CHILL_FLOOR_HAZE';
    haze.rotation.x = -Math.PI * 0.5;
    haze.position.y = -size.y * 0.5 + 0.08;
    haze.userData.ignoreCollision = true;
    group.add(haze);

    const lights = [];
    for (const [index, position] of (config.lights ?? []).entries()) {
        const light = new THREE.PointLight(
            config.lightColor ?? 0x9de8ff,
            Number(config.lightIntensity) || 5,
            Number(config.lightDistance) || 30,
            2,
        );
        light.name = `INTERIOR_CHILL_LIGHT_${String(index + 1).padStart(2, '0')}`;
        light.position.fromArray(position).sub(center);
        light.castShadow = false;
        light.userData.baseIntensity = light.intensity;
        group.add(light);
        lights.push(light);

        const fixture = new THREE.Mesh(
            new THREE.BoxGeometry(2.8, 0.08, 0.16),
            new THREE.MeshBasicMaterial({ color: config.fixtureColor ?? 0xcaf5ff }),
        );
        fixture.name = `INTERIOR_CHILL_FIXTURE_${String(index + 1).padStart(2, '0')}`;
        fixture.position.copy(light.position);
        fixture.userData.ignoreCollision = true;
        group.add(fixture);
    }

    return {
        group,
        particles,
        lights,
        particleCount,
        baseOpacity: particleMaterial.opacity,
        update(time, delta) {
            particles.position.y = Math.sin(time * 0.55) * 0.045;
            particles.position.x = Math.sin(time * 0.19) * 0.025;
            particleMaterial.opacity = this.baseOpacity * (0.88 + Math.sin(time * 0.7) * 0.12);
            for (let index = 0; index < lights.length; index += 1) {
                const light = lights[index];
                light.intensity = light.userData.baseIntensity * (
                    0.97 + Math.sin(time * 0.9 + index * 1.7) * 0.03
                );
            }
            particles.rotation.y += Math.min(0.0015, Math.max(0, delta) * 0.012);
        },
        dispose() {
            group.removeFromParent();
            group.traverse((object) => {
                object.geometry?.dispose?.();
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                for (const material of materials) material?.dispose?.();
            });
        },
    };
}

export class FacilityInteriorVisualEnhancement {
    constructor({ id, visual, config = null } = {}) {
        this.id = id;
        this.visual = visual;
        this.config = config ?? {};
        this.time = 0;
        this.adjustedMaterialNames = [];
        this.texturedMaterialNames = [];
        this.coldRoomWallNames = [];
        this.coldRoomWallMaterialNames = [];
        this.generatedTextures = [];
        this.atmosphere = null;

        if (id === 'mppInterior') {
            this.adjustedMaterialNames = applyMaterialTreatment(visual, MPP_MATERIAL_TREATMENT);
        } else if (id === 'coldStorageInterior') {
            this.adjustedMaterialNames = applyMaterialTreatment(visual, COLD_STORAGE_MATERIAL_TREATMENT);
        } else if (id === 'gppInterior') {
            this.adjustedMaterialNames = applyMaterialTreatment(visual, {
                ...MPP_MATERIAL_TREATMENT,
                ...GPP_MATERIAL_TREATMENT,
            });
            const hygienicSurface = applyGppHygienicTexture(visual);
            this.texturedMaterialNames = hygienicSurface.materialNames;
            this.generatedTextures = hygienicSurface.textures;
            const coldRoomWalls = applyGppColdRoomWallTreatment(visual);
            this.coldRoomWallNames = coldRoomWalls.objectNames;
            this.coldRoomWallMaterialNames = coldRoomWalls.materialNames;
        }

        this.atmosphere = createColdAtmosphere(this.config.coldAtmosphere);
    }

    get group() {
        return this.atmosphere?.group ?? null;
    }

    update(delta) {
        if (!this.atmosphere || !(delta > 0)) return;
        this.time += Math.min(delta, 0.1);
        this.atmosphere.update(this.time, delta);
    }

    getDebugState() {
        return {
            id: this.id,
            adjustedMaterialCount: this.adjustedMaterialNames.length,
            adjustedMaterialNames: [...this.adjustedMaterialNames],
            texturedMaterialNames: [...this.texturedMaterialNames],
            coldRoomWallNames: [...this.coldRoomWallNames],
            coldRoomWallMaterialNames: [...this.coldRoomWallMaterialNames],
            coldAtmosphere: Boolean(this.atmosphere),
            particleCount: this.atmosphere?.particleCount ?? 0,
            coldLightCount: this.atmosphere?.lights.length ?? 0,
            bounds: this.config.coldAtmosphere?.bounds ?? null,
        };
    }

    dispose() {
        this.atmosphere?.dispose();
        this.atmosphere = null;
        this.visual = null;
        this.adjustedMaterialNames = [];
        this.texturedMaterialNames = [];
        this.coldRoomWallNames = [];
        this.coldRoomWallMaterialNames = [];
        // FacilityInterior owns and disposes the material-bound textures with
        // the rest of the visual. Clear references here without double-dispose.
        this.generatedTextures = [];
    }
}
