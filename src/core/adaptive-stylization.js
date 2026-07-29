import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const CelOutlineShader = {
    name: 'CelOutlineShader',
    uniforms: {
        tDiffuse: { value: null },
        resolution: { value: new THREE.Vector2(1, 1) },
        outlineColor: { value: new THREE.Color(0x101820) },
        strength: { value: 0.72 },
        threshold: { value: 0.08 },
    },
    vertexShader: /* glsl */`
        varying vec2 vUv;

        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse;
        uniform vec2 resolution;
        uniform vec3 outlineColor;
        uniform float strength;
        uniform float threshold;
        varying vec2 vUv;

        float luminance(vec3 color) {
            return dot(color, vec3(0.2126, 0.7152, 0.0722));
        }

        void main() {
            vec2 texel = 1.0 / max(resolution, vec2(1.0));
            vec4 center = texture2D(tDiffuse, vUv);
            float left = luminance(texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb);
            float right = luminance(texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb);
            float down = luminance(texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb);
            float up = luminance(texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb);
            float edge = length(vec2(right - left, up - down));
            edge = smoothstep(threshold, threshold * 2.5, edge) * strength;
            gl_FragColor = vec4(mix(center.rgb, outlineColor, edge), center.a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
        }
    `,
};

function supportsMaterialCelShading(material) {
    if (!material || material.visible === false || material.userData?.disableCelShading) {
        return false;
    }
    return material.isMeshStandardMaterial ||
        material.isMeshPhysicalMaterial ||
        material.isMeshLambertMaterial ||
        material.isMeshPhongMaterial ||
        material.isMeshToonMaterial;
}

/**
 * Device-adaptive cel shading and optional screen-space outlines.
 *
 * Cel bands are injected into existing lit materials instead of replacing
 * them, preserving GLTF textures, transparency, skinning, and custom vertex
 * animation hooks. Outlines are a separate full-screen pass and can therefore
 * stay disabled on bandwidth-constrained devices.
 */
export class AdaptiveStylization {
    constructor({ renderer, scene }) {
        this.renderer = renderer;
        this.scene = scene;
        this.materialRecords = new WeakMap();
        this.width = 1;
        this.height = 1;
        this.pixelRatio = 1;
        this.settings = {
            celBands: 0,
            celStrength: 0,
            abetoEnabled: false,
            abetoStrength: 0.86,
            outlines: false,
            outlineStrength: 0.72,
            outlineThreshold: 0.08,
            outlineResolutionScale: 1,
        };

        this.renderPass = null;
        this.outlinePass = null;
        this.composer = null;
    }

    ensureComposer() {
        if (this.composer) return;
        this.renderPass = new RenderPass(this.scene, null);
        this.outlinePass = new ShaderPass(CelOutlineShader);
        this.composer = new EffectComposer(this.renderer);
        this.composer.addPass(this.renderPass);
        this.composer.addPass(this.outlinePass);
    }

    disposeComposer() {
        if (!this.composer) return;
        this.composer.dispose();
        this.outlinePass?.material.dispose();
        this.composer = null;
        this.renderPass = null;
        this.outlinePass = null;
    }

    patchMaterial(material) {
        if (!supportsMaterialCelShading(material)) return null;
        const existing = this.materialRecords.get(material);
        if (existing) return existing;

        const record = {
            bands: this.settings.celBands,
            strength: this.settings.celStrength,
            abetoEnabled: this.settings.abetoEnabled,
            abetoStrength: this.settings.abetoStrength,
            shaders: new Set(),
        };
        const previousOnBeforeCompile = material.onBeforeCompile;
        const previousProgramCacheKey = material.customProgramCacheKey;
        const previousProgramKey = previousProgramCacheKey.call(material);
        const previousCompileSource = previousOnBeforeCompile.toString();

        material.onBeforeCompile = (shader, renderer) => {
            previousOnBeforeCompile.call(material, shader, renderer);
            record.shaders.add(shader);
            shader.uniforms.uAdaptiveCelBands = { value: record.bands };
            shader.uniforms.uAdaptiveCelStrength = { value: record.strength };
            shader.uniforms.uAdaptiveAbetoEnabled = {
                value: record.abetoEnabled ? 1 : 0,
            };
            shader.uniforms.uAdaptiveAbetoStrength = {
                value: record.abetoStrength,
            };
            const marker = '#include <opaque_fragment>';
            if (!shader.fragmentShader.includes(marker)) return;
            shader.fragmentShader = /* glsl */`
                uniform float uAdaptiveCelBands;
                uniform float uAdaptiveCelStrength;
                uniform float uAdaptiveAbetoEnabled;
                uniform float uAdaptiveAbetoStrength;

                vec3 adaptiveAbetoRgbToHsv(vec3 color) {
                    vec4 k = vec4(0.0, -0.3333333333, 0.6666666667, -1.0);
                    vec4 p = mix(
                        vec4(color.bg, k.wz),
                        vec4(color.gb, k.xy),
                        step(color.b, color.g)
                    );
                    vec4 q = mix(
                        vec4(p.xyw, color.r),
                        vec4(color.r, p.yzx),
                        step(p.x, color.r)
                    );
                    float delta = q.x - min(q.w, q.y);
                    return vec3(
                        abs(q.z + (q.w - q.y) / (6.0 * delta + 1e-10)),
                        delta / (q.x + 1e-10),
                        q.x
                    );
                }

                vec3 adaptiveAbetoHsvToRgb(vec3 color) {
                    vec3 rgb = clamp(
                        abs(mod(color.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0,
                        0.0,
                        1.0
                    );
                    return color.z * mix(vec3(1.0), rgb, color.y);
                }

                ${shader.fragmentShader}
            `.replace(marker, /* glsl */`
                if (uAdaptiveAbetoEnabled > 0.5) {
                    // Messenger/Abeto-inspired alternative: use the direct
                    // diffuse contribution (which already includes real-time
                    // shadows) to choose one softened light/shadow cut.
                    vec3 adaptiveAbetoBase =
                        max(diffuseColor.rgb, vec3(0.0));
                    vec3 adaptiveAbetoShadowHsv =
                        adaptiveAbetoRgbToHsv(adaptiveAbetoBase);
                    adaptiveAbetoShadowHsv.x =
                        fract(adaptiveAbetoShadowHsv.x + 0.98);
                    adaptiveAbetoShadowHsv.y =
                        min(1.0, adaptiveAbetoShadowHsv.y * 1.04 + 0.01);
                    adaptiveAbetoShadowHsv.z *= 0.5;
                    vec3 adaptiveAbetoShadow =
                        adaptiveAbetoHsvToRgb(adaptiveAbetoShadowHsv);

                    float adaptiveAbetoBaseLuma = max(
                        dot(
                            adaptiveAbetoBase,
                            vec3(0.2126, 0.7152, 0.0722)
                        ),
                        0.08
                    );
                    float adaptiveAbetoDirectLuma = dot(
                        reflectedLight.directDiffuse,
                        vec3(0.2126, 0.7152, 0.0722)
                    );
                    float adaptiveAbetoLight =
                        adaptiveAbetoDirectLuma / adaptiveAbetoBaseLuma;
                    float adaptiveAbetoCut = smoothstep(
                        0.18,
                        0.38,
                        adaptiveAbetoLight
                    );
                    vec3 adaptiveAbetoLit = mix(
                        adaptiveAbetoBase,
                        outgoingLight,
                        0.35
                    );
                    float adaptiveAbetoSpecular = smoothstep(
                        0.01,
                        0.03,
                        dot(
                            reflectedLight.directSpecular,
                            vec3(0.2126, 0.7152, 0.0722)
                        )
                    ) * 0.055;
                    vec3 adaptiveAbetoColor = mix(
                        adaptiveAbetoShadow,
                        adaptiveAbetoLit,
                        adaptiveAbetoCut
                    ) + vec3(adaptiveAbetoSpecular);
                    outgoingLight = mix(
                        outgoingLight,
                        adaptiveAbetoColor,
                        clamp(uAdaptiveAbetoStrength, 0.0, 1.0)
                    );
                } else if (uAdaptiveCelBands > 1.5) {
                    float adaptiveCelLuma = clamp(
                        dot(
                            outgoingLight,
                            vec3(0.2126, 0.7152, 0.0722)
                        ),
                        0.0,
                        1.0
                    );
                    float adaptiveCelBands =
                        max(uAdaptiveCelBands, 1.0);
                    float adaptiveCelLevel = floor(
                        adaptiveCelLuma * adaptiveCelBands + 0.5
                    ) / adaptiveCelBands;
                    vec3 adaptiveCelColor = outgoingLight * (
                        adaptiveCelLevel /
                            max(adaptiveCelLuma, 0.0001)
                    );
                    outgoingLight = mix(
                        outgoingLight,
                        adaptiveCelColor,
                        uAdaptiveCelStrength
                    );
                }
                ${marker}
            `);
        };
        material.customProgramCacheKey = () =>
            `${previousProgramKey}:${previousCompileSource}:adaptive-cel-v2`;
        material.needsUpdate = true;
        this.materialRecords.set(material, record);
        return record;
    }

    refresh(root = this.scene) {
        root?.traverse((object) => {
            if (!object.isMesh || !object.material) return;
            const materials = Array.isArray(object.material)
                ? object.material
                : [object.material];
            for (const material of materials) {
                let record = this.materialRecords.get(material);
                if (
                    !record &&
                    (this.settings.celBands > 0 || this.settings.abetoEnabled)
                ) {
                    record = this.patchMaterial(material);
                }
                if (!record) continue;
                record.bands = this.settings.celBands;
                record.strength = this.settings.celStrength;
                record.abetoEnabled = this.settings.abetoEnabled;
                record.abetoStrength = this.settings.abetoStrength;
                for (const shader of record.shaders) {
                    shader.uniforms.uAdaptiveCelBands.value = record.bands;
                    shader.uniforms.uAdaptiveCelStrength.value = record.strength;
                    shader.uniforms.uAdaptiveAbetoEnabled.value =
                        record.abetoEnabled ? 1 : 0;
                    shader.uniforms.uAdaptiveAbetoStrength.value =
                        record.abetoStrength;
                }
            }
        });
    }

    setQuality(settings = {}) {
        Object.assign(this.settings, settings);
        if (this.settings.outlines) this.ensureComposer();
        else this.disposeComposer();
        if (this.outlinePass) {
            this.outlinePass.uniforms.strength.value = this.settings.outlineStrength;
            this.outlinePass.uniforms.threshold.value = this.settings.outlineThreshold;
        }
        this.refresh(this.scene);
        this.resize(this.width, this.height, this.pixelRatio);
    }

    resize(width, height, pixelRatio = this.renderer.getPixelRatio()) {
        this.width = Math.max(1, Number(width) || 1);
        this.height = Math.max(1, Number(height) || 1);
        this.pixelRatio = Math.max(0.25, Number(pixelRatio) || 1);
        const postScale = THREE.MathUtils.clamp(
            Number(this.settings.outlineResolutionScale) || 1,
            0.4,
            1,
        );
        if (!this.composer || !this.outlinePass) return;
        const composerRatio = this.pixelRatio * postScale;
        this.composer.setPixelRatio(composerRatio);
        this.composer.setSize(this.width, this.height);
        this.outlinePass.uniforms.resolution.value.set(
            Math.max(1, Math.round(this.width * composerRatio)),
            Math.max(1, Math.round(this.height * composerRatio)),
        );
    }

    render(scene, camera) {
        if (!this.settings.outlines) {
            this.renderer.render(scene, camera);
            return;
        }
        this.ensureComposer();
        this.renderPass.scene = scene;
        this.renderPass.camera = camera;
        this.composer.render();
    }

    getState() {
        return { ...this.settings };
    }

    dispose() {
        this.disposeComposer();
    }
}
