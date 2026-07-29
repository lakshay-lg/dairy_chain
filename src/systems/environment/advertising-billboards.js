import * as THREE from 'three';

export const BILLBOARD_SAMPLE_PRESETS = Object.freeze({
    landscape: Object.freeze({
        label: 'Landscape 1920×1080',
        width: 1920,
        height: 1080,
    }),
    square: Object.freeze({
        label: 'Square 1200×1200',
        width: 1200,
        height: 1200,
    }),
    portrait: Object.freeze({
        label: 'Portrait 1080×1920',
        width: 1080,
        height: 1920,
    }),
    ultrawide: Object.freeze({
        label: 'Ultra-wide 2560×720',
        width: 2560,
        height: 720,
    }),
});

export const BILLBOARD_SAMPLE_OPTIONS = Object.freeze(
    Object.fromEntries(
        Object.entries(BILLBOARD_SAMPLE_PRESETS)
            .map(([id, preset]) => [preset.label, id]),
    ),
);

const SAMPLE_ORDER = Object.freeze(Object.keys(BILLBOARD_SAMPLE_PRESETS));

/**
 * The three factory placements are local to their authored yard markers.
 * A PlaneGeometry faces local +Z, which is also the exterior gate-facing
 * direction in all three facility asset contracts.
 */
export const BILLBOARD_DEFINITIONS = Object.freeze([
    Object.freeze({
        id: 'coldStorage',
        label: 'Cold Storage',
        anchorName: 'COLD_STATIC_SITE_01_COLD_MAT_ConcreteYard',
        position: Object.freeze([0, 0.12, 23.5]),
        rotationY: 0,
        defaultSample: 'landscape',
        accent: '#40c4ff',
    }),
    Object.freeze({
        id: 'mcc',
        label: 'MCC',
        anchorName: 'MCC_STATIC_SITE_05_MCC_MAT_WashableYard',
        position: Object.freeze([-6.5, 0.11, 16.5]),
        rotationY: 0,
        defaultSample: 'square',
        accent: '#ffca28',
    }),
    Object.freeze({
        id: 'mpp',
        label: 'MPP',
        anchorName: 'MPP_STATIC_SITE_05_MPP_MAT_YardConcrete',
        position: Object.freeze([3, 0.11, 31.5]),
        rotationY: 0,
        defaultSample: 'portrait',
        accent: '#8bd450',
    }),
    Object.freeze({
        id: 'city',
        label: 'City',
        position: Object.freeze([-105, 0.55, -237]),
        rotationY: 0,
        defaultSample: 'ultrawide',
        accent: '#ff6f91',
    }),
]);

function markRuntimeObject(object) {
    object.userData.sceneEditorOwned = true;
    object.userData.ignoreEditorSelection = true;
    object.userData.ignoreCollision = true;
}

function fitPhysicalPanel(width, height, {
    targetArea = 36,
    maxWidth = 12,
    maxHeight = 7,
} = {}) {
    const aspect = Math.max(0.01, Number(width) / Math.max(1, Number(height)));
    let panelHeight = Math.sqrt(targetArea / aspect);
    let panelWidth = panelHeight * aspect;
    const scale = Math.min(1, maxWidth / panelWidth, maxHeight / panelHeight);
    panelWidth *= scale;
    panelHeight *= scale;
    return {
        aspect,
        width: panelWidth,
        height: panelHeight,
    };
}

function configureColorTexture(texture, anisotropy = 1, mipmaps = true) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = mipmaps
        ? THREE.LinearMipmapLinearFilter
        : THREE.LinearFilter;
    texture.generateMipmaps = mipmaps;
    texture.anisotropy = Math.max(1, anisotropy);
    texture.needsUpdate = true;
    return texture;
}

function createSampleTexture({
    preset,
    label,
    accent,
    maxTextureSize,
    anisotropy,
}) {
    const uploadScale = Math.min(
        1,
        maxTextureSize / preset.width,
        maxTextureSize / preset.height,
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(preset.width * uploadScale));
    canvas.height = Math.max(1, Math.round(preset.height * uploadScale));
    const context = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const shortest = Math.min(width, height);

    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#102a43');
    gradient.addColorStop(0.55, accent);
    gradient.addColorStop(1, '#f6f7eb');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);

    context.globalAlpha = 0.18;
    context.fillStyle = '#ffffff';
    const stripe = Math.max(8, Math.round(shortest * 0.08));
    for (let x = -height; x < width + height; x += stripe * 2) {
        context.save();
        context.translate(x, 0);
        context.rotate(-Math.PI / 6);
        context.fillRect(0, -height, stripe, height * 3);
        context.restore();
    }
    context.globalAlpha = 1;

    const padding = shortest * 0.09;
    context.fillStyle = 'rgba(8, 22, 35, 0.82)';
    context.fillRect(padding, padding, width - padding * 2, height - padding * 2);

    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#ffffff';
    context.font = `800 ${Math.max(24, shortest * 0.13)}px system-ui, sans-serif`;
    context.fillText(label.toUpperCase(), width / 2, height * 0.4);

    context.fillStyle = accent;
    context.font = `700 ${Math.max(18, shortest * 0.065)}px system-ui, sans-serif`;
    context.fillText('FRESH FROM FARM TO FAMILY', width / 2, height * 0.56);

    context.fillStyle = 'rgba(255,255,255,0.82)';
    context.font = `500 ${Math.max(14, shortest * 0.045)}px ui-monospace, monospace`;
    context.fillText(
        `SOURCE ${preset.width} × ${preset.height}`,
        width / 2,
        height * 0.72,
    );

    return {
        texture: configureColorTexture(
            new THREE.CanvasTexture(canvas),
            anisotropy,
            true,
        ),
        uploadWidth: width,
        uploadHeight: height,
    };
}

function textureFromImage(image, maxTextureSize, anisotropy) {
    const width = image.naturalWidth || image.width || 1;
    const height = image.naturalHeight || image.height || 1;
    const uploadScale = Math.min(
        1,
        maxTextureSize / width,
        maxTextureSize / height,
    );

    if (uploadScale >= 1) {
        return {
            texture: configureColorTexture(
                new THREE.Texture(image),
                anisotropy,
                true,
            ),
            width,
            height,
            uploadWidth: width,
            uploadHeight: height,
        };
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * uploadScale));
    canvas.height = Math.max(1, Math.round(height * uploadScale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return {
        texture: configureColorTexture(
            new THREE.CanvasTexture(canvas),
            anisotropy,
            true,
        ),
        width,
        height,
        uploadWidth: canvas.width,
        uploadHeight: canvas.height,
    };
}

class DynamicAdvertisingBillboard {
    constructor({
        definition,
        geometries,
        maxTextureSize,
        anisotropy,
        onChange,
    }) {
        this.definition = definition;
        this.maxTextureSize = maxTextureSize;
        this.anisotropy = anisotropy;
        this.onChange = onChange;
        this.mediaGeneration = 0;
        this.mediaTexture = null;
        this.mediaElement = null;
        this.resumeVideoWhenVisible = false;
        this.state = {
            id: definition.id,
            label: definition.label,
            visible: true,
            kind: 'sample',
            source: definition.defaultSample,
            sourceWidth: 1,
            sourceHeight: 1,
            uploadWidth: 1,
            uploadHeight: 1,
            aspect: 1,
            panelWidth: 1,
            panelHeight: 1,
            videoPlaying: false,
        };

        this.group = new THREE.Group();
        this.group.name = `AD_BILLBOARD_${definition.id.toUpperCase()}`;
        this.group.position.fromArray(definition.position);
        this.group.rotation.y = definition.rotationY;
        markRuntimeObject(this.group);

        this.panelGroup = new THREE.Group();
        this.panelGroup.name = `${this.group.name}_PANEL`;
        this.group.add(this.panelGroup);

        this.frameMaterial = new THREE.MeshStandardMaterial({
            color: 0x263746,
            roughness: 0.72,
            metalness: 0.28,
        });
        this.backMaterial = new THREE.MeshStandardMaterial({
            color: 0x111a22,
            roughness: 0.82,
            metalness: 0.18,
        });
        this.mediaMaterial = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            toneMapped: false,
            side: THREE.FrontSide,
        });
        this.mediaMaterial.userData.disableCelShading = true;

        this.backing = new THREE.Mesh(geometries.box, this.backMaterial);
        this.screen = new THREE.Mesh(geometries.plane, this.mediaMaterial);
        this.screen.name = `${this.group.name}_MEDIA`;
        this.screen.renderOrder = 2;
        this.screen.castShadow = false;
        this.screen.receiveShadow = false;
        this.panelGroup.add(this.backing, this.screen);

        this.frame = Array.from({ length: 4 }, (_, index) => {
            const member = new THREE.Mesh(geometries.box, this.frameMaterial);
            member.name = `${this.group.name}_FRAME_${index}`;
            this.panelGroup.add(member);
            return member;
        });
        this.posts = Array.from({ length: 2 }, (_, index) => {
            const post = new THREE.Mesh(geometries.box, this.frameMaterial);
            post.name = `${this.group.name}_POST_${index}`;
            this.group.add(post);
            return post;
        });
        this.feet = Array.from({ length: 2 }, (_, index) => {
            const foot = new THREE.Mesh(geometries.box, this.backMaterial);
            foot.name = `${this.group.name}_FOOT_${index}`;
            this.group.add(foot);
            return foot;
        });

        this.group.traverse((object) => {
            markRuntimeObject(object);
            if (!object.isMesh || object === this.screen) return;
            object.castShadow = true;
            object.receiveShadow = true;
        });
    }

    notify() {
        this.onChange?.(this.definition.id, this.getState());
    }

    releaseMedia() {
        this.mediaTexture?.dispose();
        this.mediaTexture = null;
        if (this.mediaElement?.pause) {
            this.mediaElement.pause();
            this.mediaElement.removeAttribute('src');
            this.mediaElement.load();
        }
        this.mediaElement = null;
        this.resumeVideoWhenVisible = false;
        this.mediaMaterial.map = null;
        this.mediaMaterial.needsUpdate = true;
    }

    applyMedia({
        texture,
        element = null,
        kind,
        source,
        width,
        height,
        uploadWidth = width,
        uploadHeight = height,
        videoPlaying = false,
        resumeVideoWhenVisible = false,
    }) {
        this.releaseMedia();
        this.mediaTexture = texture;
        this.mediaElement = element;
        this.resumeVideoWhenVisible = resumeVideoWhenVisible;
        this.mediaMaterial.map = texture;
        this.mediaMaterial.needsUpdate = true;
        this.resizeToMedia(width, height);
        Object.assign(this.state, {
            kind,
            source,
            sourceWidth: width,
            sourceHeight: height,
            uploadWidth,
            uploadHeight,
            videoPlaying,
        });
        this.notify();
    }

    resizeToMedia(width, height) {
        const panel = fitPhysicalPanel(width, height);
        const border = THREE.MathUtils.clamp(
            Math.min(panel.width, panel.height) * 0.045,
            0.12,
            0.28,
        );
        const clearance = 2.15;
        const panelDepth = 0.18;
        const panelCenterY = clearance + panel.height * 0.5;
        const postHeight = clearance + Math.min(0.7, panel.height * 0.16);
        const dualPosts = panel.width >= 3.2;
        const postOffset = dualPosts ? panel.width * 0.32 : 0;

        this.panelGroup.position.y = panelCenterY;
        this.backing.scale.set(
            panel.width + border * 2,
            panel.height + border * 2,
            panelDepth,
        );
        this.screen.position.z = panelDepth * 0.5 + 0.012;
        this.screen.scale.set(panel.width, panel.height, 1);

        const [top, bottom, left, right] = this.frame;
        top.position.set(0, panel.height * 0.5 + border * 0.5, panelDepth * 0.58);
        bottom.position.set(0, -panel.height * 0.5 - border * 0.5, panelDepth * 0.58);
        top.scale.set(panel.width + border * 2, border, panelDepth * 1.2);
        bottom.scale.copy(top.scale);
        left.position.set(-panel.width * 0.5 - border * 0.5, 0, panelDepth * 0.58);
        right.position.set(panel.width * 0.5 + border * 0.5, 0, panelDepth * 0.58);
        left.scale.set(border, panel.height, panelDepth * 1.2);
        right.scale.copy(left.scale);

        this.posts[0].visible = true;
        this.posts[1].visible = dualPosts;
        this.posts[0].position.set(dualPosts ? -postOffset : 0, postHeight * 0.5, -0.08);
        this.posts[1].position.set(postOffset, postHeight * 0.5, -0.08);
        for (const post of this.posts) post.scale.set(0.22, postHeight, 0.22);

        this.feet[0].visible = true;
        this.feet[1].visible = dualPosts;
        this.feet[0].position.set(dualPosts ? -postOffset : 0, 0.1, -0.08);
        this.feet[1].position.set(postOffset, 0.1, -0.08);
        for (const foot of this.feet) foot.scale.set(0.62, 0.2, 0.62);

        Object.assign(this.state, {
            aspect: panel.aspect,
            panelWidth: panel.width,
            panelHeight: panel.height,
        });
    }

    setVisible(visible) {
        this.state.visible = Boolean(visible);
        this.group.visible = this.state.visible;
        if (this.state.kind === 'video' && this.mediaElement) {
            if (!this.state.visible) {
                this.mediaElement.pause();
                this.state.videoPlaying = false;
            } else if (this.resumeVideoWhenVisible) {
                const video = this.mediaElement;
                void video.play()
                    .then(() => {
                        if (
                            this.mediaElement === video &&
                            this.state.kind === 'video' &&
                            this.state.visible
                        ) {
                            this.state.videoPlaying = true;
                            this.notify();
                        }
                    })
                    .catch((error) => {
                        console.warn(
                            `[billboards] autoplay blocked for ${this.definition.id}`,
                            error,
                        );
                    });
            }
        }
        this.notify();
        return this.getState();
    }

    setTextureSizeCap(maxTextureSize) {
        const resolved = Math.max(256, Number(maxTextureSize) || 2048);
        if (resolved === this.maxTextureSize) return this.getState();
        this.maxTextureSize = resolved;
        if (this.state.kind === 'sample') return this.setSample(this.state.source);
        return this.getState();
    }

    setSample(presetId) {
        const resolvedId = BILLBOARD_SAMPLE_PRESETS[presetId]
            ? presetId
            : 'landscape';
        const preset = BILLBOARD_SAMPLE_PRESETS[resolvedId];
        this.mediaGeneration += 1;
        const sample = createSampleTexture({
            preset,
            label: this.definition.label,
            accent: this.definition.accent,
            maxTextureSize: this.maxTextureSize,
            anisotropy: this.anisotropy,
        });
        this.applyMedia({
            texture: sample.texture,
            kind: 'sample',
            source: resolvedId,
            width: preset.width,
            height: preset.height,
            uploadWidth: sample.uploadWidth,
            uploadHeight: sample.uploadHeight,
        });
        return this.getState();
    }

    cycleSample() {
        const current = SAMPLE_ORDER.indexOf(this.state.source);
        const next = SAMPLE_ORDER[(current + 1 + SAMPLE_ORDER.length) % SAMPLE_ORDER.length];
        return this.setSample(next);
    }

    async setImage(url) {
        if (!url) throw new Error('An image URL is required.');
        const generation = ++this.mediaGeneration;
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.decoding = 'async';
        image.src = url;
        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(
                new Error(`Unable to load billboard image: ${url}`),
            );
        });
        if (generation !== this.mediaGeneration) return this.getState();

        const media = textureFromImage(
            image,
            this.maxTextureSize,
            this.anisotropy,
        );
        this.applyMedia({
            texture: media.texture,
            kind: 'image',
            source: url,
            width: media.width,
            height: media.height,
            uploadWidth: media.uploadWidth,
            uploadHeight: media.uploadHeight,
        });
        return this.getState();
    }

    async setVideo(url, {
        muted = true,
        loop = true,
        autoplay = true,
    } = {}) {
        if (!url) throw new Error('A video URL is required.');
        const generation = ++this.mediaGeneration;
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.preload = 'metadata';
        video.playsInline = true;
        video.muted = muted;
        video.loop = loop;
        video.src = url;
        await new Promise((resolve, reject) => {
            video.onloadedmetadata = resolve;
            video.onerror = () => reject(
                new Error(`Unable to load billboard video: ${url}`),
            );
            video.load();
        });
        if (generation !== this.mediaGeneration) {
            video.removeAttribute('src');
            video.load();
            return this.getState();
        }

        const texture = configureColorTexture(
            new THREE.VideoTexture(video),
            1,
            false,
        );
        this.applyMedia({
            texture,
            element: video,
            kind: 'video',
            source: url,
            width: video.videoWidth || 1,
            height: video.videoHeight || 1,
            uploadWidth: video.videoWidth || 1,
            uploadHeight: video.videoHeight || 1,
            videoPlaying: false,
            resumeVideoWhenVisible: autoplay,
        });

        if (autoplay && this.state.visible) {
            try {
                await video.play();
                if (
                    generation === this.mediaGeneration &&
                    this.mediaElement === video
                ) {
                    this.state.videoPlaying = true;
                }
            } catch (error) {
                console.warn(
                    `[billboards] autoplay blocked for ${this.definition.id}`,
                    error,
                );
            }
            if (generation === this.mediaGeneration) this.notify();
        }
        return this.getState();
    }

    getState() {
        return { ...this.state };
    }

    dispose() {
        this.mediaGeneration += 1;
        this.releaseMedia();
        this.group.removeFromParent();
        this.frameMaterial.dispose();
        this.backMaterial.dispose();
        this.mediaMaterial.dispose();
    }
}

export class AdvertisingBillboardSystem {
    constructor({
        root,
        renderer,
        initialState = {},
        maxAnisotropy = 1,
        textureSizeCap = 2048,
        onChange = null,
    }) {
        this.root = root;
        this.renderer = renderer;
        this.onChange = onChange;
        this.billboards = new Map();
        this.geometries = {
            plane: new THREE.PlaneGeometry(1, 1),
            box: new THREE.BoxGeometry(1, 1, 1),
        };
        this.maxTextureSize = Math.max(
            256,
            Math.min(
                textureSizeCap,
                renderer.capabilities.maxTextureSize || textureSizeCap,
            ),
        );
        this.maxAnisotropy = Math.max(1, maxAnisotropy);

        for (const definition of BILLBOARD_DEFINITIONS) {
            const parent = definition.anchorName
                ? root.getObjectByName(definition.anchorName)
                : root;
            if (!parent) {
                console.warn(
                    `[billboards] placement anchor not found: ${definition.anchorName}`,
                );
                continue;
            }

            const billboard = new DynamicAdvertisingBillboard({
                definition,
                geometries: this.geometries,
                maxTextureSize: this.maxTextureSize,
                anisotropy: this.maxAnisotropy,
                onChange: (id, state) => this.onChange?.(id, state),
            });
            parent.add(billboard.group);
            this.billboards.set(definition.id, billboard);
            const state = initialState[definition.id] ?? {};
            billboard.setSample(state.sample ?? definition.defaultSample);
            billboard.setVisible(state.enabled ?? true);
        }
    }

    requireBillboard(id) {
        const billboard = this.billboards.get(id);
        if (!billboard) throw new Error(`Unknown billboard: ${id}`);
        return billboard;
    }

    setVisible(id, visible) {
        return this.requireBillboard(id).setVisible(visible);
    }

    setTextureSizeCap(maxTextureSize) {
        this.maxTextureSize = Math.max(
            256,
            Math.min(
                Number(maxTextureSize) || 2048,
                this.renderer.capabilities.maxTextureSize || 2048,
            ),
        );
        for (const billboard of this.billboards.values()) {
            billboard.setTextureSizeCap(this.maxTextureSize);
        }
        return this.getState();
    }

    setSample(id, presetId) {
        return this.requireBillboard(id).setSample(presetId);
    }

    cycleSample(id) {
        return this.requireBillboard(id).cycleSample();
    }

    setImage(id, url) {
        return this.requireBillboard(id).setImage(url);
    }

    setVideo(id, url, options) {
        return this.requireBillboard(id).setVideo(url, options);
    }

    getState(id = null) {
        if (id) return this.billboards.get(id)?.getState() ?? null;
        return Object.fromEntries(
            [...this.billboards].map(([billboardId, billboard]) => [
                billboardId,
                billboard.getState(),
            ]),
        );
    }

    dispose() {
        for (const billboard of this.billboards.values()) billboard.dispose();
        this.billboards.clear();
        this.geometries.plane.dispose();
        this.geometries.box.dispose();
    }
}
