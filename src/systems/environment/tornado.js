import * as THREE from 'three';

const tornadoVertexShader = `
uniform float uTime;
varying vec2 vUv;
varying float vHeight;
varying vec3 vNormal;
varying vec3 vViewPosition;

void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    vHeight = position.y;

    // Base position
    vec3 pos = position;

    // Add twisting based on height
    // normalized height (0 to 1 assuming cylinder is centered and has height 200)
    // position.y is from -100 to 100
    float normY = (position.y + 100.0) / 200.0; 

    // Rotate around Y axis (more twist at the top)
    float angle = normY * 15.0 + uTime * 10.0;
    float s = sin(angle);
    float c = cos(angle);
    
    // Apply Twist
    vec3 twistedPos;
    twistedPos.x = pos.x * c - pos.z * s;
    twistedPos.z = pos.x * s + pos.z * c;
    twistedPos.y = pos.y;

    // Apply Bend (sway side to side, swaying more at the top)
    float bendAmount = normY * normY * 40.0;
    twistedPos.x += sin(uTime * 1.5 - normY * 5.0) * bendAmount;
    twistedPos.z += cos(uTime * 1.2 - normY * 4.0) * bendAmount;

    vec4 mvPosition = modelViewMatrix * vec4(twistedPos, 1.0);
    vViewPosition = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
}
`;

const tornadoFragmentShader = `
uniform float uTime;
uniform vec3 uColor;
varying vec2 vUv;
varying float vHeight;
varying vec3 vNormal;
varying vec3 vViewPosition;

// Simple 2D noise
float hash(vec2 p) { return fract(1e4 * sin(17.0 * p.x + p.y * 0.1) * (0.1 + abs(sin(p.y * 13.0 + p.x)))); }
float noise(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
}

void main() {
    // Scrolling UVs for the dust texture
    vec2 scrollUv = vUv;
    scrollUv.x -= uTime * 3.0; // Fast spin
    scrollUv.y -= uTime * 1.0; // Updraft
    
    // Multi-octave noise for cloudy dust texture
    float n = noise(scrollUv * 10.0) * 0.5;
    n += noise(scrollUv * 20.0) * 0.25;
    n += noise(scrollUv * 40.0) * 0.125;

    // Fresnel effect to soften the edges
    vec3 normal = normalize(vNormal);
    vec3 viewDir = normalize(vViewPosition);
    float fresnel = dot(normal, viewDir);
    fresnel = clamp(1.0 - fresnel, 0.0, 1.0);
    float edgeSoftness = pow(fresnel, 1.5);

    // Fade top and bottom
    float normY = (vHeight + 100.0) / 200.0;
    float verticalFade = smoothstep(0.0, 0.1, normY) * smoothstep(1.0, 0.6, normY);

    // Base opacity combined with noise
    float alpha = n * (1.0 - edgeSoftness) * verticalFade;

    // Add some color variation inside the dust
    vec3 finalColor = mix(uColor, vec3(0.2, 0.2, 0.25), n);

    gl_FragColor = vec4(finalColor, alpha * 0.85);
}
`;

export class Tornado {
    constructor(scene, position) {
        this.scene = scene;
        
        // Tall cylinder, wider at top (radiusTop=20, radiusBottom=1, height=200)
        // High height segments (64) so it bends smoothly
        const geometry = new THREE.CylinderGeometry(20, 1, 200, 32, 64);
        
        this.material = new THREE.ShaderMaterial({
            vertexShader: tornadoVertexShader,
            fragmentShader: tornadoFragmentShader,
            uniforms: {
                uTime: { value: 0 },
                uColor: { value: new THREE.Color(0x666677) }
            },
            transparent: true,
            depthWrite: false, // Ensures it blends well with other transparent objects
            side: THREE.DoubleSide // Can be seen from inside and outside
        });

        this.mesh = new THREE.Mesh(geometry, this.material);
        // We set the initial position, but offset Y so the base of the tornado touches the ground
        this.mesh.position.copy(position);
        this.mesh.position.y += 100;
        
        this.scene.add(this.mesh);
        
        this.time = 0;
        // Anchor point for wandering
        this.baseX = position.x;
        this.baseZ = position.z;
    }

    update(delta) {
        this.time += delta;
        this.material.uniforms.uTime.value = this.time;
        
        // slowly wander around its base position
        this.mesh.position.x = this.baseX + Math.sin(this.time * 0.1) * 30;
        this.mesh.position.z = this.baseZ + Math.cos(this.time * 0.15) * 30;
    }

    destroy() {
        if (this.mesh && this.mesh.parent) {
            this.scene.remove(this.mesh);
            this.mesh.geometry.dispose();
            this.mesh.material.dispose();
        }
    }
}
