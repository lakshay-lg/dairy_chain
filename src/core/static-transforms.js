/**
 * Opt placed world geometry out of per-frame matrix recomposition.
 *
 * `Object3D.updateMatrixWorld` recomposes an object's local matrix from its
 * position/quaternion/scale on every frame while `matrixAutoUpdate` is true.
 * The main map keeps thousands of objects in the graph and virtually all of
 * them are placed once at load and never move again, so that work is pure
 * overhead — it showed up as the largest single cost inside `renderer.render`.
 *
 * Freezing is deliberately conservative: anything skeleton-driven, flagged by
 * `userData.dynamicTransform`, or vetoed by the caller keeps its automatic
 * updates, and so does everything beneath it. Editors call `thawTransforms`
 * before handing an object to TransformControls.
 */

/** Objects (and their subtrees) carrying this flag are never frozen. */
export const DYNAMIC_TRANSFORM_FLAG = 'dynamicTransform';

function isSkeletonDriven(object) {
    return Boolean(object?.isBone || object?.isSkinnedMesh);
}

function countSubtree(object) {
    let total = 0;
    object.traverse(() => { total += 1; });
    return total;
}

/**
 * Bake `root`'s current placement, then disable automatic matrix updates on
 * every static descendant.
 *
 * Must run *after* placement — the matrices captured here are what the object
 * keeps for the rest of its life.
 *
 * @param {import('three').Object3D} root
 * @param {{ isDynamic?: ((object: import('three').Object3D) => boolean) | null }} [options]
 * @returns {{ frozen: number, skipped: number }}
 */
export function freezeStaticTransforms(root, { isDynamic = null } = {}) {
    if (!root) return { frozen: 0, skipped: 0, pruned: 0 };

    // Placement has to be resolved into matrixWorld before anything stops
    // maintaining it, otherwise frozen objects keep a stale transform.
    root.updateMatrixWorld(true);

    let frozen = 0;
    let skipped = 0;

    const visit = (object) => {
        if (
            isSkeletonDriven(object) ||
            object.userData?.[DYNAMIC_TRANSFORM_FLAG] === true ||
            isDynamic?.(object) === true
        ) {
            skipped += countSubtree(object);
            return false;
        }
        object.matrixAutoUpdate = false;
        frozen += 1;
        let allFrozen = true;
        for (const child of object.children) {
            if (!visit(child)) allFrozen = false;
        }
        return allFrozen;
    };

    // Clearing matrixAutoUpdate only skips the local compose — `updateMatrixWorld`
    // still walks the subtree, and an ancestor that recomposes each frame sets
    // matrixWorldNeedsUpdate, whose `force` then rebuilds every descendant's world
    // matrix anyway. Pruning the walk is where the saving actually comes from.
    // Only fully-frozen top-level children are pruned, and the root itself stays
    // walkable so systems that parent into it later still update normally.
    let pruned = 0;
    for (const child of root.children) {
        if (visit(child)) {
            child.matrixWorldAutoUpdate = false;
            pruned += 1;
        }
    }
    root.matrixAutoUpdate = false;
    root.matrixWorldNeedsUpdate = false;
    frozen += 1;

    return { frozen, skipped, pruned };
}

/**
 * Stop the root of the graph from dirtying itself every frame.
 *
 * A `Scene` never moves, but it is created with `matrixAutoUpdate` on, so each
 * frame it recomposes its (identity) matrix, flags `matrixWorldNeedsUpdate`, and
 * forces a world-matrix rebuild through the entire graph — which cancels out any
 * freezing done further down. Its dynamic children are unaffected: each one
 * still recomposes itself and forces its own subtree.
 */
export function freezeSceneRoot(scene) {
    if (!scene) return false;
    scene.updateMatrixWorld(true);
    scene.matrixAutoUpdate = false;
    scene.matrixWorldNeedsUpdate = false;
    return true;
}

/**
 * Restore automatic matrix updates for `object` and everything under it, so a
 * previously frozen node can be moved again (scene editor selection, a prop
 * that becomes animated, a facility root that gets re-placed).
 */
export function thawTransforms(object) {
    if (!object) return 0;
    let thawed = 0;
    object.traverse((node) => {
        node.matrixAutoUpdate = true;
        node.matrixWorldAutoUpdate = true;
        node.matrixWorldNeedsUpdate = true;
        thawed += 1;
    });
    // A thawed object is unreachable if any ancestor was pruned from the walk,
    // so re-open the chain back up to the scene root.
    for (let node = object.parent; node; node = node.parent) {
        node.matrixWorldAutoUpdate = true;
    }
    return thawed;
}
