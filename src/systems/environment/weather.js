import * as THREE from 'three';

function wmoToCondition(code) {
  if (code === 0) return 'clear';
  if (code === 1 || code === 2) return 'partly';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code >= 95 && code <= 99) return 'thunder';
  return 'partly';
}

export const CONDITIONS = {
  clear:    { label: 'Clear',         sky: 0xdfe9f3, fogN: 120, fogF: 260, sun: 2.1,  sunCol: 0xfff1dd, hemi: 0.95, clouds: 2,  dark: 0.0,  wind: 0.7, rain: 0, snow: 0, bolt: false },
  partly:   { label: 'Partly cloudy', sky: 0xd8e4ee, fogN: 110, fogF: 250, sun: 1.7,  sunCol: 0xfff3e2, hemi: 0.9,  clouds: 7,  dark: 0.15, wind: 1.4, rain: 0, snow: 0, bolt: false },
  overcast: { label: 'Overcast',      sky: 0xc3ccd6, fogN: 90,  fogF: 220, sun: 0.9,  sunCol: 0xeef1f4, hemi: 0.75, clouds: 14, dark: 0.45, wind: 1.8, rain: 0, snow: 0, bolt: false },
  fog:      { label: 'Fog',           sky: 0xcfd6dc, fogN: 16,  fogF: 70,  sun: 0.55, sunCol: 0xe8ecf0, hemi: 0.7,  clouds: 4,  dark: 0.3,  wind: 0.4, rain: 0, snow: 0, bolt: false },
  rain:     { label: 'Rain',          sky: 0xa9b4c0, fogN: 60,  fogF: 170, sun: 0.6,  sunCol: 0xdfe6ee, hemi: 0.6,  clouds: 14, dark: 0.6,  wind: 3.2, rain: 1, snow: 0, bolt: false },
  thunder:  { label: 'Thunderstorm',  sky: 0x7d8794, fogN: 45,  fogF: 150, sun: 0.35, sunCol: 0xd6dde6, hemi: 0.5,  clouds: 14, dark: 0.85, wind: 6.0, rain: 1, snow: 0, bolt: true },
  snow:     { label: 'Snow',          sky: 0xdde4ea, fogN: 70,  fogF: 180, sun: 0.9,  sunCol: 0xeef3f8, hemi: 0.85, clouds: 12, dark: 0.35, wind: 1.2, rain: 0, snow: 1, bolt: false },
};

// A restrained palette with short golden/blue-hour transitions. Keeping sky,
// horizon/fog, direct light, and ambient fill separate avoids the old full-screen
// coral wash and preserves silhouettes after sunset.
const TOD_KEYFRAMES = [
  { time: 0,    sky: 0x071326, fogC: 0x18283d, sunCol: 0x91a8c8, ambientCol: 0x8da5c2, sunInt: 0.24, hemiInt: 0.34 },
  { time: 5,    sky: 0x0d1b31, fogC: 0x29394f, sunCol: 0xa8b9cf, ambientCol: 0x91a6bf, sunInt: 0.28, hemiInt: 0.38 },
  { time: 6.5,  sky: 0x71829f, fogC: 0xd0a083, sunCol: 0xffc08a, ambientCol: 0xc7b7ad, sunInt: 0.78, hemiInt: 0.52 },
  { time: 8,    sky: 0x9ec6dd, fogC: 0xdce8ef, sunCol: 0xffe3bd, ambientCol: 0xe5edf1, sunInt: 1.45, hemiInt: 0.78 },
  { time: 12,   sky: 0x87ceeb, fogC: 0xcfe7f2, sunCol: 0xfff8eb, ambientCol: 0xffffff, sunInt: 2.10, hemiInt: 0.95 },
  { time: 16.5, sky: 0x91b9d0, fogC: 0xe0bd98, sunCol: 0xffd09a, ambientCol: 0xe8ded4, sunInt: 1.45, hemiInt: 0.75 },
  { time: 18.25,sky: 0x657796, fogC: 0xc58e7a, sunCol: 0xffad79, ambientCol: 0xc4b2b0, sunInt: 0.72, hemiInt: 0.52 },
  { time: 19.5, sky: 0x263a59, fogC: 0x53637c, sunCol: 0xb6c3d9, ambientCol: 0x9eabc0, sunInt: 0.38, hemiInt: 0.42 },
  { time: 21,   sky: 0x0a172b, fogC: 0x1b2b42, sunCol: 0x91a8c8, ambientCol: 0x8da5c2, sunInt: 0.24, hemiInt: 0.34 },
  { time: 24,   sky: 0x071326, fogC: 0x18283d, sunCol: 0x91a8c8, ambientCol: 0x8da5c2, sunInt: 0.24, hemiInt: 0.34 },
];

function timeOfDayFrame(timeOfDay) {
  let time = timeOfDay % 24;
  if (time < 0) time += 24;
  for (let index = 0; index < TOD_KEYFRAMES.length - 1; index += 1) {
    const from = TOD_KEYFRAMES[index];
    const to = TOD_KEYFRAMES[index + 1];
    if (time >= from.time && time <= to.time) {
      let mix = (time - from.time) / Math.max(to.time - from.time, 0.001);
      mix = mix * mix * (3 - 2 * mix);
      return { from, to, mix, time };
    }
  }
  return { from: TOD_KEYFRAMES[0], to: TOD_KEYFRAMES[1], mix: 0, time };
}

export class WeatherSystem {
  constructor(scene, dirLight, ambientLight) {
    this.scene = scene;
    this.dirLight = dirLight;
    this.ambientLight = ambientLight;
    
    // Ensure fog exists
    if (!this.scene.fog) {
        this.scene.fog = new THREE.Fog(0xffffff, 100, 200);
    }
    // The skydome covers this, so it is only ever seen through a gap — but it
    // must not be black. It was, and the far-plane clipping described in
    // update() turned that into a black void in the sky. Seeded to the daytime
    // horizon colour and then tracked to the live horizon every frame.
    this.scene.background = new THREE.Color(0xdfe9f3);
    
    // --- Setup Skydome ---
    const skyGeo = new THREE.SphereGeometry(800, 32, 32);
    this.skyMat = new THREE.ShaderMaterial({
        uniforms: {
            uSkyColor: { value: new THREE.Color(0xdfe9f3) },
            uHorizonColor: { value: new THREE.Color(0xffffff) },
            uTimeOfDay: { value: 12.0 },
            uTime: { value: 0.0 }
        },
        vertexShader: `
            varying vec3 vWorldPosition;
            void main() {
                vec4 worldPosition = modelMatrix * vec4(position, 1.0);
                vWorldPosition = worldPosition.xyz;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform vec3 uSkyColor;
            uniform vec3 uHorizonColor;
            uniform float uTimeOfDay;
            uniform float uTime;
            varying vec3 vWorldPosition;
            
            // Simple noise for stars
            float hash(vec2 p) { return fract(1e4 * sin(17.0 * p.x + p.y * 0.1) * (0.1 + abs(sin(p.y * 13.0 + p.x)))); }

            void main() {
                vec3 dir = normalize(vWorldPosition);
                
                // Gradient based on Y (height)
                float h = max(dir.y, 0.0);
                
                // Blend from Horizon to Sky color
                vec3 col = mix(uHorizonColor, uSkyColor, pow(h, 0.5));
                
                // Stars logic (only show at night)
                // Night is approx timeOfDay < 6 or > 18
                float nightBlend = 0.0;
                if (uTimeOfDay > 18.0) nightBlend = smoothstep(18.0, 20.0, uTimeOfDay);
                else if (uTimeOfDay < 6.0) nightBlend = 1.0 - smoothstep(4.0, 6.0, uTimeOfDay);
                
                if (nightBlend > 0.0 && dir.y > 0.1) {
                    // Sparse, stable star cells avoid the old full-screen digital-noise look.
                    // Only 0.15% of cells contain a star, keeping fragment work low on mobile.
                    vec2 starGrid = dir.xz * 180.0;
                    vec2 starCell = floor(starGrid);
                    float starSeed = hash(starCell);
                    if (starSeed > 0.9985) {
                        vec2 starLocal = fract(starGrid) - 0.5;
                        vec2 starOffset = vec2(
                            hash(starCell + vec2(17.0, 41.0)),
                            hash(starCell + vec2(53.0, 11.0))
                        ) - 0.5;
                        float brightnessSeed = hash(starCell + vec2(71.0, 19.0));
                        float starRadius = mix(0.055, 0.10, brightnessSeed);
                        float starPoint = 1.0 - smoothstep(
                            starRadius,
                            starRadius + 0.055,
                            length(starLocal - starOffset * 0.72)
                        );

                        // Every star has stable brightness variation. Only the brightest
                        // 15% are allowed a brief, slow pulse every roughly 21-35 seconds.
                        float baseBrightness = mix(1.15, 1.90, brightnessSeed);
                        float twinkleSeed = hash(starCell + vec2(93.0, 57.0));
                        float twinkle = 1.0;
                        if (brightnessSeed > 0.85) {
                            float twinkleRate = mix(
                                0.18,
                                0.30,
                                hash(starCell + vec2(29.0, 83.0))
                            );
                            float pulse = max(sin(uTime * twinkleRate + twinkleSeed * 100.0), 0.0);
                            twinkle += pow(pulse, 10.0) * 0.38;
                        }

                        col += vec3(1.0) * starPoint * baseBrightness * twinkle * nightBlend;
                    }
                    
                    // Shooting Star (approx 1-2 per minute)
                    // We slice time into 10-second chunks (0.1 * 100 = 10s).
                    float sTime = uTime * 0.1;
                    float sID = floor(sTime);
                    float sHash = hash(vec2(sID, 42.0));
                    
                    // 20% chance every 10 seconds = ~1.2 per minute
                    if (sHash > 0.8) {
                        // Progress of the star (active for 1 second out of the 10)
                        float sProg = fract(sTime) * 10.0; 
                        
                        if (sProg < 1.0) {
                            // Generate random start pos and direction based on ID
                            vec2 sOrigin = vec2(hash(vec2(sID, 1.1)), hash(vec2(sID, 2.2))) * 2.0 - 1.0;
                            vec2 sDir = normalize(vec2(hash(vec2(sID, 3.3)), hash(vec2(sID, 4.4))) * 2.0 - 1.0);
                            
                            // Current position of the meteor head
                            vec2 mPos = sOrigin + sDir * sProg * 2.0;
                            
                            // Distance from current pixel to meteor path
                            vec2 delta = dir.xz - mPos;
                            
                            // Dot product to find projection along the streak
                            float proj = dot(delta, sDir);
                            
                            // Cross product (2D) to find distance from the line
                            float distLine = abs(delta.x * sDir.y - delta.y * sDir.x);
                            
                            // Create a streak that is long behind the head and thin
                            if (proj < 0.0 && proj > -0.2 && distLine < 0.002) {
                                float trail = (1.0 - abs(proj) / 0.2) * (1.0 - distLine / 0.002);
                                col += vec3(1.0, 1.0, 1.0) * trail * nightBlend * 2.0;
                            }
                            
                            // Bright head
                            float headDist = length(delta);
                            if (headDist < 0.005) {
                                col += vec3(1.0) * (1.0 - headDist / 0.005) * nightBlend * 3.0;
                            }
                        }
                    }
                }

                gl_FragColor = vec4(col, 1.0);
            }
        `,
        side: THREE.BackSide,
        depthWrite: false
    });
    this.skydome = new THREE.Mesh(skyGeo, this.skyMat);
    // Render before everything else
    this.skydome.renderOrder = -1;
    this.scene.add(this.skydome);
    // --- End Skydome Setup ---
    
    this.cur = {
      sky: new THREE.Color(0xdfe9f3), horizon: new THREE.Color(0xffffff), fogC: new THREE.Color(0xdfe9f3),
      sunCol: new THREE.Color(0xfff1dd), ambientCol: new THREE.Color(0xffffff), fogN: 120, fogF: 260,
      sun: 2.1, hemi: 0.95, clouds: 2, dark: 0, wind: 0.7, rain: 0, snow: 0,
    };
    this.target = CONDITIONS.clear;
    this.condName = 'clear';
    this.tmpColor = new THREE.Color();
    this.tmpColor2 = new THREE.Color(); // Additional tmp color for lerping
    
    this.nextBolt = 0;
    this.boltT = -10;
    
    this.cloudMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 1, metalness: 0, flatShading: true, transparent: true, opacity: 0.92 });
    this.clouds = [];
    
    // Attach weather effects directly to the scene
    for (let i = 0; i < 14; i++) {
      const c = new THREE.Group();
      c.position.set(-70 + Math.random() * 140, 26 + Math.random() * 12, -70 + Math.random() * 140);
      const n = 3 + Math.floor(Math.random() * 3);
      for (let k = 0; k < n; k++) {
        const p = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 0), this.cloudMat);
        const s = 3 + Math.random() * 4;
        p.scale.set(s, s * 0.45, s * 0.8);
        p.position.set((k - n / 2) * s * 0.55, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 2.5);
        p.rotation.y = Math.random() * 6.3;
        c.add(p);
      }
      c.userData.speed = 0.7 + Math.random() * 0.6;
      this.scene.add(c);
      this.clouds.push(c);
    }
    
    this.rain = this.makePrecip(1400, 0xa8c4e0, 0.13);
    this.snow = this.makePrecip(900, 0xffffff, 0.17);
    this.quality = {
      simpleSky: false,
      cloudLimit: this.clouds.length,
      precipitationScale: 1,
    };
    
    // Callbacks for UI updates
    this.onStatusChange = null;
  }

  setQuality({ simpleSky = false, cloudLimit = 14, precipitationScale = 1 } = {}) {
    this.quality.simpleSky = Boolean(simpleSky);
    this.quality.cloudLimit = THREE.MathUtils.clamp(
      Math.round(Number(cloudLimit) || 0),
      0,
      this.clouds.length,
    );
    this.quality.precipitationScale = THREE.MathUtils.clamp(
      Number(precipitationScale) || 0,
      0,
      1,
    );
    this.skydome.visible = !this.quality.simpleSky;
    this.rain.g.setDrawRange(0, Math.round(this.rain.n * this.quality.precipitationScale));
    this.snow.g.setDrawRange(0, Math.round(this.snow.n * this.quality.precipitationScale));
  }
  
  makePrecip(n, color, size) {
    const off = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      off[i * 3] = (Math.random() - 0.5) * 70;
      off[i * 3 + 1] = Math.random() * 30;
      off[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(off, 3));
    const m = new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0, sizeAttenuation: true, depthWrite: false });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    this.scene.add(pts);
    return { pts, off, g, m, n };
  }
  
  setCondition(name, statusMsg = null) {
    if (!CONDITIONS[name]) return;
    
    // Check if rain just ended
    if (this.target.rain > 0.5 && CONDITIONS[name].rain === 0) {
        this.justStoppedRaining = true; // Signal for rainbow
    }
    
    this.target = CONDITIONS[name];
    this.condName = name;
    if (this.onStatusChange && statusMsg) {
        this.onStatusChange(statusMsg);
    }
  }
  
  update(t, dt, focusPos, timeOfDay = 12) {
    const k = 1 - Math.pow(0.12, dt);          // ~2 s settle
    this.cur.fogN += (this.target.fogN - this.cur.fogN) * k;
    this.cur.fogF += (this.target.fogF - this.cur.fogF) * k;
    this.cur.clouds += (this.target.clouds - this.cur.clouds) * k;
    this.cur.dark += (this.target.dark - this.cur.dark) * k;
    this.cur.wind += (this.target.wind - this.cur.wind) * k;
    this.cur.rain += (this.target.rain - this.cur.rain) * k;
    this.cur.snow += (this.target.snow - this.cur.snow) * k;
    
    // --- Day / Night Base Colors ---
    const todFrame = timeOfDayFrame(timeOfDay);
    const c1 = todFrame.from;
    const c2 = todFrame.to;
    const lf = todFrame.mix;
    const tod = todFrame.time;
    const baseSky = this.tmpColor.setHex(c1.sky).lerp(this.tmpColor2.setHex(c2.sky), lf).clone();
    const baseSunCol = this.tmpColor.setHex(c1.sunCol).lerp(this.tmpColor2.setHex(c2.sunCol), lf).clone();
    const baseAmbientCol = this.tmpColor.setHex(c1.ambientCol).lerp(this.tmpColor2.setHex(c2.ambientCol), lf).clone();
    const baseFog = this.tmpColor.setHex(c1.fogC).lerp(this.tmpColor2.setHex(c2.fogC), lf).clone();
    const baseSunInt = THREE.MathUtils.lerp(c1.sunInt, c2.sunInt, lf);
    const baseHemiInt = THREE.MathUtils.lerp(c1.hemiInt, c2.hemiInt, lf);
    
    // --- Weather Modifiers (Darkness) ---
    const weatherGrey = this.tmpColor2.setHex(0x555566);
    this.cur.sky.copy(baseSky).lerp(weatherGrey, this.cur.dark);
    this.cur.sunCol.copy(baseSunCol).lerp(weatherGrey, this.cur.dark * 0.5);
    this.cur.ambientCol.copy(baseAmbientCol).lerp(weatherGrey, this.cur.dark * 0.38);
    this.cur.fogC.copy(baseFog).lerp(weatherGrey, this.cur.dark);

    // Never let weather and night multiply into complete blindness. Storms
    // remain moody, but the character and nearby terrain retain readable form.
    this.cur.sun = Math.max(baseSunInt * (1.0 - this.cur.dark * 0.8), 0.08);
    this.cur.hemi = Math.max(baseHemiInt * (1.0 - this.cur.dark * 0.5), 0.18);

    // lightning: brief double-flicker on top of the lerped values
    let flash = 0;
    if (this.target.bolt) {
      if (t > this.nextBolt) { this.boltT = t; this.nextBolt = t + 3 + Math.random() * 7; }
      const ft = t - this.boltT;
      if (ft < 0.4) flash = Math.max(0, Math.sin(ft * 26)) * Math.exp(-ft * 7);
    }
    
    // Update Skydome Instead of scene.background
    const finalSky = this.cur.sky.clone().lerp(this.tmpColor.setHex(0xffffff), flash * 0.55);
    // We can use fog color as horizon color for a smooth blend
    const finalHorizon = this.cur.fogC.clone().lerp(this.tmpColor.setHex(0xffffff), flash * 0.55);
    
    this.skyMat.uniforms.uSkyColor.value.copy(finalSky);
    this.skyMat.uniforms.uHorizonColor.value.copy(finalHorizon);
    this.skyMat.uniforms.uTimeOfDay.value = timeOfDay;
    this.skyMat.uniforms.uTime.value = t;

    // The skydome must travel with the viewer. It is a 800-radius sphere and the
    // camera's far plane is 1000, so left at the origin its far side sits at
    // 800 + distanceFromOrigin and is clipped away as soon as the player passes
    // 200 units out — punching a growing circular hole through the sky that
    // shows scene.background behind it. This scene spans far more than 200
    // units (the windmill alone is ~256 from origin), so it was guaranteed.
    // Y is deliberately pinned to 0 rather than tracking focusPos.y, so the
    // horizon band stays aligned with the terrain horizon instead of riding up
    // with the player on a hill. Vertical clipping is not a risk: the player
    // never gets within 200 units of the dome's 800 radius.
    if (focusPos && this.skydome) this.skydome.position.set(focusPos.x, 0, focusPos.z);

    // Belt and braces: whatever the sky is doing, the background behind it
    // should be sky-coloured rather than black, so any residual gap reads as a
    // flat patch of sky instead of a void.
    if (this.scene.background?.isColor) this.scene.background.copy(finalHorizon);

    this.scene.fog.color.copy(this.cur.fogC);
    const daylightIn = THREE.MathUtils.smoothstep(tod, 5.5, 8.0);
    const daylightOut = 1 - THREE.MathUtils.smoothstep(tod, 17.5, 20.5);
    const nightVisibility = 1 - daylightIn * daylightOut;
    this.scene.fog.near = this.cur.fogN * THREE.MathUtils.lerp(1, 1.04, nightVisibility);
    this.scene.fog.far = this.cur.fogF * THREE.MathUtils.lerp(1, 1.15, nightVisibility);
    
    if (this.dirLight) {
        this.dirLight.intensity = this.cur.sun + flash * 1.2;
        this.dirLight.color.copy(this.cur.sunCol);
    }
    if (this.ambientLight) {
        this.ambientLight.intensity = this.cur.hemi + flash * 2.4;
        this.ambientLight.color.copy(this.cur.ambientCol).lerp(this.tmpColor.setHex(0xffffff), flash * 0.65);
    }

    this.cloudMat.color.setHex(0xf4f6f8).lerp(this.tmpColor.setHex(0x646b76), this.cur.dark);
    const showN = Math.min(Math.round(this.cur.clouds), this.quality.cloudLimit);
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.visible = i < showN;
      c.position.x += this.cur.wind * c.userData.speed * dt;
      if (c.position.x > 78) c.position.x = -78;
    }
    
    if (focusPos) {
      if (this.cur.rain > 0.02) {
        const rainCount = Math.round(this.rain.n * this.quality.precipitationScale);
        for (let i = 0; i < rainCount; i++) {
          this.rain.off[i * 3 + 1] -= 34 * dt;
          this.rain.off[i * 3] += this.cur.wind * 1.4 * dt;
          if (this.rain.off[i * 3 + 1] < 0) this.rain.off[i * 3 + 1] += 30;
          if (this.rain.off[i * 3] > 35) this.rain.off[i * 3] -= 70;
        }
        this.rain.g.attributes.position.needsUpdate = true;
      }
      if (this.cur.snow > 0.02) {
        const snowCount = Math.round(this.snow.n * this.quality.precipitationScale);
        for (let i = 0; i < snowCount; i++) {
          this.snow.off[i * 3 + 1] -= 4.6 * dt;
          this.snow.off[i * 3] += (Math.sin(t * 1.3 + i) * 0.5 + this.cur.wind * 0.4) * dt;
          if (this.snow.off[i * 3 + 1] < 0) this.snow.off[i * 3 + 1] += 30;
          if (this.snow.off[i * 3] > 35) this.snow.off[i * 3] -= 70;
        }
        this.snow.g.attributes.position.needsUpdate = true;
      }
      this.rain.pts.position.set(focusPos.x, 0, focusPos.z);
      this.snow.pts.position.set(focusPos.x, 0, focusPos.z);
    }
    this.rain.m.opacity = this.cur.rain * 0.65 * this.quality.precipitationScale;
    this.snow.m.opacity = this.cur.snow * 0.9 * this.quality.precipitationScale;
  }
  
  async fetchLive() {
    if (!navigator.geolocation) {
        if (this.onStatusChange) this.onStatusChange('geolocation unavailable');
        return;
    }
    if (this.onStatusChange) this.onStatusChange('locating...');
    
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        if (this.onStatusChange) this.onStatusChange('fetching weather...');
        const { latitude: la, longitude: lo } = pos.coords;
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la.toFixed(3)}&longitude=${lo.toFixed(3)}&current=weather_code,temperature_2m,wind_speed_10m`);
        const j = await r.json();
        const code = j.current.weather_code;
        this.setCondition(wmoToCondition(code), `live: ${j.current.temperature_2m}\u00B0C, WMO ${code} @ ${la.toFixed(2)},${lo.toFixed(2)}`);
      } catch (err) {
        if (this.onStatusChange) this.onStatusChange('weather fetch failed (offline?)');
      }
    }, () => { 
        if (this.onStatusChange) this.onStatusChange('location permission denied'); 
    });
  }
}
