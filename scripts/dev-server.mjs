import http from 'node:http';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { validateNavigation } from '../src/systems/gameplay/npc-navigation.js';
import { isValidGppVideoLayout } from '../src/config/gpp-video-layout.js';
import { pathToFileURL } from 'node:url';

const MIME_TYPES = {
    '.css': 'text/css; charset=utf-8',
    '.exr': 'application/octet-stream',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.geojson': 'application/geo+json; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.mp3': 'audio/mpeg',
    '.mp4': 'video/mp4',
    '.ogg': 'audio/ogg',
    '.png': 'image/png',
};

function sendText(response, statusCode, message) {
    response.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(message);
}

function sendJson(response, statusCode, value) {
    response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(value));
}

async function readJsonBody(request, maxBytes = 5 * 1024 * 1024) {
    let size = 0;
    const chunks = [];
    for await (const chunk of request) {
        size += chunk.length;
        if (size > maxBytes) {
            const error = new Error('Request body is too large');
            error.statusCode = 413;
            throw error;
        }
        chunks.push(chunk);
    }
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        const error = new Error('Invalid JSON');
        error.statusCode = 400;
        throw error;
    }
}

function validateSceneEdit(payload, expectedKey) {
    return payload?.version === 1 &&
        typeof payload.sceneId === 'string' && payload.sceneId.length > 0 &&
        payload.sceneKey === expectedKey &&
        Array.isArray(payload.transforms) &&
        payload.roads && typeof payload.roads === 'object' &&
        (payload.rivers == null || typeof payload.rivers === 'object');
}

export function createStaticServer(rootDirectory = process.cwd()) {
    const root = path.resolve(rootDirectory);

    return http.createServer(async (request, response) => {
        try {
            const requestUrl = new URL(request.url ?? '/', 'http://localhost');
            const pathname = decodeURIComponent(requestUrl.pathname);
            if (pathname === '/api/npc-navigation') {
                if (request.method !== 'POST') return sendText(response, 405, 'Method not allowed');
                if ((request.headers.origin && new URL(request.headers.origin).host !== request.headers.host)
                    || request.headers['sec-fetch-site'] === 'cross-site'
                    || !request.headers['content-type']?.startsWith('application/json')) {
                    return sendText(response, 403, 'Same-origin JSON requests required');
                }
                const payload = await readJsonBody(request);
                try { validateNavigation(payload); }
                catch (error) { return sendText(response, 400, error.message); }
                const directory = path.join(root, 'public', 'assets', 'scene-edits');
                await mkdir(directory, { recursive: true });
                const temporary = path.join(directory, `npc-navigation-${randomUUID()}.tmp`);
                try {
                    await writeFile(temporary, JSON.stringify(payload, null, 2) + '\n', 'utf8');
                    await rename(temporary, path.join(directory, 'npc-navigation.json'));
                } finally {
                    await unlink(temporary).catch((error) => { if (error.code !== 'ENOENT') throw error; });
                }
                return sendJson(response, 200, { saved: true });
            }
            if (pathname === '/api/gpp-video-layout') {
                if (request.method !== 'POST') return sendText(response, 405, 'Method not allowed');
                if ((request.headers.origin && new URL(request.headers.origin).host !== request.headers.host)
                    || request.headers['sec-fetch-site'] === 'cross-site'
                    || !request.headers['content-type']?.startsWith('application/json')) {
                    return sendText(response, 403, 'Same-origin JSON requests required');
                }
                const payload = await readJsonBody(request, 32 * 1024);
                if (!isValidGppVideoLayout(payload)) {
                    return sendText(response, 400, 'Invalid GPP video layout');
                }
                const directory = path.join(root, 'public', 'assets', 'scene-edits');
                await mkdir(directory, { recursive: true });
                const temporary = path.join(directory, `gpp-video-layout-${randomUUID()}.tmp`);
                try {
                    await writeFile(temporary, JSON.stringify(payload, null, 2) + '\n', 'utf8');
                    await rename(temporary, path.join(directory, 'gpp-video-layout.json'));
                } finally {
                    await unlink(temporary).catch((error) => { if (error.code !== 'ENOENT') throw error; });
                }
                return sendJson(response, 200, { saved: true });
            }
            const editMatch = pathname.match(/^\/api\/scene-edits\/([a-z0-9][a-z0-9-]{0,100})$/);
            if (editMatch) {
                const key = editMatch[1];
                const editDirectory = path.join(root, 'public', 'assets', 'scene-edits');
                const editFile = path.join(editDirectory, key + '.json');

                if (request.method === 'POST') {
                    const payload = await readJsonBody(request);
                    if (!validateSceneEdit(payload, key)) {
                        sendText(response, 400, 'Invalid or mismatched scene edit payload');
                        return;
                    }
                    await mkdir(editDirectory, { recursive: true });
                    await writeFile(editFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');
                    sendJson(response, 200, { saved: true, sceneKey: key });
                    return;
                }

                if (request.method === 'DELETE') {
                    try {
                        await unlink(editFile);
                    } catch (error) {
                        if (error?.code !== 'ENOENT') throw error;
                    }
                    response.writeHead(204);
                    response.end();
                    return;
                }

                sendText(response, 405, 'Method not allowed');
                return;
            }

            const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
            let filePath = path.resolve(root, relativePath);

            if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
                sendText(response, 403, 'Forbidden');
                return;
            }

            const fileStat = await stat(filePath);
            if (fileStat.isDirectory()) filePath = path.join(filePath, 'index.html');

            const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
            response.writeHead(200, {
                'Cache-Control': 'no-store',
                'Content-Type': contentType,
            });
            createReadStream(filePath).pipe(response);
        } catch (error) {
            if (error?.statusCode) {
                sendText(response, error.statusCode, error.message);
                return;
            }
            if (error?.code === 'ENOENT') {
                sendText(response, 404, 'Not found');
                return;
            }
            console.error(error);
            sendText(response, 500, 'Server error');
        }
    });
}

async function run() {
    const port = Number(process.env.PORT ?? 4173);
    const host = process.env.HOST ?? '0.0.0.0';
    const server = createStaticServer();
    server.listen(port, host, () => {
        console.log(`Three.js farm scene: http://127.0.0.1:${port}  (LAN: http://<your-ip>:${port})`);
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    run();
}
