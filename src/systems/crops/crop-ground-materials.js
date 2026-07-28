import * as THREE from 'three';

const TEXTURE_SIZE = 256;

const GROUND_STYLES = Object.freeze({
    rice: Object.freeze({
        base: '#574b32',
        soil: ['#403824', '#6a5b3c', '#7b6c49', '#4c5134'],
        groove: '#30372b',
        ridge: '#756647',
        ridgeLight: '#968663',
        fleck: '#8f805d',
        spacing: 42,
        grooveWidth: 9,
        roughness: 0.72,
        tileSize: 7,
        seed: 0x52a1ce,
    }),
    wheat: Object.freeze({
        base: '#654326',
        soil: ['#432a18', '#79512c', '#8b6236', '#5b3921'],
        groove: '#352116',
        ridge: '#835b32',
        ridgeLight: '#ad824c',
        fleck: '#c2a065',
        spacing: 30,
        grooveWidth: 7,
        roughness: 0.96,
        tileSize: 6,
        seed: 0x7e4a7,
    }),
    sugarcane: Object.freeze({
        base: '#3c3224',
        soil: ['#251f18', '#4b3d2a', '#594832', '#343022'],
        groove: '#201b16',
        ridge: '#51432e',
        ridgeLight: '#706044',
        fleck: '#776849',
        spacing: 34,
        grooveWidth: 10,
        roughness: 0.86,
        tileSize: 6,
        seed: 0x5a6a2c,
    }),
});

function seededRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state += 0x6d2b79f5;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function drawSoilGrain(ctx, style, random) {
    // Broad translucent clods break up the regular row pattern at a distance.
    for (let index = 0; index < 150; index += 1) {
        const x = random() * TEXTURE_SIZE;
        const y = random() * TEXTURE_SIZE;
        ctx.globalAlpha = 0.035 + random() * 0.09;
        ctx.fillStyle = style.soil[Math.floor(random() * style.soil.length)];
        ctx.beginPath();
        ctx.ellipse(
            x,
            y,
            3 + random() * 13,
            2 + random() * 8,
            random() * Math.PI,
            0,
            Math.PI * 2,
        );
        ctx.fill();
    }

    // Small stones and granular color variation hold up when the player is
    // close to the ground.
    for (let index = 0; index < 900; index += 1) {
        const x = random() * TEXTURE_SIZE;
        const y = random() * TEXTURE_SIZE;
        const radiusX = 0.35 + random() * 1.6;
        const radiusY = 0.25 + random() * 1.1;
        ctx.globalAlpha = 0.08 + random() * 0.24;
        ctx.fillStyle = style.soil[Math.floor(random() * style.soil.length)];
        ctx.beginPath();
        ctx.ellipse(x, y, radiusX, radiusY, random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
}

function drawFurrows(ctx, style, kind) {
    for (let x = 0; x < TEXTURE_SIZE + style.spacing; x += style.spacing) {
        ctx.globalAlpha = 0.82;
        ctx.fillStyle = style.groove;
        ctx.fillRect(x, 0, style.grooveWidth, TEXTURE_SIZE);

        ctx.globalAlpha = 0.56;
        ctx.fillStyle = style.ridge;
        ctx.fillRect(x + style.grooveWidth, 0, style.spacing - style.grooveWidth, TEXTURE_SIZE);

        ctx.globalAlpha = 0.33;
        ctx.fillStyle = style.ridgeLight;
        ctx.fillRect(x + style.grooveWidth + 3, 0, 2, TEXTURE_SIZE);

        if (kind === 'rice') {
            // A cool, narrow reflection makes the low furrow read as damp
            // paddy soil without adding transparent water geometry.
            ctx.globalAlpha = 0.38;
            ctx.fillStyle = '#84978a';
            ctx.fillRect(x + 2, 0, 1.5, TEXTURE_SIZE);
        }
    }
    ctx.globalAlpha = 1;
}

function drawSurfaceDebris(ctx, style, kind, random) {
    const count = kind === 'wheat' ? 170 : 95;
    ctx.lineCap = 'round';
    for (let index = 0; index < count; index += 1) {
        const x = random() * TEXTURE_SIZE;
        const y = random() * TEXTURE_SIZE;
        const length = kind === 'wheat' ? 3 + random() * 8 : 1 + random() * 4;
        const angle = (random() - 0.5) * 0.8;
        ctx.globalAlpha = 0.18 + random() * 0.42;
        ctx.strokeStyle = style.fleck;
        ctx.lineWidth = 0.5 + random();
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.sin(angle) * length, y + Math.cos(angle) * length);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
}

export function createCropGroundTexture(kind, maxAnisotropy = 1) {
    const style = GROUND_STYLES[kind];
    if (!style) throw new Error(`Unknown crop ground style: ${kind}`);

    const canvas = document.createElement('canvas');
    canvas.width = TEXTURE_SIZE;
    canvas.height = TEXTURE_SIZE;
    const ctx = canvas.getContext('2d');
    const random = seededRandom(style.seed);

    ctx.fillStyle = style.base;
    ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    drawFurrows(ctx, style, kind);
    drawSoilGrain(ctx, style, random);
    drawSurfaceDebris(ctx, style, kind, random);

    const texture = new THREE.CanvasTexture(canvas);
    texture.name = `Runtime_${kind}_ground`;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = Math.max(1, maxAnisotropy);
    texture.userData.cropGroundType = kind;
    return texture;
}

export function applyCropGroundMaterial(planeMesh, kind, maxAnisotropy = 1) {
    const style = GROUND_STYLES[kind];
    if (!planeMesh?.isMesh || !style) return null;

    planeMesh.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3().setFromObject(planeMesh);
    const size = bounds.getSize(new THREE.Vector3());
    const texture = createCropGroundTexture(kind, maxAnisotropy);
    texture.repeat.set(
        THREE.MathUtils.clamp(size.x / style.tileSize, 4, 28),
        THREE.MathUtils.clamp(size.z / style.tileSize, 4, 28),
    );

    const previous = Array.isArray(planeMesh.material) ? planeMesh.material[0] : planeMesh.material;
    const material = new THREE.MeshStandardMaterial({
        name: `Runtime_${kind}_ground_material`,
        map: texture,
        color: 0xffffff,
        roughness: style.roughness,
        metalness: 0,
        side: previous?.side ?? THREE.FrontSide,
    });
    material.userData.cropGroundType = kind;

    planeMesh.material = material;
    planeMesh.receiveShadow = true;
    planeMesh.userData.cropGroundType = kind;
    return material;
}
