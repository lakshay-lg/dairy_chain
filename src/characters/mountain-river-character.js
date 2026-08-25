import { RiggedCharacter } from './rigged-character.js';

/**
 * Female presentation of the same shared game skeleton. Main.js keeps the
 * existing player root, capsule controller, and follow camera.
 */
export function createMountainRiverCharacter() {
    const character = new RiggedCharacter({
        name: 'MountainRiverGirl',
        profile: 'explorer',
        palette: { skin: 0xd7aa8d },
        castShadow: false,
    });
    let previousTime = null;

    return {
        group: character.group,
        ready: character.whenReady(),
        update(time, moving, running) {
            const delta = previousTime == null ? 0 : Math.min(Math.max(time - previousTime, 0), 0.1);
            previousTime = time;
            character.setAnimation(moving ? (running ? 'Run' : 'Walk') : 'Idle');
            character.update(delta);
        },
        dispose() {
            character.dispose();
        },
    };
}
