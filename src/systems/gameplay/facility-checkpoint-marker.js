import * as THREE from 'three';

const DEFAULT_COLOR = 0x63ddca;
const ACTIVE_COLOR = 0xffd27a;
const GROUND_LIFT = 0.04;

function makeMaterial(color, opacity) {
    return new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
    });
}

function makeLabel(text, color) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    context.font = '700 340px Arial, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = color;
    context.strokeStyle = 'rgba(4, 18, 22, 0.9)';
    context.lineWidth = 12;
    context.strokeText(text, 512, 128);
    context.fillText(text, 512, 128);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(3.8, 1.05, 1);
    sprite.position.y = 2.92;
    return sprite;
}

/**
 * Separate facility checkpoint marker. Unlike JourneyObservationMarker, this
 * marker identifies a facility door and does not own an observation dwell.
 */
export class FacilityCheckpointMarker {
    constructor({ scene, color = DEFAULT_COLOR, activeColor = ACTIVE_COLOR } = {}) {
        if (!scene) throw new Error('FacilityCheckpointMarker requires a scene');
        this.scene = scene;
        this.color = color;
        this.activeColor = activeColor;
        this.time = 0;
        this.type = null;
        this.active = false;
        this.group = new THREE.Group();
        this.group.name = 'FACILITY_CHECKPOINT_MARKER_RUNTIME';
        this.group.visible = false;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;

        this.discMaterial = makeMaterial(color, 0.12);
        this.ringMaterial = makeMaterial(color, 0.9);
        this.arrowMaterial = makeMaterial(color, 0.95);
        this.disc = new THREE.Mesh(new THREE.CircleGeometry(1.35, 40), this.discMaterial);
        this.disc.rotation.x = -Math.PI / 2;
        this.ring = new THREE.Mesh(new THREE.RingGeometry(1.22, 1.35, 40), this.ringMaterial);
        this.ring.rotation.x = -Math.PI / 2;
        this.ring.position.y = 0.025;
        this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.92, 32), this.arrowMaterial);
        this.arrow.rotation.x = Math.PI;
        this.arrow.position.y = 1.94;
        this.label = makeLabel('Enter', '#9cf5b5');
        this.group.add(this.disc, this.ring, this.arrow, this.label);
        this.group.traverse((object) => {
            object.userData.ignoreCollision = true;
            object.userData.ignoreEditorSelection = true;
            if (object.isMesh || object.isSprite) object.renderOrder = 30;
        });
        scene.add(this.group);
    }

    hide() {
        this.group.visible = false;
    }

    show({ position, type = 'Enter', active = false } = {}) {
        if (!position) return false;
        this.group.position.set(Number(position.x), Number(position.y) + GROUND_LIFT, Number(position.z));
        this.group.visible = true;
        this.setType(type, active);
        return true;
    }

    setType(type, active = false) {
        const color = active ? this.activeColor : this.color;
        this.discMaterial.color.setHex(color);
        this.ringMaterial.color.setHex(color);
        this.arrowMaterial.color.setHex(color);
        if (this.type === type && this.active === Boolean(active)) return;
        this.type = type;
        this.active = Boolean(active);
        const labelColor = active ? '#ffd27a' : '#9cf5b5';
        const canvas = this.label.material.map.image;
        const context = canvas.getContext('2d');
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.font = '700 340px Arial, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillStyle = labelColor;
        context.strokeStyle = 'rgba(4, 18, 22, 0.9)';
        context.lineWidth = 12;
        context.strokeText(type, 512, 128);
        context.fillText(type, 512, 128);
        this.label.material.map.needsUpdate = true;
    }

    update(delta, options = null) {
        if (!options?.position) {
            this.hide();
            return;
        }
        this.show(options);
        this.time += Math.max(0, Number(delta) || 0);
        const wave = Math.sin(this.time * 3.5);
        this.arrow.position.y = 1.94 + wave * 0.22;
        this.ring.scale.setScalar(1 + wave * 0.025);
    }

    dispose() {
        this.group.removeFromParent();
        this.group.traverse((object) => object.geometry?.dispose());
        this.discMaterial.dispose();
        this.ringMaterial.dispose();
        this.arrowMaterial.dispose();
        this.label.material.map?.dispose();
        this.label.material.dispose();
    }
}
