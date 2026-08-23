import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { resolveCropLodSettings } from './crop-performance-policy.js';

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function unitNoise(row, column, salt = 0) {
    const value = Math.sin(
        row * 12.9898 + column * 78.233 + salt * 37.719,
    ) * 43758.5453;
    return value - Math.floor(value);
}

function createCropGeometry({ crossed = true, heightSegments = 1, width = 1 } = {}) {
    const first = new THREE.PlaneGeometry(width, 1, 1, heightSegments);
    first.translate(0, 0.5, 0);
    if (!crossed) return first;
    const second = first.clone().rotateY(Math.PI / 2);
    const geometry = mergeGeometries([first, second]);
    first.dispose();
    second.dispose();
    return geometry;
}

function createNearMaterial(texture, timeUniform, type) {
    const material = new THREE.MeshLambertMaterial({
        map: texture,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
    });
    material.name = `Crop_${type}_Near_Lambert`;
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uCropTime = timeUniform;
        shader.vertexShader = `
            uniform float uCropTime;
            ${shader.vertexShader}
        `.replace('#include <begin_vertex>', `
            #include <begin_vertex>
            #ifdef USE_INSTANCING
                float cropPhase = instanceMatrix[3][0] * 0.5 +
                    instanceMatrix[3][2] * 0.5;
                float cropSway = sin(uCropTime * 1.7 + cropPhase) * 0.055;
                transformed.x += cropSway * position.y * position.y;
                transformed.z += cropSway * position.y * position.y;
            #endif
        `);
    };
    material.customProgramCacheKey = () => `chunked-crop-near:${type}:v1`;
    return material;
}

function createMaterials(texture, timeUniform, type) {
    const near = createNearMaterial(texture, timeUniform, type);
    const mid = new THREE.MeshLambertMaterial({
        map: texture,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
    });
    mid.name = `Crop_${type}_Mid_Lambert`;
    const far = new THREE.MeshBasicMaterial({
        map: texture,
        alphaTest: 0.55,
        side: THREE.DoubleSide,
        toneMapped: true,
    });
    far.name = `Crop_${type}_Far_Basic`;
    return [near, mid, far];
}

/**
 * One crop field rendered as spatially compact InstancedMesh chunks.
 *
 * Each chunk owns one instance buffer and swaps shared geometry/material when
 * its LOD changes. The renderer can frustum-cull chunks independently, and
 * chunks beyond the profile's cull distance render nothing—the authored crop
 * ground texture remains as the distant representation.
 */
export class ChunkedCropField {
    constructor({
        root,
        type,
        texture,
        center,
        width,
        depth,
        heightScale = 1,
        exclusion = null,
        timeUniform = { value: 0 },
        profileId = 'medium',
        populationCap = 4_000,
        defaultDensity = 1,
        chunkSize = 18,
        ownsTexture = true,
    } = {}) {
        if (!root?.add || !texture || !center) {
            throw new Error('ChunkedCropField requires root, texture, and center.');
        }
        this.root = root;
        this.type = String(type || 'crop');
        this.texture = texture;
        this.center = new THREE.Vector3(center.x, center.y, center.z);
        this.width = Math.max(1, Number(width) || 1);
        this.depth = Math.max(1, Number(depth) || 1);
        this.heightScale = Math.max(0.1, Number(heightScale) || 1);
        this.exclusion = exclusion;
        this.defaultDensity = Math.max(0.01, Number(defaultDensity) || 1);
        this.chunkSize = Math.max(8, Number(chunkSize) || 18);
        this.populationCap = Math.max(1, Math.round(populationCap));
        this.profileId = profileId;
        this.lod = resolveCropLodSettings(profileId);
        this.ownsTexture = ownsTexture;
        this.layout = null;
        this.chunks = [];
        this.population = 0;
        this.disposed = false;
        this._cameraLocal = new THREE.Vector3();
        this._dummy = new THREE.Object3D();

        this.geometries = [
            createCropGeometry({ crossed: true, heightSegments: 2 }),
            createCropGeometry({ crossed: true, heightSegments: 1 }),
            createCropGeometry({ crossed: false, heightSegments: 1, width: 1.18 }),
        ];
        this.materials = createMaterials(texture, timeUniform, this.type);
        this.group = new THREE.Group();
        this.group.name = `ChunkedCropField_${this.type}`;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        root.add(this.group);
    }

    setQuality({ profileId = this.profileId, populationCap = this.populationCap } = {}) {
        const nextCap = Math.max(1, Math.round(populationCap));
        const qualityChanged = profileId !== this.profileId;
        const populationChanged = nextCap !== this.populationCap;
        this.profileId = profileId;
        this.lod = resolveCropLodSettings(profileId);
        this.populationCap = nextCap;
        if (populationChanged && this.layout) this.rebuild();
        if (qualityChanged) {
            // Keep the current tier visible until the next camera-driven LOD
            // update. Hiding here would cause a one-frame flash when changing
            // the graphics preset.
            for (const chunk of this.chunks) chunk.lodDirty = true;
        }
        return this;
    }

    updateLayout(widthScale, depthScale, offsetX, offsetZ, densityScale = this.defaultDensity) {
        this.layout = {
            widthScale: Math.max(0.05, Number(widthScale) || 1),
            depthScale: Math.max(0.05, Number(depthScale) || 1),
            offsetX: Number(offsetX) || 0,
            offsetZ: Number(offsetZ) || 0,
            densityScale: Math.max(0.01, Number(densityScale) || this.defaultDensity),
        };
        this.rebuild();
        return this;
    }

    clearChunks() {
        for (const chunk of this.chunks) {
            this.group.remove(chunk.mesh);
            chunk.mesh.dispose?.();
        }
        this.chunks.length = 0;
        this.population = 0;
    }

    rebuild() {
        if (this.disposed || !this.layout) return;
        this.clearChunks();
        const {
            widthScale,
            depthScale,
            offsetX,
            offsetZ,
            densityScale,
        } = this.layout;
        const activeWidth = Math.max(1, this.width * widthScale);
        const activeDepth = Math.max(1, this.depth * depthScale);
        const requested = Math.round(
            this.populationCap * densityScale / this.defaultDensity,
        );
        const activeCount = clamp(requested, 1, this.populationCap);
        const candidateCount = this.exclusion
            ? Math.ceil(activeCount * 1.3)
            : activeCount;
        const columns = Math.max(1, Math.ceil(Math.sqrt(
            candidateCount * activeWidth / activeDepth,
        )));
        const rows = Math.max(1, Math.ceil(candidateCount / columns));
        const chunksX = Math.max(1, Math.ceil(activeWidth / this.chunkSize));
        const chunksZ = Math.max(1, Math.ceil(activeDepth / this.chunkSize));
        const matricesByChunk = new Map();
        const candidates = [];

        for (let row = 0; row < rows; row += 1) {
            for (let column = 0; column < columns; column += 1) {
                const normX = columns === 1 ? 0 : column / (columns - 1) - 0.5;
                const normZ = rows === 1 ? 0 : row / (rows - 1) - 0.5;
                const jitterX = (unitNoise(row, column, 1) - 0.5) * 0.4;
                const jitterZ = (unitNoise(row, column, 2) - 0.5) * 0.4;
                const x = this.center.x + normX * activeWidth + jitterX + offsetX;
                const z = this.center.z + normZ * activeDepth + jitterZ + offsetZ;
                if (this.exclusion && Math.hypot(
                    x - this.exclusion.x,
                    z - this.exclusion.z,
                ) < this.exclusion.radius) continue;

                const scaleNoise = unitNoise(row, column, 3);
                const scale = 0.7 + scaleNoise * 0.5;
                this._dummy.position.set(x, this.center.y, z);
                this._dummy.scale.set(scale, scale * this.heightScale, scale);
                this._dummy.rotation.set(
                    0,
                    (unitNoise(row, column, 4) - 0.5) * Math.PI * 0.4,
                    0,
                );
                this._dummy.updateMatrix();

                const chunkX = clamp(
                    Math.floor((normX + 0.5) * chunksX),
                    0,
                    chunksX - 1,
                );
                const chunkZ = clamp(
                    Math.floor((normZ + 0.5) * chunksZ),
                    0,
                    chunksZ - 1,
                );
                const key = `${chunkX}:${chunkZ}`;
                candidates.push({ key, matrix: this._dummy.matrix.clone() });
            }
        }

        // Exclusion zones can remove a cluster of grid cells. Sample the
        // remaining candidates evenly instead of taking only the first rows,
        // which would leave one side of the field visibly empty.
        const validCount = Math.min(activeCount, candidates.length);
        const sampleStep = candidates.length / Math.max(1, validCount);
        for (let index = 0; index < validCount; index += 1) {
            const candidate = candidates[Math.min(
                candidates.length - 1,
                Math.floor((index + 0.5) * sampleStep),
            )];
            if (!matricesByChunk.has(candidate.key)) matricesByChunk.set(candidate.key, []);
            matricesByChunk.get(candidate.key).push(candidate.matrix);
        }

        for (const [key, matrices] of matricesByChunk) {
            if (!matrices.length) continue;
            const mesh = new THREE.InstancedMesh(
                this.geometries[0],
                this.materials[0],
                matrices.length,
            );
            mesh.name = `CropChunk_${this.type}_${key.replace(':', '_')}`;
            mesh.count = matrices.length;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            mesh.frustumCulled = true;
            mesh.visible = false;
            mesh.userData.ignoreCollision = true;
            mesh.userData.ignoreEditorSelection = true;
            mesh.userData.cropType = this.type;
            matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
            mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingBox();
            mesh.computeBoundingSphere();
            this.group.add(mesh);
            this.chunks.push({
                mesh,
                center: mesh.boundingSphere.center.clone(),
                radius: mesh.boundingSphere.radius,
                tier: -1,
                lodDirty: false,
            });
        }
        this.population = validCount;
    }

    updateLod(cameraWorldPosition, { force = false } = {}) {
        if (this.disposed) return;
        if (cameraWorldPosition) {
            this.root.updateWorldMatrix(true, false);
            this._cameraLocal.copy(cameraWorldPosition);
            this.root.worldToLocal(this._cameraLocal);
        }
        for (const chunk of this.chunks) {
            let tier = -1;
            if (cameraWorldPosition) {
                const centerDistance = Math.hypot(
                    this._cameraLocal.x - chunk.center.x,
                    this._cameraLocal.z - chunk.center.z,
                );
                const distance = Math.max(0, centerDistance - chunk.radius);
                // A visible far chunk gets a wider exit distance than an
                // invisible one gets for entry. This removes LOD flicker at
                // the field edge while still keeping initially distant crops
                // represented by the textured ground only.
                const farLimit = chunk.tier >= 0 ? this.lod.cull : this.lod.far;
                if (distance <= this.lod.near) tier = 0;
                else if (distance <= this.lod.mid) tier = 1;
                else if (distance <= farLimit) tier = 2;
            }
            if (!force && !chunk.lodDirty && tier === chunk.tier) continue;
            chunk.lodDirty = false;
            chunk.tier = tier;
            chunk.mesh.visible = tier >= 0;
            if (tier < 0) continue;
            chunk.mesh.geometry = this.geometries[tier];
            chunk.mesh.material = this.materials[tier];
        }
    }

    getDebugState() {
        const visibleByTier = [0, 0, 0];
        let visibleInstances = 0;
        for (const chunk of this.chunks) {
            if (chunk.tier < 0) continue;
            visibleByTier[chunk.tier] += 1;
            visibleInstances += chunk.mesh.count;
        }
        return {
            type: this.type,
            profileId: this.profileId,
            populationCap: this.populationCap,
            population: this.population,
            chunks: this.chunks.length,
            visibleChunks: visibleByTier.reduce((sum, count) => sum + count, 0),
            visibleInstances,
            visibleByTier: {
                near: visibleByTier[0],
                mid: visibleByTier[1],
                far: visibleByTier[2],
            },
            shadows: false,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.clearChunks();
        this.root.remove(this.group);
        this.geometries.forEach((geometry) => geometry.dispose());
        this.materials.forEach((material) => material.dispose());
        if (this.ownsTexture) this.texture.dispose();
    }
}
