const clamp01 = (value) => Math.max(0, Math.min(1, value));

// Sequential numbered-MP3 voice-over player shared by every facility
// storyline (GPP first, MCC next). A caption list drives everything: cue N
// plays `${baseUrl}/(N+1).mp3`, advances to N+1 on natural playback end, and
// — if `canAdvance(N)` returns false — holds there (audio paused, HUD shows
// "waiting") until the caller's own workflow state says the matching visual
// beat has actually happened, so narration can never announce a process step
// before the animation reaches it.
export class NarrationPlayer {
    constructor({
        captions,
        baseUrl,
        hud,
        getVolume = () => 1,
        audioFactory = () => new Audio(),
        canAdvance = () => true,
    }) {
        if (!Array.isArray(captions) || !captions.length) {
            throw new TypeError('NarrationPlayer requires a non-empty captions array.');
        }
        this.captions = captions;
        this.baseUrl = String(baseUrl ?? '').replace(/^\.\//, '/').replace(/\/$/, '');
        this.hud = hud;
        this.getVolume = getVolume;
        this.canAdvance = canAdvance;
        this.audio = audioFactory();
        this.index = 0;
        this.started = false;
        this.complete = false;
        this.blocked = false;
        this.muted = false;
        this.waitingForVisual = false;
        this.disposed = false;
        this.paused = false;
        this.pendingAdvance = false;
        this.playRequest = 0;
        this.playbackRate = 1;
        this.onEnded = () => this.advance();
        this.onError = () => this.advance();
        this.audio.preload = 'auto';
        this.audio.addEventListener?.('ended', this.onEnded);
        this.audio.addEventListener?.('error', this.onError);
        this.hud?.setAudioToggle?.(() => this.toggle());
        this.syncHud('ready');
    }

    cueUrl(index) {
        return `${this.baseUrl}/${String(index + 1).padStart(3, '0')}.mp3`;
    }

    syncHud(forcedState = null) {
        const state = forcedState ?? (
            this.complete ? 'complete'
                : this.paused ? 'paused'
                    : this.muted ? 'muted'
                        : this.blocked ? 'blocked'
                            : this.waitingForVisual ? 'waiting'
                                : this.started ? 'playing'
                                    : 'ready'
        );
        this.hud?.setNarration?.({
            index: this.index,
            total: this.captions.length,
            caption: this.captions[this.index] ?? this.captions.at(-1),
            state,
        });
    }

    start() {
        if (this.started || this.disposed) return false;
        this.started = true;
        this.playCue(0);
        return true;
    }

    playCue(index) {
        if (this.disposed || index >= this.captions.length) {
            this.complete = true;
            this.audio.pause?.();
            this.syncHud('complete');
            return;
        }
        this.index = index;
        this.blocked = false;
        this.waitingForVisual = false;
        this.audio.src = this.cueUrl(index);
        this.audio.currentTime = 0;
        this.audio.volume = clamp01(Number(this.getVolume?.()) || 0);
        this.audio.muted = this.muted;
        this.audio.playbackRate = this.playbackRate;
        this.audio.load?.();
        this.syncHud();
        if (!this.paused) this.playAudio();
    }

    playAudio() {
        const request = ++this.playRequest;
        const result = this.audio.play?.();
        result?.catch?.(() => {
            if (this.disposed || this.paused || request !== this.playRequest) return;
            this.blocked = true;
            this.syncHud('blocked');
        });
    }

    setPaused(value) {
        const paused = Boolean(value);
        if (this.disposed || this.paused === paused) return;
        this.paused = paused;
        if (paused) {
            this.playRequest += 1;
            this.audio.pause?.();
        } else if (this.pendingAdvance) {
            this.pendingAdvance = false;
            this.advance();
        } else if (this.started && !this.complete && !this.waitingForVisual && !this.blocked) {
            this.playAudio();
        }
        this.syncHud();
    }

    advance() {
        if (this.disposed || this.complete) return;
        if (this.paused) { this.pendingAdvance = true; return false; }
        if (!this.canAdvance?.(this.index)) {
            this.waitingForVisual = true;
            this.audio.pause?.();
            this.syncHud('waiting');
            return false;
        }
        this.playCue(this.index + 1);
        return true;
    }

    toggle() {
        if (this.disposed || this.complete || this.paused) return false;
        if (this.waitingForVisual) return false;
        if (this.blocked || this.audio.paused) {
            this.blocked = false;
            this.muted = false;
            this.audio.muted = false;
            this.playAudio();
            this.syncHud();
            return true;
        }
        this.muted = !this.muted;
        this.audio.muted = this.muted;
        this.syncHud();
        return true;
    }

    setPlaybackRate(value) {
        this.playbackRate = Math.max(0.5, Math.min(4, Number(value) || 1));
        this.audio.playbackRate = this.playbackRate;
    }

    update() {
        if (this.disposed) return;
        this.audio.volume = clamp01(Number(this.getVolume?.()) || 0);
        if (this.paused) return;
        if (this.waitingForVisual && this.canAdvance?.(this.index)) {
            this.playCue(this.index + 1);
        }
        this.hud?.update?.();
    }

    isWaitingForVisual() {
        return this.waitingForVisual;
    }

    getState() {
        return {
            started: this.started,
            complete: this.complete,
            blocked: this.blocked,
            muted: this.muted,
            paused: this.paused,
            waitingForVisual: this.waitingForVisual,
            cue: this.index + 1,
            total: this.captions.length,
            src: this.audio.src || this.cueUrl(this.index),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.audio.pause?.();
        this.audio.removeEventListener?.('ended', this.onEnded);
        this.audio.removeEventListener?.('error', this.onError);
        this.audio.removeAttribute?.('src');
        this.audio.load?.();
    }
}
