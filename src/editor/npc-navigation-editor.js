import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { navigationEntries, editNavigationEntry, exportNavigation, importNavigation } from '../systems/gameplay/npc-navigation.js';

export class NPCNavigationEditor {
    constructor({ scene, camera, domElement, getDirectors, onDragging, onFocus }) {
        this.getDirectors = getDirectors;
        this.scene = scene;
        this.onFocus = onFocus;
        this.enabled = false;
        this.markers = new Map();
        this.settings = { show: true, pause: true, filter: '', labels: 'Selected', saveStatus: 'No unsaved edits',
            point: '', x: 0, y: 0, z: 0, autoFace: true, heading: 0 };
        this.direction = new THREE.Vector3();
        this.gizmo = new TransformControls(camera, domElement);
        this.gizmo.enabled = false;
        this.gizmo.setSpace('local');
        this.gizmo.addEventListener('dragging-changed', (event) => onDragging(event.value));
        this.gizmo.addEventListener('objectChange', () => {
            if (!this.selected) return;
            this.selected.entry.point.copy(this.selected.marker.position);
            this.readSelected();
            this.commit();
        });
        domElement.addEventListener('pointerdown', (event) => {
            if (!this.enabled || !this.settings.show || event.button !== 0 || this.gizmo.axis) return;
            const rect = domElement.getBoundingClientRect();
            const pointer = new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
                -(event.clientY - rect.top) / rect.height * 2 + 1);
            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(pointer, this.gizmo.camera);
            const items = [...this.markers.entries()].filter(([, item]) => item.marker.visible);
            const hit = raycaster.intersectObjects(items.map(([, item]) => item.marker.children[0]))[0];
            const selected = hit && items.find(([, item]) => item.marker === hit.object.parent);
            if (!selected) return;
            event.stopImmediatePropagation();
            this.settings.point = selected[0];
            this.pointControl?.updateDisplay();
            this.select(selected[0]);
        }, true);
    }

    installGui(gui) {
        const folder = gui.addFolder('NPC Navigation & Animation Stops');
        this.folder = folder;
        folder.add(this.settings, 'show').name('Show navigation points');
        folder.add(this.settings, 'pause').name('Pause NPC workflows');
        folder.add(this.settings, 'filter').name('Find point / NPC').onChange(() => this.refreshOptions());
        folder.add(this.settings, 'labels', ['Selected', 'All', 'None']).name('Point labels');
        this.pointControl = folder.add(this.settings, 'point', { 'Enter a facility to edit': '' })
            .name('Animation point').onChange((key) => this.select(key));
        for (const axis of ['x', 'y', 'z']) folder.add(this.settings, axis).step(0.05).listen().onChange(() => this.commit());
        folder.add(this.settings, 'autoFace').name('Face travel / target').listen().onChange(() => this.commit());
        folder.add(this.settings, 'heading', -180, 180, 1).name('Facing degrees').listen().onChange(() => {
            this.settings.autoFace = false;
            this.commit();
        });
        folder.add({ focus: () => {
            if (this.selected) this.onFocus?.(this.selected.marker);
        } }, 'focus').name('Focus selected point');
        folder.add({ save: () => this.save() }, 'save').name('Save navigation to project');
        folder.add({ load: () => this.load() }, 'load').name('Load navigation JSON');
        folder.add(this.settings, 'saveStatus').name('Save status').listen().disable();
        folder.add({ reset: () => {
            if (!this.selected) return;
            editNavigationEntry(this.selected.entry, this.selected.entry.original, null);
            this.settings.saveStatus = 'Unsaved edits';
            this.readSelected();
            this.replan();
        } }, 'reset').name('Reset selected point');
        this.refreshOptions();
        if (!this.enabled) folder.hide();
    }

    setDebugEnabled(value) {
        if (this.enabled === Boolean(value)) return;
        this.enabled = Boolean(value);
        if (!this.enabled) {
            this.gizmo.detach();
            this.gizmo.removeFromParent();
            for (const item of this.markers.values()) this.disposeMarker(item);
            this.markers.clear();
            this.selected = null;
            this.settings.point = '';
            this.folder?.hide();
        } else {
            this.scene.add(this.gizmo);
            this.folder?.show();
        }
        this.gizmo.enabled = this.enabled && this.settings.show;
    }

    disposeMarker(item) {
        item.marker.removeFromParent();
        item.marker.traverse((child) => {
            child.geometry?.dispose(); child.material?.map?.dispose(); child.material?.dispose();
        });
    }

    get paused() { return this.enabled && this.settings.show && this.settings.pause; }

    makeMarker(entry, director) {
        const marker = new THREE.Group();
        marker.name = `NPC_NAV_${entry.name}`;
        marker.userData.ignoreEditorSelection = true;
        marker.userData.ignoreCollision = true;
        const material = new THREE.MeshBasicMaterial({ color: 0xffc55c, depthTest: false });
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), material);
        dot.renderOrder = 999;
        marker.add(dot);
        const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0.18, 0), 0.85, 0x70f5ec, 0.22, 0.13);
        arrow.line.material.depthTest = false;
        arrow.cone.material.depthTest = false;
        marker.add(arrow);
        const route = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
            new THREE.LineBasicMaterial({ color: 0x70aada, depthTest: false }));
        marker.add(route);
        const canvas = document.createElement('canvas');
        canvas.width = 768; canvas.height = 48;
        const context = canvas.getContext('2d');
        context.fillStyle = '#10212de6'; context.fillRect(0, 0, 768, 48);
        context.fillStyle = '#ffffff'; context.font = '24px sans-serif';
        context.fillText(entry.name, 8, 32, 752);
        const texture = new THREE.CanvasTexture(canvas);
        const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
        label.scale.set(4.8, 0.3, 1); label.position.y = 0.55; label.renderOrder = 1000;
        marker.add(label);
        director.root.add(marker);
        return { marker, arrow, route, label, dot, entry, director };
    }

    matchesFilter(item) {
        return `${item.director.constructor.name} ${item.entry.name}`.toLowerCase()
            .includes(this.settings.filter.trim().toLowerCase());
    }

    update(camera) {
        this.gizmo.camera = camera;
        const directors = this.getDirectors().filter((director) => director && !director.disposed);
        let changed = false;
        for (const [key, item] of this.markers) {
            if (!directors.includes(item.director)) {
                if (this.selected === item) { this.selected = null; this.gizmo.detach(); }
                this.disposeMarker(item);
                this.markers.delete(key); changed = true;
            }
        }
        if (!this.enabled) {
            if (changed) this.refreshOptions();
            return;
        }
        if (this.enabled) for (const director of directors) {
            for (const entry of new Set(navigationEntries(director).values())) {
                const key = `${director.root.uuid}/${entry.key}`;
                if (!this.markers.has(key)) { this.markers.set(key, this.makeMarker(entry, director)); changed = true; }
            }
        }
        for (const item of this.markers.values()) {
            item.marker.visible = this.settings.show && this.matchesFilter(item);
            if (!item.marker.visible) continue;
            item.label.visible = this.settings.labels === 'All'
                || (this.settings.labels === 'Selected' && this.selected === item);
            item.dot.material.color.setHex(this.selected === item ? 0x70f5ec : 0xffc55c);
            item.marker.position.copy(item.entry.point);
            const previous = item.entry.previous;
            item.route.visible = Boolean(previous);
            if (previous) {
                const attribute = item.route.geometry.attributes.position;
                attribute.setXYZ(1, previous.x - item.entry.point.x, previous.y - item.entry.point.y, previous.z - item.entry.point.z);
                attribute.needsUpdate = true;
                item.route.geometry.computeBoundingSphere();
            }
            item.arrow.visible = item.entry.heading !== null || Boolean(previous);
            const yaw = item.entry.heading !== null ? item.entry.heading * Math.PI / 180
                : previous ? Math.atan2(item.entry.point.x - previous.x, item.entry.point.z - previous.z) : 0;
            item.arrow.setDirection(this.direction.set(Math.sin(yaw), 0, Math.cos(yaw)));
        }
        this.gizmo.enabled = this.enabled && this.settings.show;
        if (!this.gizmo.enabled) this.gizmo.detach();
        else if (this.selected && !this.gizmo.object) this.gizmo.attach(this.selected.marker);
        if (changed) this.refreshOptions();
    }

    refreshOptions() {
        if (!this.pointControl) return;
        const choices = {};
        for (const [key, item] of this.markers) {
            if (this.matchesFilter(item)) choices[`${item.director.constructor.name}: ${item.entry.name}`] = key;
        }
        const keys = Object.values(choices);
        this.pointControl = this.pointControl.options(keys.length ? choices
            : { [this.settings.filter ? 'No matching points' : 'Enter a facility to edit']: '' })
            .onChange((key) => this.select(key));
        if (!keys.includes(this.settings.point)) {
            this.settings.point = keys[0] ?? '';
            this.select(this.settings.point);
        }
        this.pointControl.updateDisplay();
    }

    select(key) {
        this.selected = this.markers.get(key) ?? null;
        if (!this.selected) return this.gizmo.detach();
        this.readSelected();
        if (this.enabled && this.settings.show) this.gizmo.attach(this.selected.marker);
    }

    readSelected() {
        const { entry } = this.selected;
        Object.assign(this.settings, { x: entry.point.x, y: entry.point.y, z: entry.point.z,
            autoFace: entry.heading === null, heading: entry.heading ?? 0 });
    }

    commit() {
        if (!this.selected) return;
        const { x, y, z, autoFace, heading } = this.settings;
        editNavigationEntry(this.selected.entry, [x, y, z], autoFace ? null : heading);
        this.settings.saveStatus = 'Unsaved edits';
        this.selected.marker.position.copy(this.selected.entry.point);
        this.replan();
    }

    replan() {
        for (const director of this.getDirectors().filter(Boolean)) {
            for (const sequence of director.sequences ?? []) {
                if (sequence.stage?.navigate || sequence.stage?.navigateEach) sequence.replanCurrentLeg?.();
            }
        }
    }

    async save() {
        if (this.saving) return;
        this.saving = true;
        const snapshot = JSON.stringify(exportNavigation());
        this.settings.saveStatus = 'Saving to project…';
        try {
            const response = await fetch('/api/npc-navigation', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: snapshot,
            });
            if (!response.ok || (await response.json()).saved !== true) throw new Error('Project save unavailable');
            this.settings.saveStatus = snapshot === JSON.stringify(exportNavigation())
                ? 'Saved to project' : 'Unsaved edits';
        } catch (error) {
            this.settings.saveStatus = 'Save failed — edits remain unsaved';
            window.alert(`${error.message}. Run the project with npm run dev, then retry Save. No download was created.`);
        } finally { this.saving = false; }
    }

    load() {
        const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
        input.addEventListener('change', async () => {
            try {
                if (!input.files[0]) return;
                importNavigation(JSON.parse(await input.files[0].text()), this.getDirectors());
                this.settings.saveStatus = `Loaded ${input.files[0].name}`;
                if (this.selected) this.readSelected();
                this.replan();
            } catch (error) { window.alert(`Navigation file could not be loaded: ${error.message}`); }
        });
        input.click();
    }
}
