import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Gurugram fruit area reported by Haryana Horticulture for 2024–25 is led by
// guava (562 ha) and citrus (375 ha), followed by ber (86 ha) and aonla (75 ha).
// The orchard uses that same visual priority while keeping every crop readable.
export const REGIONAL_FRUIT_CONTEXT = Object.freeze({
    region: 'Gurugram, Haryana',
    sourceYear: '2024–25',
    hectares: Object.freeze({ guava: 562, kinnow: 375, ber: 86, aonla: 75 }),
});

export const ORCHARD_LAYOUT = Object.freeze({
    corners: Object.freeze({
        northWest: Object.freeze({ x: 254.6, z: -265.9 }),
        northEast: Object.freeze({ x: 292.1, z: -266.4 }),
        southEast: Object.freeze({ x: 295.3, z: -342.1 }),
        southWest: Object.freeze({ x: 257.5, z: -343.4 }),
    }),
    minX: 254.6,
    maxX: 295.3,
    minZ: -343.4,
    maxZ: -265.9,
    columns: 6,
    rows: 7,
    marginU: 0.1,
    marginV: 0.08,
    fallbackY: 1,
});

const SPECIES = Object.freeze({
    guava: Object.freeze({
        label: 'GUAVA / AMROOD', rows: Object.freeze([0, 1, 2]),
        height: 3.65, trunkRadius: 0.3, canopyRadius: 1.25,
        bark: 0x6b5940, foliage: 0x4f873b, foliageLight: 0x72a84e,
        fruit: 0xa8c85a, fruitRadius: 0.13, seed: 0x47554156,
    }),
    kinnow: Object.freeze({
        label: 'KINNOW / CITRUS', rows: Object.freeze([3, 4]),
        height: 3.35, trunkRadius: 0.28, canopyRadius: 1.2,
        bark: 0x60472f, foliage: 0x356d32, foliageLight: 0x4d8d3d,
        fruit: 0xf29a24, fruitRadius: 0.145, seed: 0x4b494e4e,
    }),
    ber: Object.freeze({
        label: 'BER / INDIAN JUJUBE', rows: Object.freeze([5]),
        height: 2.85, trunkRadius: 0.27, canopyRadius: 1.15,
        bark: 0x57432d, foliage: 0x66843a, foliageLight: 0x879a4b,
        fruit: 0xa84a32, fruitRadius: 0.105, seed: 0x42455231,
    }),
    aonla: Object.freeze({
        label: 'AONLA / INDIAN GOOSEBERRY', rows: Object.freeze([6]),
        height: 3.5, trunkRadius: 0.27, canopyRadius: 1.12,
        bark: 0x6a6047, foliage: 0x6f9948, foliageLight: 0x91b765,
        fruit: 0xc5cf63, fruitRadius: 0.105, seed: 0x414f4e4c,
    }),
});

function orchardPoint(u, v, target = new THREE.Vector3()) {
    const { northWest, northEast, southEast, southWest } = ORCHARD_LAYOUT.corners;
    const northX = THREE.MathUtils.lerp(northWest.x, northEast.x, u);
    const northZ = THREE.MathUtils.lerp(northWest.z, northEast.z, u);
    const southX = THREE.MathUtils.lerp(southWest.x, southEast.x, u);
    const southZ = THREE.MathUtils.lerp(southWest.z, southEast.z, u);
    return target.set(
        THREE.MathUtils.lerp(northX, southX, v),
        ORCHARD_LAYOUT.fallbackY,
        THREE.MathUtils.lerp(northZ, southZ, v),
    );
}

function gridParameter(index, count, margin) {
    if (count <= 1) return 0.5;
    return margin + index / (count - 1) * (1 - margin * 2);
}

function seededRandom(seed) {
    let value = seed >>> 0;
    return () => {
        value += 0x6d2b79f5;
        let result = value;
        result = Math.imul(result ^ (result >>> 15), result | 1);
        result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
        return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
    };
}

function merge(geometries) {
    const geometry = BufferGeometryUtils.mergeGeometries(geometries, false);
    geometries.forEach((item) => item.dispose());
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
}

function cylinderBetween(from, to, radius, sides = 6) {
    const axis = new THREE.Vector3().subVectors(to, from);
    const length = axis.length();
    const geometry = new THREE.CylinderGeometry(radius * 0.72, radius, length, sides, 1, false);
    geometry.translate(0, length * 0.5, 0);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        axis.normalize(),
    ));
    geometry.translate(from.x, from.y, from.z);
    return geometry;
}

function facetedEllipsoid(radius, scale, position, detail = 1) {
    const geometry = new THREE.IcosahedronGeometry(radius, detail);
    geometry.scale(scale.x, scale.y, scale.z);
    geometry.translate(position.x, position.y, position.z);
    return geometry;
}

function buildSpeciesGeometry(spec) {
    const rng = seededRandom(spec.seed);
    const trunkTop = spec.height * 0.72;
    const trunk = [cylinderBetween(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, trunkTop, 0),
        spec.trunkRadius,
        7,
    )];
    const canopyCenters = [
        new THREE.Vector3(0, spec.height, 0),
        new THREE.Vector3(-0.72, spec.height - 0.2, 0.18),
        new THREE.Vector3(0.72, spec.height - 0.16, -0.16),
        new THREE.Vector3(-0.12, spec.height - 0.1, 0.72),
        new THREE.Vector3(0.16, spec.height - 0.22, -0.72),
    ];
    const foliage = [];
    const fruit = [];

    canopyCenters.slice(1).forEach((center) => {
        trunk.push(cylinderBetween(
            new THREE.Vector3(0, trunkTop * 0.78, 0),
            center.clone().multiplyScalar(0.7),
            spec.trunkRadius * 0.48,
            5,
        ));
    });

    canopyCenters.forEach((center, index) => {
        const radius = spec.canopyRadius * (index === 0 ? 1 : 0.82);
        foliage.push(facetedEllipsoid(
            radius,
            new THREE.Vector3(1.05, spec === SPECIES.aonla ? 0.72 : 0.82, 0.96),
            center,
            1,
        ));
    });

    const fruitCount = spec === SPECIES.ber ? 15 : 12;
    for (let index = 0; index < fruitCount; index += 1) {
        const angle = rng() * Math.PI * 2;
        const spread = spec.canopyRadius * (0.48 + rng() * 0.46);
        const y = spec.height - spec.canopyRadius * 0.42 + rng() * spec.canopyRadius * 1.2;
        fruit.push(facetedEllipsoid(
            spec.fruitRadius * (0.85 + rng() * 0.3),
            new THREE.Vector3(1, spec === SPECIES.aonla ? 0.9 : 1.05, 1),
            new THREE.Vector3(Math.cos(angle) * spread, y, Math.sin(angle) * spread),
            0,
        ));
    }

    return {
        trunk: merge(trunk),
        foliage: merge(foliage),
        fruit: merge(fruit),
    };
}

function createLabel(text, accent) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    context.fillStyle = '#163f2c';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = accent;
    context.lineWidth = 10;
    context.strokeRect(5, 5, canvas.width - 10, canvas.height - 10);
    context.fillStyle = '#f5f0d7';
    context.font = '700 42px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, canvas.width / 2, canvas.height / 2);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.95), material);
    board.userData.ignoreCollision = true;
    const posts = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 1.35, 0.12),
        new THREE.MeshStandardMaterial({ color: 0x634a31, roughness: 0.95 }),
    );
    posts.position.set(-1.45, -0.68, 0);
    const secondPost = posts.clone();
    secondPost.position.x = 1.45;
    board.add(posts, secondPost);
    return board;
}

function createMaterials(spec) {
    return {
        trunk: new THREE.MeshStandardMaterial({ color: spec.bark, roughness: 0.95, flatShading: true }),
        foliage: new THREE.MeshStandardMaterial({ color: spec.foliage, roughness: 0.9, flatShading: true }),
        fruit: new THREE.MeshStandardMaterial({ color: spec.fruit, roughness: 0.72, flatShading: true }),
    };
}

export class RegionalFruitOrchard {
    constructor({ root, sampleGround = () => 0, maxAnisotropy = 4 } = {}) {
        if (!root) throw new Error('RegionalFruitOrchard requires a root');
        this.root = root;
        this.sampleGround = sampleGround;
        this.maxAnisotropy = maxAnisotropy;
        this.group = new THREE.Group();
        this.group.name = 'RegionalFruitOrchard_Gurugram';
        this.group.userData.regionalFruitOrchard = true;
        this.meshes = [];
        this.materials = [];
        this.geometries = [];
        this.labels = [];
        this.treeRecords = [];
        this.build();
        root.add(this.group);
    }

    build() {
        const basinGeometry = new THREE.CylinderGeometry(1.12, 1.2, 0.045, 16);
        const basinMaterial = new THREE.MeshStandardMaterial({ color: 0x594126, roughness: 1 });
        const allTransforms = [];
        this.geometries.push(basinGeometry);
        this.materials.push(basinMaterial);

        for (const [speciesId, spec] of Object.entries(SPECIES)) {
            const transforms = [];
            for (const row of spec.rows) {
                for (let column = 0; column < ORCHARD_LAYOUT.columns; column += 1) {
                    const random = seededRandom(spec.seed + column * 97 + row * 701);
                    const u = THREE.MathUtils.clamp(
                        gridParameter(column, ORCHARD_LAYOUT.columns, ORCHARD_LAYOUT.marginU)
                            + (random() - 0.5) * 0.012,
                        ORCHARD_LAYOUT.marginU,
                        1 - ORCHARD_LAYOUT.marginU,
                    );
                    const v = THREE.MathUtils.clamp(
                        gridParameter(row, ORCHARD_LAYOUT.rows, ORCHARD_LAYOUT.marginV)
                            + (random() - 0.5) * 0.008,
                        ORCHARD_LAYOUT.marginV,
                        1 - ORCHARD_LAYOUT.marginV,
                    );
                    const point = orchardPoint(u, v);
                    const x = point.x;
                    const z = point.z;
                    const y = this.sampleGround(x, z, ORCHARD_LAYOUT.fallbackY);
                    const scale = 0.88 + random() * 0.2;
                    const transform = {
                        x, y, z, u, v, scale,
                        rotation: (random() - 0.5) * 0.36,
                    };
                    transforms.push(transform);
                    allTransforms.push(transform);
                    this.treeRecords.push({ species: speciesId, x, y, z, u, v, scale });
                }
            }

            const geometry = buildSpeciesGeometry(spec);
            const materials = createMaterials(spec);
            this.geometries.push(geometry.trunk, geometry.foliage, geometry.fruit);
            this.materials.push(materials.trunk, materials.foliage, materials.fruit);
            const dummy = new THREE.Object3D();
            for (const [part, partGeometry, material] of [
                ['Trunks', geometry.trunk, materials.trunk],
                ['Canopies', geometry.foliage, materials.foliage],
                ['Fruit', geometry.fruit, materials.fruit],
            ]) {
                const mesh = new THREE.InstancedMesh(partGeometry, material, transforms.length);
                mesh.name = `RegionalOrchard_${speciesId}_${part}`;
                mesh.castShadow = part !== 'Fruit';
                mesh.receiveShadow = true;
                mesh.userData.ignoreCollision = true;
                transforms.forEach((transform, index) => {
                    dummy.position.set(transform.x, transform.y, transform.z);
                    dummy.rotation.set(0, transform.rotation, 0);
                    dummy.scale.setScalar(transform.scale);
                    dummy.updateMatrix();
                    mesh.setMatrixAt(index, dummy.matrix);
                });
                mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
                mesh.instanceMatrix.needsUpdate = true;
                mesh.computeBoundingBox();
                mesh.computeBoundingSphere();
                this.meshes.push(mesh);
                this.group.add(mesh);
            }

            const labelV = THREE.MathUtils.clamp(
                gridParameter(spec.rows[0], ORCHARD_LAYOUT.rows, ORCHARD_LAYOUT.marginV) - 0.035,
                ORCHARD_LAYOUT.marginV,
                1 - ORCHARD_LAYOUT.marginV,
            );
            const labelPoint = orchardPoint(0.5, labelV);
            const label = createLabel(spec.label, `#${new THREE.Color(spec.fruit).getHexString()}`);
            label.name = `RegionalOrchard_${speciesId}_Label`;
            label.position.set(
                labelPoint.x,
                this.sampleGround(labelPoint.x, labelPoint.z, ORCHARD_LAYOUT.fallbackY) + 1.35,
                labelPoint.z,
            );
            // PlaneGeometry's front faces +Z, which is the player approach from
            // the road north of the orchard. Keeping yaw at zero prevents the
            // DoubleSide back face from presenting mirrored text.
            label.rotation.y = 0;
            label.traverse((object) => {
                if (object.material) this.materials.push(object.material);
                if (object.geometry) this.geometries.push(object.geometry);
            });
            this.labels.push(label);
            this.group.add(label);
        }

        const basinMesh = new THREE.InstancedMesh(basinGeometry, basinMaterial, allTransforms.length);
        basinMesh.name = 'RegionalOrchard_IrrigationBasins';
        basinMesh.receiveShadow = true;
        basinMesh.userData.ignoreCollision = true;
        const basinDummy = new THREE.Object3D();
        allTransforms.forEach((transform, index) => {
            basinDummy.position.set(transform.x, transform.y + 0.022, transform.z);
            basinDummy.scale.setScalar(transform.scale);
            basinDummy.updateMatrix();
            basinMesh.setMatrixAt(index, basinDummy.matrix);
        });
        basinMesh.instanceMatrix.needsUpdate = true;
        this.meshes.push(basinMesh);
        this.group.add(basinMesh);

        // One merged invisible collider keeps all trunks solid without adding
        // one scene object/draw call per tree. Instanced visuals stay out of the
        // static collider, while this mesh is intentionally included.
        const colliderParts = this.treeRecords.map((tree) => {
            const geometry = new THREE.CylinderGeometry(0.34, 0.4, 2.25, 6, 1, false);
            geometry.scale(tree.scale, 1, tree.scale);
            geometry.translate(tree.x, tree.y + 1.125, tree.z);
            return geometry;
        });
        const colliderGeometry = merge(colliderParts);
        const colliderMaterial = new THREE.MeshBasicMaterial({
            color: 0x000000,
            colorWrite: false,
            depthWrite: false,
        });
        const collider = new THREE.Mesh(colliderGeometry, colliderMaterial);
        collider.name = 'RegionalOrchard_TrunkCollider';
        collider.userData.orchardCollider = true;
        collider.castShadow = false;
        collider.receiveShadow = false;
        this.geometries.push(colliderGeometry);
        this.materials.push(colliderMaterial);
        this.group.add(collider);
        this.collider = collider;
    }

    getDebugState() {
        const species = {};
        this.treeRecords.forEach((tree) => {
            species[tree.species] = (species[tree.species] ?? 0) + 1;
        });
        return {
            region: REGIONAL_FRUIT_CONTEXT.region,
            sourceYear: REGIONAL_FRUIT_CONTEXT.sourceYear,
            bounds: { ...ORCHARD_LAYOUT },
            treeCount: this.treeRecords.length,
            species,
            drawMeshCount: this.meshes.length,
            labelCount: this.labels.length,
            collider: Boolean(this.collider),
            riceFieldUntouched: true,
        };
    }

    dispose() {
        this.group.removeFromParent();
        this.geometries.forEach((geometry) => geometry.dispose?.());
        this.materials.forEach((material) => {
            material.map?.dispose?.();
            material.dispose?.();
        });
        this.meshes.length = 0;
        this.labels.length = 0;
        this.treeRecords.length = 0;
    }
}

export { SPECIES as REGIONAL_FRUIT_SPECIES };
