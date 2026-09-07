import * as THREE from 'three';

const ARROW_Y_OFFSET = -0.9;
const ARROW_WIDTH = 0.3;
const ARROW_SHAFT_LENGTH = 0.9;
const ARROW_HEAD_WIDTH = 0.5;
const ARROW_HEAD_LENGTH = 0.4;
const ARROW_THICKNESS = 0.01;
const ARROW_START_OFFSET = 0.6;
const ARROW_BORDER_SIZE = 0.035;
const ARROW_ANIMATION_EXTRA = 0.4;
const ARROW_ANIMATION_SPEED = 2.4;
const _target = new THREE.Vector3();

export class NavigationArrow {
    constructor({ scene, color = 0xffffff } = {}) {
        this.scene = scene;
        this.group = new THREE.Group();
        this.group.name = 'PLAYER_NAVIGATION_ARROW';
        this.group.visible = false;
        this.group.renderOrder = 20;

        const material = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.76,
            depthWrite: false,
            depthTest: false,
            side: THREE.DoubleSide,
        });
        const createArrowGeometry = (border = 0) => {
            const arrowShape = new THREE.Shape();
            arrowShape.moveTo(-(ARROW_WIDTH + border * 2) / 2, -border);
            arrowShape.lineTo((ARROW_WIDTH + border * 2) / 2, -border);
            arrowShape.lineTo((ARROW_WIDTH + border * 2) / 2, ARROW_SHAFT_LENGTH);
            arrowShape.lineTo((ARROW_HEAD_WIDTH + border * 2) / 2, ARROW_SHAFT_LENGTH);
            arrowShape.lineTo(0, ARROW_SHAFT_LENGTH + ARROW_HEAD_LENGTH + border);
            arrowShape.lineTo(-(ARROW_HEAD_WIDTH + border * 2) / 2, ARROW_SHAFT_LENGTH);
            arrowShape.lineTo(-(ARROW_WIDTH + border * 2) / 2, ARROW_SHAFT_LENGTH);
            arrowShape.closePath();
            return new THREE.ExtrudeGeometry(arrowShape, {
                depth: ARROW_THICKNESS + border,
                bevelEnabled: false,
            });
        };
        const borderMaterial = new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            opacity: 0.92,
            depthWrite: false,
            depthTest: false,
            side: THREE.DoubleSide,
        });
        const border = new THREE.Mesh(createArrowGeometry(ARROW_BORDER_SIZE), borderMaterial);
        const arrow = new THREE.Mesh(createArrowGeometry(), material);
        for (const mesh of [border, arrow]) {
            mesh.rotation.x = Math.PI / 2;
            mesh.position.y = ARROW_Y_OFFSET;
            // Group.renderOrder is not inherited by children; each drawn mesh
            // needs its own value so the arrow always draws on top of the
            // world's opaque floor geometry regardless of depth.
            mesh.renderOrder = 20;
        }
        arrow.renderOrder = 21;
        this.group.add(border, arrow);
        scene?.add(this.group);
    }

    update(playerPosition, targetPosition, enabled = true) {
        const valid = Boolean(
            enabled
            && playerPosition
            && targetPosition
            && Number.isFinite(playerPosition.x + playerPosition.y + playerPosition.z)
            && Number.isFinite(targetPosition.x + targetPosition.y + targetPosition.z),
        );
        if (!valid) {
            this.group.visible = false;
            return;
        }
        _target.copy(targetPosition);
        const dx = _target.x - playerPosition.x;
        const dz = _target.z - playerPosition.z;
        if (Math.hypot(dx, dz) < 1.5) {
            this.group.visible = false;
            return;
        }
        this.group.visible = true;
        const direction = Math.atan2(dx, dz);
        const now = (globalThis.performance?.now?.() ?? Date.now()) / 1000;
        const animationOffset = ARROW_START_OFFSET
            + (Math.sin(now * ARROW_ANIMATION_SPEED) * 0.5 + 0.5) * ARROW_ANIMATION_EXTRA;
        this.group.position.set(
            playerPosition.x + Math.sin(direction) * animationOffset,
            playerPosition.y,
            playerPosition.z + Math.cos(direction) * animationOffset,
        );
        this.group.rotation.y = direction;
    }

    dispose() {
        this.group.removeFromParent();
        const geometries = new Set();
        const materials = new Set();
        this.group.traverse((object) => {
            if (object.geometry) geometries.add(object.geometry);
            if (object.material) materials.add(object.material);
        });
        for (const geometry of geometries) geometry.dispose();
        for (const material of materials) material.dispose();
    }
}
