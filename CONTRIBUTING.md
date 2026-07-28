# Contributing

## Branches and commits

- Keep `main` in a runnable state.
- Create a short-lived branch for each change, such as
  `perf/river-batching` or `fix/editor-camera-zoom`.
- Prefer focused commits that describe the outcome:
  `perf: batch river bank material groups`.
- Do not commit generated exports, dependency directories, browser traces,
  credentials, or local environment files.

## Before committing

Run the project check and the tests related to the changed system:

```sh
npm run check
npm run test:graphics
npm run test:collision
```

The complete list of checks is documented in `README.md`. New behavior should
include or update a repeatable test whenever practical.

## Scene and asset changes

- `public/assets/scene-edits/*.json` is authoritative editor data and belongs in
  Git when the scene change is intentional.
- Root-level `scene.glb` and `scene.gltf` files are generated exports and are
  ignored.
- Avoid keeping backup or copied production assets in `public/assets`; Git
  history already provides versioning.
- Record why a model or texture changed in the commit message. Include its
  source file or export settings in the project documentation when relevant.

The project currently stores binary assets as ordinary Git objects because Git
LFS is not installed. Before frequently revising the GLB and texture library,
install Git LFS and migrate the binary patterns listed in `.gitattributes`.

## Suggested workflow

```sh
git switch -c perf/short-description
npm run check
git add --patch
git commit -m "perf: describe the measured improvement"
```
