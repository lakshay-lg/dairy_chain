import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { createStaticServer } from './dev-server.mjs';
import { NPCNavigationEditor } from '../src/editor/npc-navigation-editor.js';
import { loadProjectNavigation, registerNavigationPoints, navigationHeading } from '../src/systems/gameplay/npc-navigation.js';

const root = await mkdtemp(path.join(os.tmpdir(), 'npc-navigation-save-'));
const server = createStaticServer(root);
const originalFetch = globalThis.fetch;
try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const file = path.join(root, 'public/assets/scene-edits/npc-navigation.json');
    const payload = { version: 1, points: { 'SavedDirector/anchors.stop': { position: [257.2, 1, -36.4], heading: 90 } } };
    const save = (body, headers = {}) => originalFetch(`${base}/api/npc-navigation`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    assert.equal((await save(payload)).status, 200);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), payload);
    assert.equal((await save({ version: 1, points: { bad: { position: [1, 2], heading: null } } })).status, 400);
    assert.equal((await save(payload, { Origin: 'https://unrelated.example' })).status, 403);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), payload, 'failed saves must preserve the layout');
    globalThis.fetch = (url, options) => originalFetch(new URL(url, `${base}/`), options);
    await loadProjectNavigation();
    class SavedDirector {}
    const stop = new THREE.Vector3();
    registerNavigationPoints(new SavedDirector(), { stop });
    assert.deepEqual(stop.toArray(), [257.2, 1, -36.4], 'project layout must apply without enabling editor mode');
    assert.equal(navigationHeading(stop, 0), Math.PI / 2);
    const editor = { settings: {} };
    await NPCNavigationEditor.prototype.save.call(editor);
    assert.equal(editor.settings.saveStatus, 'Saved to project');
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), payload, 'editor Save must write to the project API');
    console.log('Project navigation save passed: disk persistence, validation, origin protection, and automatic playback loading.');
} finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
}
