import * as THREE from 'three';
import { resolveCircleMovementXZ } from '../../core/dynamic-obstacles.js';

const FORWARD = new THREE.Vector3(-1, 0, 0);
const workA = new THREE.Vector3();
const workB = new THREE.Vector3();
const worldPosition = new THREE.Vector3();

const DEFAULT_DIALOGUE = Object.freeze([
    'We raise every cow naturally and without exploitation. Their comfort and normal behaviour always come first.',
    'Their natural grazing is ensured, and they move and feed at their own pace without constant production pressure.',
    'Their diet includes natural green fodder, seasonal feed, and constant access to clean drinking water.',
    'We provide plenty of rest, carry out regular health checks, and arrange veterinary care whenever it is needed.',
]);

function shortestAngle(from, to) {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function rotationForDirection(x, z) {
    return Math.atan2(z, -x);
}

function directionForRotation(rotation, target = new THREE.Vector3()) {
    return target.set(-Math.cos(rotation), 0, Math.sin(rotation));
}

function setAnimalState(animal, state, transition) {
    const data = animal.mesh.userData;
    if (data.state === state) return;
    const previous = data.state;
    data.state = state;
    transition?.(data, previous, state);
}

function createHud() {
    if (typeof document === 'undefined') {
        return { show() {}, hide() {}, dispose() {} };
    }

    const panel = document.createElement('button');
    panel.type = 'button';
    panel.setAttribute('aria-live', 'polite');
    panel.style.cssText = [
        'position:fixed', 'left:50%', 'bottom:max(24px,env(safe-area-inset-bottom))',
        'transform:translateX(-50%)', 'max-width:min(680px,calc(100vw - 32px))',
        'padding:12px 16px', 'border:1px solid rgba(116,238,205,.48)',
        'border-radius:12px', 'background:rgba(8,37,40,.92)', 'color:#ecfffa',
        'font:500 14px/1.45 system-ui,sans-serif', 'text-align:left',
        'box-shadow:0 8px 28px rgba(0,0,0,.32)', 'z-index:140', 'display:none',
        'cursor:pointer', 'backdrop-filter:blur(6px)',
    ].join(';');
    document.body.appendChild(panel);

    return {
        element: panel,
        show(title, detail, interactive = false) {
            panel.innerHTML = `<strong style="display:block;color:#8ff4d7;letter-spacing:.04em">${title}</strong>${detail}`;
            panel.style.display = 'block';
            panel.style.pointerEvents = interactive ? 'auto' : 'none';
        },
        hide() {
            panel.style.display = 'none';
            panel.style.pointerEvents = 'none';
        },
        dispose() {
            panel.remove();
        },
    };
}

function insideHabitat(position, habitat, radius = 0) {
    if (!habitat) return true;
    if (habitat.type === 'circle') {
        return Math.hypot(position.x - habitat.x, position.z - habitat.z) <= habitat.radius - radius + 1e-6;
    }
    return Math.abs(position.x - habitat.x) <= habitat.halfWidth - radius + 1e-6
        && Math.abs(position.z - habitat.z) <= habitat.halfDepth - radius + 1e-6;
}

function keepInsideHabitat(position, habitat, radius = 0) {
    if (!habitat) return;
    if (habitat.type === 'circle') {
        const dx = position.x - habitat.x;
        const dz = position.z - habitat.z;
        const distance = Math.hypot(dx, dz);
        const limit = Math.max(0.1, habitat.radius - radius);
        if (distance > limit) {
            position.x = habitat.x + dx / distance * limit;
            position.z = habitat.z + dz / distance * limit;
        }
        return;
    }
    position.x = THREE.MathUtils.clamp(
        position.x,
        habitat.x - habitat.halfWidth + radius,
        habitat.x + habitat.halfWidth - radius,
    );
    position.z = THREE.MathUtils.clamp(
        position.z,
        habitat.z - habitat.halfDepth + radius,
        habitat.z + habitat.halfDepth - radius,
    );
}

function addBoundarySteering(direction, position, habitat, radius, turnMargin) {
    if (!habitat) return;
    let inwardX = 0;
    let inwardZ = 0;
    let strength = 0;

    if (habitat.type === 'circle') {
        const dx = position.x - habitat.x;
        const dz = position.z - habitat.z;
        const distance = Math.hypot(dx, dz) || 1;
        const edgeDistance = habitat.radius - radius - distance;
        strength = THREE.MathUtils.clamp(1 - edgeDistance / turnMargin, 0, 1);
        inwardX = -dx / distance;
        inwardZ = -dz / distance;
    } else {
        const localX = position.x - habitat.x;
        const localZ = position.z - habitat.z;
        const edgeX = habitat.halfWidth - radius - Math.abs(localX);
        const edgeZ = habitat.halfDepth - radius - Math.abs(localZ);
        const sx = THREE.MathUtils.clamp(1 - edgeX / turnMargin, 0, 1);
        const sz = THREE.MathUtils.clamp(1 - edgeZ / turnMargin, 0, 1);
        inwardX = localX === 0 ? 0 : -Math.sign(localX) * sx;
        inwardZ = localZ === 0 ? 0 : -Math.sign(localZ) * sz;
        strength = Math.max(sx, sz);
    }

    if (strength > 0) {
        direction.x += inwardX * strength * 2.8;
        direction.z += inwardZ * strength * 2.8;
    }
}

function actorWorldPosition(actor, target = new THREE.Vector3()) {
    return actor.group.getWorldPosition(target);
}

export class FarmLifeDirector {
    constructor({
        root,
        createFarmer,
        sampleGround = null,
        transitionAnimal = null,
        hud = null,
        random = Math.random,
        dialogue = DEFAULT_DIALOGUE,
        onConversationComplete = null,
        capturesInput = null,
    } = {}) {
        if (!root) throw new Error('FarmLifeDirector requires a root');
        this.root = root;
        this.createFarmer = createFarmer;
        this.sampleGround = sampleGround;
        this.transitionAnimal = transitionAnimal;
        this.random = random;
        this.dialogue = [...dialogue];
        this.onConversationComplete = onConversationComplete;
        this.capturesInput = capturesInput;
        this.completedConversationCount = 0;
        this.habitats = new Map();
        this.animals = [];
        this.farmers = [];
        this.hud = hud ?? createHud();
        this.playerPosition = new THREE.Vector3(1e6, 0, 1e6);
        this.dynamicNpcs = [];
        this.messageTimer = 0;
        this.nearbyInteraction = null;
        this.conversation = {
            active: false,
            actor: null,
            lineIndex: 0,
            timeout: 0,
            lockedUntilExit: false,
        };
        this.disposed = false;

        this.onKeyDown = (event) => {
            if (event.defaultPrevented || event.code !== 'KeyE' || event.repeat) return;
            if (this.capturesInput?.()) return;
            if (this.interact()) event.preventDefault();
        };
        this.onHudClick = () => {
            if (!this.capturesInput?.()) this.interact();
        };
        if (typeof window !== 'undefined') window.addEventListener('keydown', this.onKeyDown);
        if (this.hud.element) this.hud.element.addEventListener('click', this.onHudClick);
    }

    setHabitat(id, habitat) {
        this.habitats.set(id, { ...habitat });
        return this.habitats.get(id);
    }

    registerAnimal(entry, {
        species = 'cow',
        habitatId = species === 'hen' ? 'henPen' : 'cowPasture',
        radius = species === 'hen' ? 0.3 : (species === 'calf' ? 0.82 : 1.34),
    } = {}) {
        if (!entry?.mesh || this.animals.some((animal) => animal.entry === entry)) return null;
        const animal = {
            entry,
            mesh: entry.mesh,
            species,
            habitatId,
            radius,
            groundTimer: this.random() * 0.25,
        };
        const data = entry.mesh.userData;
        data.farmSpecies = species;
        data.habitatId = habitatId;
        data.collisionRadius = radius;
        data.pettingLock = false;
        data.targetRotation = entry.mesh.rotation.y;
        this.animals.push(animal);
        return animal;
    }

    addFarmer({
        role,
        position,
        habitatId,
        colors = {},
        speed = 1.15,
    }) {
        if (!this.createFarmer) return null;
        const character = this.createFarmer(colors, role);
        const group = character.group;
        group.name = role === 'caretaker' ? 'GrassFarmCaretaker' : 'MainFarmFarmer';
        group.position.copy(position);
        group.rotation.y = this.random() * Math.PI * 2;
        group.traverse((child) => {
            child.userData.ignoreCollision = true;
            if (child.isMesh) child.userData.farmLifeActor = true;
        });
        this.root.add(group);

        const usesSharedRig = typeof character.setAnimation === 'function';
        const mixer = usesSharedRig ? null : new THREE.AnimationMixer(group);
        const actions = usesSharedRig ? null : {
            idle: mixer.clipAction(character.clips.idle),
            walk: mixer.clipAction(character.clips.walk),
        };
        actions?.idle.play();
        const actor = {
            role,
            group,
            character,
            mixer,
            actions,
            animation: 'idle',
            habitatId,
            radius: 0.43,
            speed,
            state: role === 'caretaker' ? 'choose' : 'idle',
            stateTimer: role === 'caretaker' ? 0 : 1 + this.random() * 3,
            target: null,
            previousTarget: null,
            goal: position.clone(),
            targetRotation: group.rotation.y,
            petTime: 0,
        };
        this.farmers.push(actor);
        return actor;
    }

    playFarmer(actor, name) {
        if (actor.animation === name) return;
        if (actor.character?.setAnimation) {
            const clipName = {
                idle: 'Idle',
                walk: 'Walk',
                pet: 'Pet',
                talk: 'Talk',
            }[name] ?? 'Idle';
            actor.character.setAnimation(clipName);
            actor.animation = name;
            return;
        }
        const effectiveName = actor.actions[name] ? name : 'idle';
        if (actor.animation === effectiveName) return;
        const previous = actor.actions[actor.animation];
        const next = actor.actions[effectiveName];
        next.reset().play();
        if (previous) next.crossFadeFrom(previous, 0.25, false);
        actor.animation = effectiveName;
    }

    chooseCaretakerTarget(actor) {
        const adults = this.animals.filter((animal) => (
            animal.species === 'cow'
            && animal !== actor.previousTarget
            && this.habitats.has(animal.habitatId)
        ));
        const choices = adults.length > 0
            ? adults
            : this.animals.filter((animal) => animal.species === 'cow');
        if (choices.length === 0) return false;

        choices.sort((a, b) => actor.group.position.distanceToSquared(a.mesh.position)
            - actor.group.position.distanceToSquared(b.mesh.position));
        const shortlist = choices.slice(0, Math.min(3, choices.length));
        actor.target = shortlist[Math.floor(this.random() * shortlist.length)];

        if (actor.previousTarget) {
            actor.previousTarget.mesh.userData.pettingLock = false;
            actor.previousTarget = null;
        }

        const cow = actor.target.mesh;
        directionForRotation(cow.rotation.y, workA);
        workB.set(-workA.z, 0, workA.x);
        const side = this.random() < 0.5 ? -1 : 1;
        const clearance = actor.target.radius + actor.radius + 0.16;
        actor.petSide = side;
        actor.goal.copy(cow.position).addScaledVector(workB, clearance * side);
        keepInsideHabitat(actor.goal, this.habitats.get(actor.habitatId), actor.radius);
        actor.state = 'approach';
        actor.stateTimer = 18;
        this.playFarmer(actor, 'walk');
        return true;
    }

    updateCaretaker(actor, delta) {
        if (actor.state === 'choose') {
            if (!this.chooseCaretakerTarget(actor)) this.playFarmer(actor, 'idle');
            return;
        }

        if (actor.state === 'approach') {
            if (!actor.target || !this.animals.includes(actor.target)) {
                actor.state = 'choose';
                return;
            }
            const cow = actor.target.mesh;
            directionForRotation(cow.rotation.y, workA);
            workB.set(-workA.z, 0, workA.x);
            const clearance = actor.target.radius + actor.radius + 0.16;
            actor.goal.copy(cow.position).addScaledVector(workB, clearance * actor.petSide);
            keepInsideHabitat(actor.goal, this.habitats.get(actor.habitatId), actor.radius);
            if (actor.group.position.distanceToSquared(actor.goal) < 0.16) {
                actor.state = 'pet';
                actor.petTime = 0;
                actor.stateTimer = 4.8 + this.random() * 1.8;
                cow.userData.pettingLock = true;
                setAnimalState(actor.target, 'idle', this.transitionAnimal);
                cow.userData.moveSpeed = 0;
                this.playFarmer(actor, 'pet');
                return;
            }
            if (actor.stateTimer <= 0) {
                actor.previousTarget = actor.target;
                actor.target = null;
                actor.state = 'choose';
                return;
            }
            this.moveFarmer(actor, actor.goal, delta, actor.target);
            return;
        }

        if (actor.state === 'pet') {
            const cow = actor.target?.mesh;
            if (!cow) {
                actor.state = 'choose';
                return;
            }
            cow.userData.pettingLock = true;
            cow.userData.moveSpeed = 0;
            setAnimalState(actor.target, 'idle', this.transitionAnimal);
            actor.targetRotation = rotationForDirection(
                cow.position.x - actor.group.position.x,
                cow.position.z - actor.group.position.z,
            );
            actor.group.rotation.y += shortestAngle(actor.group.rotation.y, actor.targetRotation)
                * (1 - Math.exp(-7 * delta));
            actor.petTime += delta;
            const stroke = Math.sin(actor.petTime * Math.PI * 2.1);
            const shoulder = actor.group.getObjectByName('ShoulderR');
            const forearm = actor.group.getObjectByName('ForearmR');
            if (shoulder) shoulder.rotation.set(0.25 + stroke * 0.12, 0, -1.05 + stroke * 0.08);
            if (forearm) forearm.rotation.set(0, 0, -0.75 + stroke * 0.22);
            if (actor.stateTimer <= 0) {
                actor.previousTarget = actor.target;
                actor.target = null;
                actor.state = 'choose';
            }
        }
    }

    updatePatrolFarmer(actor, delta) {
        if (actor.stateTimer <= 0) {
            if (actor.state === 'walk') {
                actor.state = 'idle';
                actor.stateTimer = 2 + this.random() * 4;
                this.playFarmer(actor, 'idle');
            } else {
                actor.state = 'walk';
                actor.stateTimer = 3 + this.random() * 5;
                const habitat = this.habitats.get(actor.habitatId);
                if (habitat?.type === 'circle') {
                    const angle = this.random() * Math.PI * 2;
                    const radius = Math.sqrt(this.random()) * Math.max(0.2, habitat.radius - actor.radius - 0.3);
                    actor.goal.set(habitat.x + Math.cos(angle) * radius, actor.group.position.y, habitat.z + Math.sin(angle) * radius);
                } else if (habitat) {
                    actor.goal.set(
                        habitat.x + (this.random() * 2 - 1) * (habitat.halfWidth - actor.radius - 0.3),
                        actor.group.position.y,
                        habitat.z + (this.random() * 2 - 1) * (habitat.halfDepth - actor.radius - 0.3),
                    );
                }
                this.playFarmer(actor, 'walk');
            }
        }
        if (actor.state === 'walk') {
            this.moveFarmer(actor, actor.goal, delta);
            if (actor.group.position.distanceToSquared(actor.goal) < 0.12) actor.stateTimer = 0;
        }
    }

    moveFarmer(actor, goal, delta, allowedTarget = null) {
        let dx = goal.x - actor.group.position.x;
        let dz = goal.z - actor.group.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 1e-4) return;
        dx /= distance;
        dz /= distance;

        for (const animal of this.animals) {
            if (animal === allowedTarget) continue;
            const ax = actor.group.position.x - animal.mesh.position.x;
            const az = actor.group.position.z - animal.mesh.position.z;
            const d = Math.hypot(ax, az) || 0.001;
            const influence = actor.radius + animal.radius + 1.4;
            if (d < influence) {
                const strength = (1 - d / influence) * 1.8;
                dx += ax / d * strength;
                dz += az / d * strength;
            }
        }
        for (const npc of this.dynamicNpcs) {
            const position = npc.position ?? npc.object?.position;
            if (!position) continue;
            const nx = actor.group.position.x - position.x;
            const nz = actor.group.position.z - position.z;
            const d = Math.hypot(nx, nz) || 0.001;
            const influence = actor.radius + (npc.radius ?? 0.32) + 1.1;
            if (d < influence) {
                dx += nx / d * (1 - d / influence) * 1.6;
                dz += nz / d * (1 - d / influence) * 1.6;
            }
        }
        const length = Math.hypot(dx, dz) || 1;
        dx /= length;
        dz /= length;
        actor.targetRotation = rotationForDirection(dx, dz);
        actor.group.rotation.y += THREE.MathUtils.clamp(
            shortestAngle(actor.group.rotation.y, actor.targetRotation),
            -2.2 * delta,
            2.2 * delta,
        );

        directionForRotation(actor.group.rotation.y, workA);
        const step = Math.min(actor.speed * delta, distance);
        const nextX = actor.group.position.x + workA.x * step;
        const nextZ = actor.group.position.z + workA.z * step;
        let blocked = Math.hypot(nextX - this.playerPosition.x, nextZ - this.playerPosition.z) < actor.radius + 0.52;
        for (const animal of this.animals) {
            if (animal === allowedTarget) continue;
            if (Math.hypot(nextX - animal.mesh.position.x, nextZ - animal.mesh.position.z) < actor.radius + animal.radius + 0.05) {
                blocked = true;
                break;
            }
        }
        if (!blocked) {
            for (const npc of this.dynamicNpcs) {
                const position = npc.position ?? npc.object?.position;
                if (!position) continue;
                if (Math.hypot(nextX - position.x, nextZ - position.z) < actor.radius + (npc.radius ?? 0.32) + 0.03) {
                    blocked = true;
                    break;
                }
            }
        }
        if (!blocked) {
            actor.group.position.x = nextX;
            actor.group.position.z = nextZ;
        }
        keepInsideHabitat(actor.group.position, this.habitats.get(actor.habitatId), actor.radius);
        this.updateGround(actor.group, delta);
    }

    updateAnimal(animal, delta) {
        const mesh = animal.mesh;
        const data = mesh.userData;
        const habitat = this.habitats.get(animal.habitatId);

        if (data.pettingLock) {
            data.moveSpeed = 0;
            setAnimalState(animal, 'idle', this.transitionAnimal);
            return;
        }

        data.stateTimer -= delta;
        if (data.stateTimer <= 0) {
            const previous = data.state;
            if (previous !== 'walk') {
                data.state = 'walk';
                data.stateTimer = 3 + this.random() * 5;
                data.moveSpeed = data.baseMoveSpeed;
                data.targetRotation += (this.random() - 0.5) * Math.PI * 1.35;
            } else {
                const roll = this.random();
                data.state = roll < 0.44 ? 'eat' : (roll < 0.7 ? 'look' : 'idle');
                data.stateTimer = data.state === 'eat'
                    ? 2.5 + this.random() * 4
                    : 2 + this.random() * 4;
                data.moveSpeed = 0;
            }
            this.transitionAnimal?.(data, previous, data.state);
        }

        if (data.state !== 'walk') return;
        if (data.isChicken && typeof window !== 'undefined' && window.animalEditParams?.freezeChickens) return;

        directionForRotation(data.targetRotation, workA);
        const turnMargin = animal.species === 'hen' ? 1.15 : 4.5;
        addBoundarySteering(workA, mesh.position, habitat, animal.radius, turnMargin);

        for (const other of this.animals) {
            if (other === animal) continue;
            const dx = mesh.position.x - other.mesh.position.x;
            const dz = mesh.position.z - other.mesh.position.z;
            const distance = Math.hypot(dx, dz) || 0.001;
            const influence = animal.radius + other.radius + (animal.species === 'hen' ? 0.7 : 2.0);
            if (distance < influence) {
                const strength = (1 - distance / influence) * 2.2;
                workA.x += dx / distance * strength;
                workA.z += dz / distance * strength;
            }
        }
        for (const farmer of this.farmers) {
            const dx = mesh.position.x - farmer.group.position.x;
            const dz = mesh.position.z - farmer.group.position.z;
            const distance = Math.hypot(dx, dz) || 0.001;
            const influence = animal.radius + farmer.radius + 1.3;
            if (distance < influence) {
                workA.x += dx / distance * (1 - distance / influence) * 2;
                workA.z += dz / distance * (1 - distance / influence) * 2;
            }
        }
        for (const npc of this.dynamicNpcs) {
            const position = npc.position ?? npc.object?.position;
            if (!position) continue;
            const dx = mesh.position.x - position.x;
            const dz = mesh.position.z - position.z;
            const distance = Math.hypot(dx, dz) || 0.001;
            const influence = animal.radius + (npc.radius ?? 0.32) + 1;
            if (distance < influence) {
                workA.x += dx / distance * (1 - distance / influence) * 1.8;
                workA.z += dz / distance * (1 - distance / influence) * 1.8;
            }
        }
        const playerDistance = Math.hypot(mesh.position.x - this.playerPosition.x, mesh.position.z - this.playerPosition.z);
        if (playerDistance < animal.radius + 2.2) {
            workA.x += (mesh.position.x - this.playerPosition.x) / Math.max(0.001, playerDistance) * 1.5;
            workA.z += (mesh.position.z - this.playerPosition.z) / Math.max(0.001, playerDistance) * 1.5;
        }
        workA.normalize();
        data.targetRotation = rotationForDirection(workA.x, workA.z);
        mesh.rotation.y += THREE.MathUtils.clamp(
            shortestAngle(mesh.rotation.y, data.targetRotation),
            -1.45 * delta,
            1.45 * delta,
        );

        directionForRotation(mesh.rotation.y, workA);
        const step = data.moveSpeed * delta;
        const nextX = mesh.position.x + workA.x * step;
        const nextZ = mesh.position.z + workA.z * step;
        workB.set(nextX, mesh.position.y, nextZ);
        let blocked = !insideHabitat(workB, habitat, animal.radius);

        for (const other of this.animals) {
            if (other === animal) continue;
            if (Math.hypot(nextX - other.mesh.position.x, nextZ - other.mesh.position.z) < animal.radius + other.radius + 0.02) {
                blocked = true;
                break;
            }
        }
        if (!blocked && Math.hypot(nextX - this.playerPosition.x, nextZ - this.playerPosition.z) < animal.radius + 0.5) {
            blocked = true;
        }
        if (!blocked) {
            for (const farmer of this.farmers) {
                if (Math.hypot(nextX - farmer.group.position.x, nextZ - farmer.group.position.z) < animal.radius + farmer.radius + 0.03) {
                    blocked = true;
                    break;
                }
            }
        }
        if (!blocked) {
            for (const npc of this.dynamicNpcs) {
                const position = npc.position ?? npc.object?.position;
                if (!position) continue;
                if (Math.hypot(nextX - position.x, nextZ - position.z) < animal.radius + (npc.radius ?? 0.32) + 0.02) {
                    blocked = true;
                    break;
                }
            }
        }
        if (!blocked) {
            mesh.position.x = nextX;
            mesh.position.z = nextZ;
        } else {
            data.targetRotation += (this.random() < 0.5 ? -1 : 1) * Math.PI * 0.45;
        }
        keepInsideHabitat(mesh.position, habitat, animal.radius);
        this.updateGround(mesh, delta, animal);
    }

    updateGround(object, delta, animal = null) {
        if (!this.sampleGround) return;
        const holder = animal ?? object.userData;
        holder.groundTimer = (holder.groundTimer ?? 0) - delta;
        if (holder.groundTimer <= 0) {
            holder.groundTimer = 0.22 + this.random() * 0.08;
            holder.groundY = this.sampleGround(object.position.x, object.position.z, object.position.y);
        }
        if (Number.isFinite(holder.groundY)) {
            object.position.y = THREE.MathUtils.lerp(object.position.y, holder.groundY, 1 - Math.exp(-10 * delta));
        }
    }

    updateInteractionHud(delta) {
        const caretaker = this.farmers.find((farmer) => farmer.role === 'caretaker');
        const caretakerDistance = caretaker
            ? actorWorldPosition(caretaker, worldPosition).distanceTo(this.playerPosition)
            : Infinity;

        if (this.conversation.active) {
            this.conversation.timeout -= delta;
            if (caretakerDistance > 4 || this.conversation.timeout <= 0) this.finishConversation();
            return;
        }
        if (caretakerDistance > 3.4) this.conversation.lockedUntilExit = false;

        this.messageTimer = Math.max(0, this.messageTimer - delta);
        if (this.messageTimer > 0) return;

        if (caretaker && caretakerDistance < 2.8 && !this.conversation.lockedUntilExit) {
            this.nearbyInteraction = { type: 'farmer', actor: caretaker };
            this.hud.show('GRASS-FARM CARETAKER', 'Press <b>E</b> or tap here to talk about how the cows are cared for.', true);
            return;
        }

        let nearestCow = null;
        let nearestDistance = Infinity;
        for (const animal of this.animals) {
            if (animal.species !== 'cow' && animal.species !== 'calf') continue;
            animal.mesh.getWorldPosition(worldPosition);
            const distance = worldPosition.distanceTo(this.playerPosition);
            if (distance < 2.7 && distance < nearestDistance) {
                nearestCow = animal;
                nearestDistance = distance;
            }
        }
        if (nearestCow) {
            this.nearbyInteraction = { type: 'cow', animal: nearestCow };
            this.hud.show(nearestCow.species === 'calf' ? 'CALF' : 'COW', 'Press <b>E</b> or tap here to interact.', true);
            return;
        }
        this.nearbyInteraction = null;
        this.hud.hide();
    }

    showConversationLine() {
        const current = this.conversation.lineIndex;
        const finalLine = current === this.dialogue.length - 1;
        const instruction = finalLine ? 'close' : 'continue';
        this.hud.show(
            'GRASS-FARM CARETAKER',
            `${this.dialogue[current]}<span style="display:block;margin-top:7px;color:#a9c9c1;font-size:12px">${current + 1}/${this.dialogue.length} · Press E or tap to ${instruction}</span>`,
            true,
        );
        this.conversation.timeout = 10;
    }

    startConversation(actor) {
        if (!actor || this.conversation.lockedUntilExit) return false;
        this.conversation.active = true;
        this.conversation.actor = actor;
        this.conversation.lineIndex = 0;
        this.nearbyInteraction = { type: 'farmer', actor };
        this.playFarmer(actor, 'talk');
        this.showConversationLine();
        return true;
    }

    advanceConversation() {
        if (!this.conversation.active) return false;
        if (this.conversation.lineIndex >= this.dialogue.length - 1) {
            this.finishConversation({ completed: true });
            return true;
        }
        this.conversation.lineIndex += 1;
        this.showConversationLine();
        return true;
    }

    finishConversation({ completed = false } = {}) {
        if (!this.conversation.active) return;
        const actor = this.conversation.actor;
        this.conversation.active = false;
        this.conversation.actor = null;
        this.conversation.lineIndex = 0;
        this.conversation.timeout = 0;
        this.conversation.lockedUntilExit = true;
        this.nearbyInteraction = null;
        this.hud.hide();
        if (!completed) return;

        this.completedConversationCount += 1;
        const detail = {
            actor,
            role: actor?.role ?? 'caretaker',
            completedConversationCount: this.completedConversationCount,
        };
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('farm:caretaker-conversation-complete', { detail }));
        }
        if (typeof this.onConversationComplete === 'function') this.onConversationComplete(detail);
    }

    interact() {
        if (this.conversation.active) return this.advanceConversation();
        if (!this.nearbyInteraction) return false;
        if (this.nearbyInteraction.type === 'farmer') {
            return this.startConversation(this.nearbyInteraction.actor);
        }
        const animal = this.nearbyInteraction.animal;
        animal.mesh.userData.playerInteractionRequested = true;
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('farm:cow-interact', {
                detail: { species: animal.species, object: animal.mesh },
            }));
        }
        this.hud.show(animal.species === 'calf' ? 'CALF' : 'COW', 'The animal calmly acknowledges you. A dedicated interaction animation can be connected here later.', false);
        this.messageTimer = 4;
        return true;
    }

    update(delta, playerPosition = null, dynamicNpcs = []) {
        if (this.disposed) return;
        if (playerPosition) this.playerPosition.copy(playerPosition);
        this.dynamicNpcs = dynamicNpcs;
        for (const animal of this.animals) this.updateAnimal(animal, delta);
        for (const actor of this.farmers) {
            if (this.conversation.active && this.conversation.actor === actor) {
                this.playFarmer(actor, 'talk');
                actor.targetRotation = rotationForDirection(
                    this.playerPosition.x - actor.group.position.x,
                    this.playerPosition.z - actor.group.position.z,
                );
                actor.group.rotation.y += shortestAngle(actor.group.rotation.y, actor.targetRotation)
                    * (1 - Math.exp(-7 * delta));
                if (actor.character?.update) actor.character.update(delta);
                else actor.mixer?.update(delta);
                continue;
            }
            actor.stateTimer -= delta;
            if (actor.role === 'caretaker') this.updateCaretaker(actor, delta);
            else this.updatePatrolFarmer(actor, delta);
            if (actor.character?.update) actor.character.update(delta);
            else actor.mixer?.update(delta);
        }
        this.updateInteractionHud(delta);
    }

    isPlayerNearActivity(position, padding = 0) {
        if (this.disposed || !position) return false;
        if (this.conversation.active) return true;
        const margin = Math.max(0, Number(padding) || 0);
        for (const habitat of this.habitats.values()) {
            if (habitat.type === 'circle') {
                const radius = Math.max(0, habitat.radius) + margin;
                const dx = position.x - habitat.x;
                const dz = position.z - habitat.z;
                if (dx * dx + dz * dz <= radius * radius) return true;
                continue;
            }
            const dx = Math.max(0, Math.abs(position.x - habitat.x) - habitat.halfWidth);
            const dz = Math.max(0, Math.abs(position.z - habitat.z) - habitat.halfDepth);
            if (dx * dx + dz * dz <= margin * margin) return true;
        }
        return false;
    }

    resolvePlayerCollision(current, previous, radius = 0.42) {
        const obstacles = [];
        for (const animal of this.animals) {
            animal.mesh.getWorldPosition(worldPosition);
            obstacles.push({ x: worldPosition.x, z: worldPosition.z, radius: animal.radius });
        }
        for (const farmer of this.farmers) {
            actorWorldPosition(farmer, worldPosition);
            obstacles.push({ x: worldPosition.x, z: worldPosition.z, radius: farmer.radius });
        }
        return resolveCircleMovementXZ(current, previous, obstacles, radius);
    }

    resolveNpcCollision(current, previous, radius = 0.32) {
        return this.resolvePlayerCollision(current, previous, radius);
    }

    talkToCaretaker() {
        const caretaker = this.farmers.find((farmer) => farmer.role === 'caretaker');
        if (!caretaker) return false;
        this.nearbyInteraction = { type: 'farmer', actor: caretaker };
        return this.interact();
    }

    getDebugState() {
        return {
            habitats: Object.fromEntries(this.habitats),
            animalCount: this.animals.length,
            species: this.animals.reduce((counts, animal) => {
                counts[animal.species] = (counts[animal.species] ?? 0) + 1;
                return counts;
            }, {}),
            animals: this.animals.map((animal) => ({
                species: animal.species,
                radius: animal.radius,
                habitatId: animal.habitatId,
                state: animal.mesh.userData.state,
                pettingLock: Boolean(animal.mesh.userData.pettingLock),
                position: animal.mesh.position.toArray(),
                insideHabitat: insideHabitat(
                    animal.mesh.position,
                    this.habitats.get(animal.habitatId),
                    animal.radius,
                ),
            })),
            farmers: this.farmers.map((farmer) => ({
                role: farmer.role,
                radius: farmer.radius,
                habitatId: farmer.habitatId,
                state: farmer.state,
                targetSpecies: farmer.target?.species ?? null,
                targetDistance: farmer.target
                    ? Number(farmer.group.position.distanceTo(farmer.target.mesh.position).toFixed(3))
                    : null,
                position: farmer.group.position.toArray(),
            })),
            dialogue: [...this.dialogue],
            completedConversationCount: this.completedConversationCount,
            conversation: {
                active: this.conversation.active,
                line: this.conversation.active ? this.conversation.lineIndex + 1 : null,
                lockedUntilExit: this.conversation.lockedUntilExit,
            },
            dynamicObstacleCount: this.animals.length + this.farmers.length,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        if (typeof window !== 'undefined') window.removeEventListener('keydown', this.onKeyDown);
        if (this.hud.element) this.hud.element.removeEventListener('click', this.onHudClick);
        for (const farmer of this.farmers) {
            if (farmer.character?.dispose) farmer.character.dispose();
            else {
                farmer.mixer?.stopAllAction();
                farmer.group.removeFromParent();
            }
        }
        for (const animal of this.animals) animal.mesh.userData.pettingLock = false;
        this.conversation.active = false;
        this.animals.length = 0;
        this.farmers.length = 0;
        this.hud.dispose();
    }
}

export { DEFAULT_DIALOGUE, insideHabitat };
