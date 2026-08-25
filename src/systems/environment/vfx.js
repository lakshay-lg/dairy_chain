import * as THREE from 'three';

// --------------------------------------------------------
// 1. Fireflies
// --------------------------------------------------------
export class Fireflies {
    constructor(scene, count = 200, areaSize = 300) {
        this.scene = scene;
        const positions = new Float32Array(count * 3);
        const phases = new Float32Array(count); // For random blinking

        for (let i = 0; i < count; i++) {
            positions[i * 3] = (Math.random() - 0.5) * areaSize;
            positions[i * 3 + 1] = Math.random() * 5 + 0.5; // Hover above ground
            positions[i * 3 + 2] = (Math.random() - 0.5) * areaSize;
            phases[i] = Math.random() * Math.PI * 2;
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

        // Add index attribute to easily filter out points based on uCount
        const indices = new Float32Array(count);
        for (let i = 0; i < count; i++) indices[i] = i;
        geometry.setAttribute('aIndex', new THREE.BufferAttribute(indices, 1));

        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0 },
                uTimeOfDay: { value: 12 },
                uColor: { value: new THREE.Color(0xd4ff00) }, // Yellow-green
                uOpacity: { value: 0.0 },
                uCount: { value: count },
                uIntensity: { value: 0.5 }
            },
            vertexShader: `
                uniform float uTime;
                uniform float uCount;
                attribute float aPhase;
                attribute float aIndex;
                varying float vAlpha;
                void main() {
                    if (aIndex >= uCount) {
                        gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // Move out of view
                        return;
                    }
                    vec3 pos = position;
                    // Wander slowly
                    pos.x += sin(uTime * 0.5 + aPhase) * 1.5;
                    pos.y += sin(uTime * 0.8 + aPhase * 2.0) * 0.5;
                    pos.z += cos(uTime * 0.6 + aPhase) * 1.5;
                    
                    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
                    // Size attenuation
                    gl_PointSize = 500.0 / -mvPosition.z;
                    gl_Position = projectionMatrix * mvPosition;
                    
                    // Blinking
                    vAlpha = (sin(uTime * 2.0 + aPhase) * 0.5 + 0.5) * 0.8 + 0.2;
                }
            `,
            fragmentShader: `
                uniform vec3 uColor;
                uniform float uOpacity;
                uniform float uIntensity;
                varying float vAlpha;
                void main() {
                    // Soft circle
                    vec2 uv = gl_PointCoord - 0.5;
                    float dist = length(uv);
                    if (dist > 0.5) discard;
                    
                    float softEdge = 1.0 - (dist * 2.0);
                    // Core is brighter (closer to white)
                    vec3 finalCol = mix(uColor, vec3(1.0), softEdge * softEdge);
                    
                    gl_FragColor = vec4(finalCol, softEdge * vAlpha * uOpacity * uIntensity);
                }
            `,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        });

        this.mesh = new THREE.Points(geometry, this.material);
        this.scene.add(this.mesh);
    }

    update(time, timeOfDay) {
        this.material.uniforms.uTime.value = time;
        // Fade in at Dusk (18-20) and out at Dawn (5-7)
        let targetOpacity = 0.0;
        if (timeOfDay > 19 || timeOfDay < 5) targetOpacity = 1.0;
        else if (timeOfDay >= 18 && timeOfDay <= 19) targetOpacity = timeOfDay - 18;
        else if (timeOfDay >= 5 && timeOfDay <= 6) targetOpacity = 1.0 - (timeOfDay - 5);

        // Smoothly interpolate opacity
        this.material.uniforms.uOpacity.value += (targetOpacity - this.material.uniforms.uOpacity.value) * 0.05;
    }
}

// --------------------------------------------------------
// 2. Dandelion Seeds (Blowing in Wind)
// --------------------------------------------------------
export class Dandelions {
    constructor(scene, count = 150, areaSize = 300) {
        this.scene = scene;
        this.areaSize = areaSize;
        const positions = new Float32Array(count * 3);
        const randoms = new Float32Array(count);

        for (let i = 0; i < count; i++) {
            positions[i * 3] = (Math.random() - 0.5) * areaSize;
            positions[i * 3 + 1] = Math.random() * 15 + 1.0; // Random height
            positions[i * 3 + 2] = (Math.random() - 0.5) * areaSize;
            randoms[i] = Math.random();
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 1));

        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0 },
                uWind: { value: new THREE.Vector2(0, 0) },
                uAreaSize: { value: areaSize },
                uOpacity: { value: 0 }
            },
            vertexShader: `
                uniform float uTime;
                uniform vec2 uWind;
                uniform float uAreaSize;
                attribute float aRandom;
                
                void main() {
                    vec3 pos = position;
                    // Apply wind and wandering
                    pos.x += uWind.x * uTime * (0.5 + aRandom) + sin(uTime + aRandom * 10.0);
                    pos.z += uWind.y * uTime * (0.5 + aRandom) + cos(uTime + aRandom * 10.0);
                    pos.y += sin(uTime * 0.5 + aRandom * 20.0) * 2.0;

                    // Wrap around borders
                    float halfArea = uAreaSize * 0.5;
                    pos.x = mod(pos.x + halfArea, uAreaSize) - halfArea;
                    pos.z = mod(pos.z + halfArea, uAreaSize) - halfArea;
                    
                    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
                    gl_PointSize = 950.0 / -mvPosition.z;
                    gl_Position = projectionMatrix * mvPosition;
                }
            `,
            fragmentShader: `
                uniform float uOpacity;
                void main() {
                    vec2 uv = gl_PointCoord - 0.5;
                    float dist = length(uv);
                    if (dist > 0.5) discard;
                    
                    // Simple white seed with soft edges
                    float alpha = (1.0 - (dist * 2.0)) * 0.6;
                    gl_FragColor = vec4(1.0, 1.0, 1.0, alpha * uOpacity);
                }
            `,
            transparent: true,
            depthWrite: false
        });

        this.mesh = new THREE.Points(geometry, this.material);
        this.scene.add(this.mesh);
    }

    update(time, windSpeed, windStrength, timeOfDay = 12) {
        this.material.uniforms.uTime.value = time;
        // Convert wind strength/speed to a 2D velocity vector.
        this.material.uniforms.uWind.value.set(windStrength * windSpeed * 20.0, windStrength * windSpeed * 10.0);

        // Daylight only: ease in after dawn and disappear before blue hour.
        // Keeping the geometry allocated avoids churn when scrubbing time.
        let targetOpacity = 0;
        if (timeOfDay >= 8 && timeOfDay <= 16.75) targetOpacity = 1;
        else if (timeOfDay > 6.5 && timeOfDay < 8) targetOpacity = THREE.MathUtils.smoothstep(timeOfDay, 6.5, 8);
        else if (timeOfDay > 16.75 && timeOfDay < 18.25) targetOpacity = 1 - THREE.MathUtils.smoothstep(timeOfDay, 16.75, 18.25);
        const opacity = this.material.uniforms.uOpacity;
        opacity.value += (targetOpacity - opacity.value) * 0.045;
        this.mesh.visible = targetOpacity > 0.001 || opacity.value > 0.002;
    }
}

// --------------------------------------------------------
// 3. Birds (InstancedMesh with Vertex Flapping)
// --------------------------------------------------------
export class BirdFlock {
    constructor(scene, count = 20) {
        this.scene = scene;
        this.count = count;

        // Create a simple low-poly bird (V shape)
        const shape = new THREE.Shape();
        shape.moveTo(0, 1);     // Tip
        shape.lineTo(1, -1);    // Right Wing
        shape.lineTo(0, -0.5);  // Tail center
        shape.lineTo(-1, -1);   // Left Wing
        shape.lineTo(0, 1);

        const geometry = new THREE.ShapeGeometry(shape);
        // Rotate flat so it flies forward along Z
        geometry.rotateX(Math.PI / 2);
        // Scale up a bit so they are visible from the ground
        geometry.scale(1.5, 1.5, 1.5);

        this.material = new THREE.MeshBasicMaterial({
            color: 0x222222,
            side: THREE.DoubleSide
        });

        // We use onBeforeCompile to inject the flapping logic
        this.material.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = { value: 0 };
            shader.vertexShader = `
                uniform float uTime;
                attribute float aOffset;
                attribute float aSpeed;
            ` + shader.vertexShader;

            shader.vertexShader = shader.vertexShader.replace(
                `#include <begin_vertex>`,
                `
                #include <begin_vertex>
                // Flap wings based on X position (left/right wing)
                // Flap speed is unique per instance (aSpeed) and desynced by offset
                float flap = sin(uTime * 15.0 * aSpeed + aOffset);
                transformed.y += abs(position.x) * flap * 0.5; 
                `
            );
            this.shader = shader;
        };

        this.mesh = new THREE.InstancedMesh(geometry, this.material, count);

        const offsets = new Float32Array(count);
        const speeds = new Float32Array(count);
        this.birdData = [];

        const dummy = new THREE.Object3D();
        for (let i = 0; i < count; i++) {
            offsets[i] = Math.random() * Math.PI * 2;
            speeds[i] = 0.8 + Math.random() * 0.4;

            // Random orbit parameters
            this.birdData.push({
                radius: 50 + Math.random() * 50,
                height: 30 + Math.random() * 20, // Lower so they are visible
                speed: (0.1 + Math.random() * 0.1) * (Math.random() > 0.5 ? 1 : -1),
                angle: Math.random() * Math.PI * 2,
                centerX: (Math.random() - 0.5) * 100,
                centerZ: (Math.random() - 0.5) * 100
            });

            // Set initial position
            dummy.position.set(0, 100, 0);
            dummy.updateMatrix();
            this.mesh.setMatrixAt(i, dummy.matrix);
        }

        geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 1));
        geometry.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1));

        // Disable frustum culling since we move vertices in shader and instances manually
        this.mesh.frustumCulled = false;
        this.scene.add(this.mesh);

        this.dummy = new THREE.Object3D();
    }

    update(time, delta) {
        if (this.shader) {
            this.shader.uniforms.uTime.value = time;
        }

        // Orbit logic
        for (let i = 0; i < this.count; i++) {
            const data = this.birdData[i];
            data.angle += data.speed * delta;

            // Calculate new position
            const x = data.centerX + Math.cos(data.angle) * data.radius;
            const z = data.centerZ + Math.sin(data.angle) * data.radius;
            // Bob up and down slightly
            const y = data.height + Math.sin(time * 0.5 + data.angle) * 5;

            // Orient bird along its path (tangent to circle)
            const targetX = data.centerX + Math.cos(data.angle + 0.1) * data.radius;
            const targetZ = data.centerZ + Math.sin(data.angle + 0.1) * data.radius;

            this.dummy.position.set(x, y, z);
            this.dummy.lookAt(targetX, y, targetZ);
            // Tilt inwards while turning
            this.dummy.rotateZ(data.speed > 0 ? 0.3 : -0.3);

            this.dummy.updateMatrix();
            this.mesh.setMatrixAt(i, this.dummy.matrix);
        }
        this.mesh.instanceMatrix.needsUpdate = true;
    }
}

// --------------------------------------------------------
// 4. Dynamic Rainbow
// --------------------------------------------------------
export class Rainbow {
    constructor(scene) {
        this.scene = scene;

        // TorusGeometry(radius, tube, radialSegments, tubularSegments, arc)
        // Arc is PI (half circle)
        const geometry = new THREE.TorusGeometry(300, 15, 16, 64, Math.PI);

        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uOpacity: { value: 0.0 }
            },
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform float uOpacity;
                varying vec2 vUv;

                // Function to generate rainbow colors based on t [0, 1]
                vec3 getRainbow(float t) {
                    vec3 c = vec3(0.0);
                    // Red to Yellow
                    if(t < 0.2) c = mix(vec3(1.0, 0.0, 0.0), vec3(1.0, 0.5, 0.0), t / 0.2);
                    // Yellow to Green
                    else if(t < 0.4) c = mix(vec3(1.0, 0.5, 0.0), vec3(1.0, 1.0, 0.0), (t - 0.2) / 0.2);
                    // Green to Cyan
                    else if(t < 0.6) c = mix(vec3(1.0, 1.0, 0.0), vec3(0.0, 1.0, 0.0), (t - 0.4) / 0.2);
                    // Cyan to Blue
                    else if(t < 0.8) c = mix(vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, 1.0), (t - 0.6) / 0.2);
                    // Blue to Violet
                    else c = mix(vec3(0.0, 0.0, 1.0), vec3(0.5, 0.0, 1.0), (t - 0.8) / 0.2);
                    return c;
                }

                void main() {
                    // vUv.y wraps around the tube (0 to 1). 
                    // We only want the top half of the tube to show the bands, or map it carefully.
                    // Actually, for a Torus, vUv.y is the radial coordinate (around the tube).
                    // We can map vUv.y to [0, 1] for the bands.
                    
                    float band = vUv.y;
                    
                    // Soften the edges of the rainbow
                    float alpha = smoothstep(0.0, 0.2, band) * smoothstep(1.0, 0.8, band);
                    
                    vec3 col = getRainbow(band);
                    
                    gl_FragColor = vec4(col, alpha * uOpacity * 0.4); // 0.4 max opacity for subtlety
                }
            `,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending
        });

        this.mesh = new THREE.Mesh(geometry, this.material);
        this.mesh.name = 'Rainbow_VFX';
        this.mesh.userData.ignoreCollision = true;
        this.mesh.userData.ignoreEditorSelection = true;
        // Position it high up and far away
        this.mesh.position.set(0, -10, -200);
        // Tilt it slightly
        this.mesh.rotation.x = -Math.PI / 8;

        this.scene.add(this.mesh);
        this.targetOpacity = 0.0;
    }

    show() {
        this.targetOpacity = 1.0;
    }

    hide() {
        this.targetOpacity = 0.0;
    }

    update(delta) {
        // Smoothly fade in/out
        this.material.uniforms.uOpacity.value += (this.targetOpacity - this.material.uniforms.uOpacity.value) * delta * 0.2;
    }
}
