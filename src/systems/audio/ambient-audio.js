import * as THREE from 'three';
import { ASSETS } from '../../config/assets.js';

// Exponential smoothing toward a target over `delta` seconds. `rate` is
// roughly "how many times per second the gap closes by ~63%" — higher rate,
// faster response. Kept local instead of THREE.MathUtils.damp so this module
// does not depend on a specific three.js minor version providing it.
function approach(current, target, rate, delta) {
    if (!Number.isFinite(delta) || delta <= 0) return current;
    const t = 1 - Math.exp(-rate * delta);
    return current + (target - current) * t;
}

const DEFAULT_ZONE_SETTINGS = Object.freeze({
    waterfall: Object.freeze({ volume: 0.6, fullDistance: 6, maxDistance: 26 }),
    farm: Object.freeze({ volume: 0.55, fullDistance: 12, maxDistance: 45 }),
});

/**
 * Looping open-world background music (one track active at a time, picked
 * from ASSETS.audio.mapMusic) plus distance-faded zone ambience (waterfall,
 * farm) that ducks — never mutes outright — the active music track. A
 * separate duck input lets billboard voice-over playback pull the music down
 * to silence and fade it back in once the player walks away.
 *
 * Only active while the player is standing in an open-world map (main or
 * ghee); silent inside any facility interior.
 */
export class AmbientAudioController {
    constructor({
        tracks = ASSETS.audio.mapMusic,
        zoneUrls = ASSETS.audio.zoneAmbience,
        audioFactory = () => new Audio(),
    } = {}) {
        this.tracks = tracks;
        this.audioFactory = audioFactory;
        this.musicElements = new Map();
        this.activeTrackId = tracks[2]?.id ?? null;
        this.musicEnabled = true;
        this.musicVolume = 0.11;
        this.inMap = false;
        this.unlocked = false;
        this.musicCurrentVolume = 0;
        this.duckCurrentLevel = 0;
        this.billboardDuckLevel = 0;

        this.zones = new Map();
        for (const [key, url] of Object.entries(zoneUrls)) {
            const defaults = DEFAULT_ZONE_SETTINGS[key] ?? { volume: 0.6, fullDistance: 8, maxDistance: 30 };
            const element = this.audioFactory();
            element.src = url;
            element.loop = true;
            element.volume = 0;
            element.preload = 'auto';
            this.zones.set(key, {
                element,
                enabled: true,
                anchor: null,
                volume: defaults.volume,
                fullDistance: defaults.fullDistance,
                maxDistance: defaults.maxDistance,
                currentVolume: 0,
            });
        }

        this.handleUnlock = () => {
            if (this.unlocked) return;
            this.unlocked = true;
            this.applyPlaybackIntent();
            window.removeEventListener('pointerdown', this.handleUnlock);
            window.removeEventListener('keydown', this.handleUnlock);
        };
        window.addEventListener('pointerdown', this.handleUnlock, { passive: true });
        window.addEventListener('keydown', this.handleUnlock);
    }

    getTrackOptions() {
        return Object.fromEntries(this.tracks.map((track) => [track.label, track.id]));
    }

    ensureMusicElement(id) {
        if (this.musicElements.has(id)) return this.musicElements.get(id);
        const track = this.tracks.find((candidate) => candidate.id === id);
        if (!track) return null;
        const element = this.audioFactory();
        element.src = track.url;
        element.loop = true;
        element.preload = 'auto';
        element.volume = 0;
        this.musicElements.set(id, element);
        return element;
    }

    setMusicEnabled(enabled) {
        this.musicEnabled = Boolean(enabled);
        this.applyPlaybackIntent();
    }

    setTrack(id) {
        if (!this.tracks.some((track) => track.id === id) || this.activeTrackId === id) return;
        this.activeTrackId = id;
        this.applyPlaybackIntent();
    }

    setMusicVolume(value) {
        this.musicVolume = THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
    }

    setInMap(inMap) {
        inMap = Boolean(inMap);
        if (this.inMap === inMap) return;
        this.inMap = inMap;
        this.applyPlaybackIntent();
    }

    // Only one track plays at a time; switching pauses every other element so
    // adding more tracks later never accumulates dangling <audio> playback.
    applyPlaybackIntent() {
        const shouldPlay = this.musicEnabled && this.inMap && this.unlocked && this.activeTrackId;
        const activeElement = shouldPlay ? this.ensureMusicElement(this.activeTrackId) : null;
        for (const [id, element] of this.musicElements) {
            if (element === activeElement) continue;
            if (!element.paused) element.pause();
        }
        if (activeElement && activeElement.paused) {
            activeElement.play().catch(() => {});
        }
    }

    setZoneAnchor(key, worldPosition) {
        const zone = this.zones.get(key);
        if (!zone) return;
        zone.anchor = worldPosition ? worldPosition.clone() : null;
    }

    setZoneEnabled(key, enabled) {
        const zone = this.zones.get(key);
        if (zone) zone.enabled = Boolean(enabled);
    }

    setZoneVolume(key, value) {
        const zone = this.zones.get(key);
        if (zone) zone.volume = THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
    }

    setZoneDistances(key, { fullDistance, maxDistance } = {}) {
        const zone = this.zones.get(key);
        if (!zone) return;
        if (Number.isFinite(fullDistance)) zone.fullDistance = Math.max(0, fullDistance);
        if (Number.isFinite(maxDistance)) zone.maxDistance = Math.max(zone.fullDistance + 0.1, maxDistance);
    }

    // Normalized 0..1 "how much should the music duck right now" signal from
    // an external source (currently: how loud any billboard's own video audio
    // is playing). Combined with zone ambience via max(), so the music dips
    // to whichever demand is strongest instead of stacking.
    setBillboardDuckLevel(level) {
        this.billboardDuckLevel = THREE.MathUtils.clamp(Number(level) || 0, 0, 1);
    }

    update(delta, { playerPosition = null, inMap = false } = {}) {
        this.setInMap(inMap);
        const safeDelta = Number.isFinite(delta) ? Math.max(0, delta) : 0;

        let zoneDuck = 0;
        for (const zone of this.zones.values()) {
            let targetVolume = 0;
            if (zone.enabled && zone.anchor && playerPosition && this.inMap) {
                const distance = Math.hypot(
                    playerPosition.x - zone.anchor.x,
                    playerPosition.z - zone.anchor.z,
                );
                if (distance < zone.maxDistance) {
                    const fade = 1 - THREE.MathUtils.smootherstep(distance, zone.fullDistance, zone.maxDistance);
                    targetVolume = zone.volume * fade;
                }
            }
            zone.currentVolume = approach(zone.currentVolume, targetVolume, 3, safeDelta);
            zone.element.volume = THREE.MathUtils.clamp(zone.currentVolume, 0, 1);
            if (zone.currentVolume > 0.004 && this.unlocked) {
                if (zone.element.paused) zone.element.play().catch(() => {});
            } else if (!zone.element.paused) {
                zone.element.pause();
            }
            if (zone.volume > 0.0001) {
                zoneDuck = Math.max(zoneDuck, zone.currentVolume / zone.volume);
            }
        }

        const targetDuck = Math.max(zoneDuck, this.billboardDuckLevel);
        this.duckCurrentLevel = approach(this.duckCurrentLevel, targetDuck, 2.2, safeDelta);

        const activeElement = this.activeTrackId ? this.musicElements.get(this.activeTrackId) : null;
        const musicTarget = (this.musicEnabled && this.inMap && this.unlocked)
            ? this.musicVolume * (1 - this.duckCurrentLevel)
            : 0;
        this.musicCurrentVolume = approach(this.musicCurrentVolume, musicTarget, 3, safeDelta);
        if (activeElement) {
            activeElement.volume = THREE.MathUtils.clamp(this.musicCurrentVolume, 0, 1);
        }
    }

    getDebugState() {
        return {
            activeTrackId: this.activeTrackId,
            musicVolume: this.musicCurrentVolume,
            duckLevel: this.duckCurrentLevel,
            zones: Object.fromEntries(
                [...this.zones].map(([key, zone]) => [key, {
                    volume: zone.currentVolume,
                    hasAnchor: Boolean(zone.anchor),
                }]),
            ),
        };
    }

    dispose() {
        window.removeEventListener('pointerdown', this.handleUnlock);
        window.removeEventListener('keydown', this.handleUnlock);
        for (const element of this.musicElements.values()) {
            element.pause();
            element.src = '';
        }
        for (const zone of this.zones.values()) {
            zone.element.pause();
            zone.element.src = '';
        }
    }
}
