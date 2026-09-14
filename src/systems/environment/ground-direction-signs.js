import * as THREE from 'three';

const ARROW_COLOR = 0xffffff;
const GROUND_LIFT = 0.1;
const LABEL_LIFT = 0.5;
const MIN_ARROW_LENGTH = 5;

function markRuntimeObject(object) {
    object.userData.sceneEditorOwned = true;
    object.userData.ignoreEditorSelection = true;
    object.userData.ignoreCollision = true;
}

// Splits a label into at most two lines for a small ground sign — single
// words stay on one line, everything else wraps as evenly as possible
// (2-word labels split 1/1, 3-word labels split 2/1) so the sign stays
// readable at a glance instead of running one long line off the panel.
function splitLabelIntoLines(label) {
    const words = String(label).trim().split(/\s+/).filter(Boolean);
    if (words.length <= 1) return [words.join('')];
    const splitAt = Math.ceil(words.length / 2);
    return [words.slice(0, splitAt).join(' '), words.slice(splitAt).join(' ')];
}

// A flat chevron outline (no texture at all) — solid-color geometry is the
// one thing that has rendered reliably everywhere else in this scene, so
// the arrow is built the same way instead of as a canvas decal.
function createArrowGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(-0.42, 0);
    shape.lineTo(-0.13, 0);
    shape.lineTo(-0.13, -0.78);
    shape.lineTo(0.13, -0.78);
    shape.lineTo(0.13, 0);
    shape.lineTo(0.42, 0);
    shape.lineTo(0, 0.5);
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
}

// Same recipe as the proven "Enter" facility-checkpoint label: a camera-
// facing Sprite drawn from bold outlined text on a canvas. That combination
// renders correctly everywhere in this game; a flat textured ground decal
// for the same text did not, so the name rides just above the arrow as a
// small always-readable sign instead.
function createLabelSprite(label) {
    const lines = splitLabelIntoLines(label);
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.textAlign = 'center';
    context.textBaseline = 'end';
    context.font = '700 90px Arial, sans-serif';
    context.fillStyle = '#eafff6';
    context.strokeStyle = 'rgba(4, 18, 22, 0.92)';
    context.lineWidth = 16;
    const lineHeight = 106;
    const startY = canvas.height / 2 - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, index) => {
        const y = startY + index * lineHeight;
        context.strokeText(line, canvas.width / 2, y);
        context.fillText(line, canvas.width / 2, y);
    });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
    }));
    sprite.scale.set(3.2, 1.6, 1);
    sprite.userData.texture = texture;
    return sprite;
}

function buildSign({ from, to, label, arrowGeometry, arrowMaterial, sampleGround }) {
    const end = new THREE.Vector3().fromArray(from);
    const start = new THREE.Vector3().fromArray(to);
    const direction = end.clone().sub(start);
    direction.y = 0;
    const length = Math.max(MIN_ARROW_LENGTH, direction.length());
    direction.normalize();
    // atan2(dx, dz) so rotation.y=0 (facing local +Z) points toward +Z world,
    // matching THREE's default plane orientation.
    const headingY = Math.atan2(direction.x, direction.z);
    const midpoint = start.clone().add(end).multiplyScalar(0.5);
    // The authored y in the from/to points is only a fallback — the real
    // terrain height at this exact spot is found the same way every other
    // ground-scattered prop on this map finds it (a downward raycast), so
    // the sign actually sits on the ground instead of floating at whatever
    // height happened to get recorded when the coordinate was authored.
    const fallbackGroundY = (start.y + end.y) / 2;
    const groundY = sampleGround
        ? sampleGround(midpoint.x, midpoint.z, fallbackGroundY)
        : fallbackGroundY;

    const group = new THREE.Group();
    group.name = `GroundDirectionSign_${label.replace(/\s+/g, '_')}`;
    markRuntimeObject(group);
    group.position.set(midpoint.x, groundY + GROUND_LIFT, midpoint.z);
    group.rotation.y = headingY;
    group.scale.setScalar(THREE.MathUtils.clamp(length / 1.8, 0.85, 2.4));

    const arrow = new THREE.Mesh(arrowGeometry, arrowMaterial);
    arrow.name = `${group.name}_Arrow`;
    arrow.rotation.x = -Math.PI / 2;
    markRuntimeObject(arrow);
    group.add(arrow);

    const label3d = createLabelSprite(label);
    label3d.name = `${group.name}_Label`;
    label3d.position.set(0, LABEL_LIFT, 0);
    markRuntimeObject(label3d);
    group.add(label3d);

    return group;
}

export class GroundDirectionSignSystem {
    constructor({ root, definitions = [], sampleGround = null } = {}) {
        if (!root) throw new Error('GroundDirectionSignSystem requires a root');
        this.root = root;
        this.disposed = false;
        this.group = new THREE.Group();
        this.group.name = 'GroundDirectionSigns';
        markRuntimeObject(this.group);
        this.arrowGeometry = createArrowGeometry();
        this.arrowMaterial = new THREE.MeshBasicMaterial({
            color: ARROW_COLOR,
            side: THREE.DoubleSide,
            toneMapped: false,
        });
        this.signs = definitions.map((definition) => {
            const sign = buildSign({
                ...definition,
                arrowGeometry: this.arrowGeometry,
                arrowMaterial: this.arrowMaterial,
                sampleGround,
            });
            this.group.add(sign);
            return { id: definition.label, position: sign.position.clone() };
        });
        root.add(this.group);
    }

    getState() {
        return {
            signCount: this.signs.length,
            signs: this.signs.map((sign) => ({ id: sign.id, position: sign.position.toArray() })),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.group.removeFromParent();
        this.group.traverse((object) => {
            if (object.isSprite) {
                object.userData.texture?.dispose();
                object.material.dispose();
            }
        });
        this.arrowGeometry.dispose();
        this.arrowMaterial.dispose();
        this.signs = [];
    }
}
