# Three.js Farm Scene

An interactive third-person farm sandbox built with Three.js. The current scene combines GLB environments with code-driven player movement, collision, weather, procedural water, animated animals, instanced crops, windmills, and ambient VFX.

## Run locally

```powershell
npm install
npm run dev
```

Open `http://127.0.0.1:4173`. The Three.js and lil-gui browser modules are currently loaded from unpkg, so the first page load requires internet access.

The game opens directly in the map with a brief, optional controls hint on your first visit. **Esc → How to play** reopens the guide. New sessions start at noon with a 48-minute day/night cycle; real-clock lighting remains available in the debug controls.

Useful checks:

```powershell
npm run check
npm run test:collision
npm run test:buddy
npm run test:avatar
npm run test:graphics
npm run test:interior
npm run test:road
npm run test:river
npm run test:smoke
```

## Controls

- `W`, `A`, `S`, `D`: move relative to the camera
- `Shift`: run
- `Space`: jump
- `B`: toggle the buddy between following and waiting
- `C`: open or close the Character Studio
- Mouse drag: orbit camera
- `Shift+G`: toggle debug/edit mode
- **Editor Mode → NPC Navigation** (off by default): search, move, and set the facing of animation points. Save directly into the project; saved layouts load automatically in gameplay. See [navigation authoring](docs/npc-navigation-editor.md).
- In **World, Road & River Editor**, choose item, road, or river authoring modes
- Item edit: click a mesh; `T`, `R`, and `S` select translate, rotate, and scale
- Placeable bridge: under **Placeable Arch Bridge**, use **Add at View Center**. It is selected automatically; `T` moves it, `R` rotates it, and `S` scales its span (X), height (Y), and width (Z). It is saved with the current scene and participates in collision/export.
- Editor camera: a fully separate, per-scene remembered camera; left-drag orbits, right-drag pans, and the wheel performs stable target-centred zoom. Play mode's follow camera is never modified.
- **Top View / Frame Scene**: fit the active world into an overhead road-building view
- Road build: click terrain to place/connect nodes; use the GUI for style, surface, bridge, width, and snapping. Completed edits rebuild collision, so raised bridge decks and approaches are walkable immediately.
- River build: successive clicks on the exact `Ground` mesh draw a directed river; other objects and empty space are ignored
- River edit: move/delete nodes, select a branch to change Muddy/Terrain banks, or reverse that branch's visual flow direction
- **Save This Scene** writes scene-specific JSON when running the local dev server; source GLBs are never overwritten
- `P`: print the player position

### Mobile / touch (Android)

On a touch device the game auto-switches to touch controls (desktop keyboard/mouse is unchanged):

- **Left thumb:** drag anywhere on the left ~40% of the screen for an analog movement joystick
- **Right side:** drag to orbit the camera
- **RUN** / **JUMP** buttons: bottom-right
- **⚙ button** (top-right): toggle debug/edit mode
- In item-edit mode, on-screen **T / R / S** set translate/rotate/scale and **P** prints the player position
- Resolution is preset/DPI-capped for performance; **Graphics Quality** also exposes a manual Resolution Scale

To open the scene on a phone, run `npm run dev` and browse to `http://<your-computer-LAN-IP>:4173` from a device on the same Wi-Fi.

## Player appearance

Open **OUTFITS** in the top-right corner or press `C` to choose the untouched
male **Base Template**, **Dairy Field Uniform**, **Factory Staff**, or female
**Factory Supervisor**. The selection previews in place and persists in local
storage; older palette-only outfit IDs migrate to the nearest fitted outfit.

Each uniform is a separate vertex-coloured skinned mesh bound to its matching
33-bone PLANAR skeleton. Dairy and Factory Staff use the 2,426-triangle male
garment; Factory Supervisor uses a separately fitted 2,398-triangle female
garment plus the existing lightweight hair and eye features. The male and female
rigs are loaded only when first requested, cached afterward, and only the visible
rig's animation mixer is updated.

Outfits reuse the existing locomotion and specialist animations and do not
change the player collider. A reversible secondary-UV mask hides the body only
beneath the active garment, while both source body meshes and their production
GLBs remain unchanged. Factory `worker` and `technician` NPC profiles use the
male Factory Staff garment, female laboratory staff use the separately fitted
female version, and `supervisor` uses the female Supervisor garment. Couriers
and transport drivers use a high-visibility orange-and-navy Delivery uniform.
All seven MPP interior actors now select named fitted roles instead of anonymous
body-colour palettes. Runtime helpers remain available:

```js
openCharacterCustomizer();
setPlayerAppearance({ outfit: 'dairy' });
setPlayerAppearance({ outfit: 'factory' });
setPlayerAppearance({ outfit: 'supervisor' });
setPlayerAppearance({ outfit: 'base' });
getPlayerAppearance();
```

## Buddy companion

The buddy walks and runs through the same world collision as the player, follows at a configurable distance and side offset, waits on command, and can lead the player to a destination without getting too far ahead. Open **Buddy Companion** in the `Shift+G` debug panel to enable/disable it, tune its speeds and follow slot, or enter a world `X/Z` destination.

The movement controller is separate from the current code-built character, so an authored buddy GLB can replace the visual later without rewriting follow or guide behavior. Runtime helpers are also available for quests and scripted processes:

```js
buddyFollow();
buddyWait();
buddyGuideTo(x, z, 'Feed storage');
buddyGuideToMarker('milking_station');
getBuddyState();
getBuddyGuidePoints();
```

For future interiors, add empty objects to the interior GLB with names beginning `BUDDY_GUIDE_`, for example `BUDDY_GUIDE_milking_station`. Guide points are rediscovered whenever an environment or interior becomes active. During an enter/exit transition the buddy is hidden and suspended; when the transition finishes it is placed beside the player on the active floor and resumes following. Interior process code can therefore call `buddyGuideToMarker('milking_station')` without depending on the exterior scene coordinates.

## Facility interiors

The default Optimized Main Map has enterable MCC, Cold Storage/DC, and MPP facilities.
The archived Original Main Map is hidden from the standard scene selector; enable
**Experimental Maps** in the Environment debug folder to make it selectable.
Their exterior cores stream near the player; crossing the named gate swaps the
full exterior environment for one complete interior visual.
`window.getFacilityInteriorState()` reports the registered gates, transition
state, active interior, collider/anchor counts, opened passages, and loaded
files. Run `npm run test:interior` for the headless asset-contract, navigation,
and enter/exit lifecycle checks.

For a quick development preview after the current scene has finished loading,
run one of:

```js
await __enterFacilityInterior('mccInterior');
await __enterFacilityInterior('coldStorageInterior');
await __enterFacilityInterior('mppInterior');
```

Return with `await __exitFacilityInterior()`. Normal gameplay still enters only
by crossing the streamed exterior gate.

The finalized full interior visuals have these triangle budgets:

| Facility | Full visual |
| --- | ---: |
| MCC | 37,840 |
| Cold Storage/DC | 247,080 |
| MPP | 293,740 |

Facility core files are runtime-only and never rendered. Their collider,
trigger, interaction, pivot, and process-flow helper meshes remain available
to gameplay systems without appearing in the scene. The MCC visual contract
also hides the front ceiling, rear ceiling, height-transition slabs, and stale
pre-V3 process-equipment boxes so the third-person camera retains an
unobstructed view. Its expanded dispatch area receives tight replacement
colliders around the trough, pump, filter, plate exchanger, and horizontal
dispatch tank; thin process pipes intentionally remain non-colliding.

The MPP cold room is reachable through an initially-open airlock: the two
authored door colliders and their matching visual leaves/proxy are disabled
together by the MPP asset contract. The pivots remain available for a future
animated door interlock. Interior quality and device-memory settings do not
select alternate interior assets; LOD remains exclusive to exterior facilities.

### MCC collection workflow

The MCC runs a continuous collection cycle with one alternating male/female
farmer, two laboratory technicians, and a seated supervisor. Each farmer brings
a randomized one-to-three-can batch on a trolley, weighs it collectively, and
waits while the two-sample workflow runs. Technician 2 starts the analyzer branch
as soon as Technician 1 places its beaker, while Technician 1 continues colour,
aroma, and clean-spoon tasting checks. Both branches currently pass; only then
does the farmer pour every can into the dump tank and leave for the next cycle.

NPCs follow authored clear lanes and expose moving blockers to the player. An
NPC pauses when the player occupies its swept path, and continuous circle tests
prevent fast player motion from tunnelling through an NPC, the supervisor chair,
the milk trolley, or the dispatch tanker.

After leaving the MCC, dispatch loads `MPP_TANKER_01` from the shared MPP vehicle
GLB, parks it outside the MCC, sounds a synthesized horn when the player
approaches, and follows the authored road chain to the MPP. Runtime probes are `getMCCProcessState()`,
`getMCCDispatchState()`, `setMCCProcessTimeScale(value)`, and
`setMCCDispatchTimeScale(value)`. Run `npm run test:mcc` for the asset contract,
complete approved batch, continuous dynamic collision, and MCC-to-MPP dispatch
checks.

Cold Storage/DC also starts with its reception-to-cold-room gate open. The
authored core contains a solid partition collider behind that gate, so the
runtime replaces it with a side wall and header that preserve the room boundary
while leaving a 2.92 m walkable opening. Dock 03 is the visible exterior exit:
the closed sectional-door collider and visual are disabled, and the authored
exit trigger is repositioned into that doorway. Interior exits test the player
capsule, not only its centre point, so walking through Dock 03 reliably returns
to the exterior.

## Graphics quality

Open `Shift+G` → **Graphics Quality** and choose:

- **Auto**: detects software or integrated rendering, approximate memory/CPU class, and touch devices.
- **Compatibility**: intended for browser software rendering or computers without a dedicated GPU. It uses a low internal resolution, 30 FPS rendering, no cel shading, no shadows or decorative VFX, minimum precipitation, distant model LODs, and reduced vegetation.
- **Low-end**: 30 FPS, low resolution, two-band material cel shading, no post-processing or shadows, sparse weather, cheaper LODs, and reduced effects.
- **Mid-range**: 60 FPS, 1× resolution, three-band material cel shading without post-processing, 1024px hard shadows, medium weather/VFX, and middle LODs.
- **High-end**: display-rate rendering, four-band material cel shading, screen-space outlines, up to 2× device resolution, 2048px soft shadows, full weather/VFX, and the closest available LODs. Touch devices render the outline pass at 75% of the desktop profile's post-process resolution.

Cel shading and outlines also have independent **Auto**, **Off**, and manual
controls in the same folder. **Abeto-style Cel** is a second, optional cel
model based on the recovered Messenger/Abeto material shader: it makes one
soft directional light/shadow cut, derives a cooler half-value shadow from the
surface colour, and retains a small specular accent. It defaults to **Off**, so
the existing luminance-band shader is unchanged. Turning it on temporarily
holds the selected band count instead of stacking both cel models; turning it
off restores the existing cel setting. Its **Auto** mode enables it for
mid-range and high-end profiles, while leaving low-end and software profiles
off. **Cel Outlines** remains a separate option and can be combined with either
cel model.

These choices are stored in `localStorage`. Startup overrides include
`?graphics=high&cel=4&abeto=on&outlines=on`. Runtime helpers are
`setGraphicsQuality('low')`, `setCelShading('3')`,
`setAbetoCelShading('on')`, `setCelOutlines('off')`, and
`getGraphicsState()`.

These presets do not require redesigning the current models. They primarily reduce pixels, shadows, effects, animation, and select existing LODs. For a large production world, separate low-poly LOD models and compressed/resized textures are still the next major memory and loading optimization. Three.js uses WebGL, so a machine with no hardware GPU can run only if its browser supplies software WebGL; if WebGL itself is unavailable, the 3D game cannot render and shows a compatibility message.

## Dynamic advertising billboards

The Optimized Main Map has exactly four runtime advertising billboards: one
outside each of Cold Storage, MCC, and MPP, plus one beside the city parking
district. Open `Shift+G` → **Dynamic Advertising Billboards**. Every billboard
has its own **Enabled**, **Sample Resolution**, and **Cycle Resolution**
controls. The bundled generated samples cover landscape `1920×1080`, square
`1200×1200`, portrait `1080×1920`, and ultra-wide `2560×720`.

The panel does not stretch media into a fixed rectangle. It reads the source's
real pixel width and height, preserves that aspect ratio, fits it into a safe
maximum `12×7 m` footprint, and rebuilds the backing, border, posts, and
footings around the resulting dimensions. The debug panel reports both the
source resolution and physical panel size. GPU uploads are independently
capped by graphics profile (`512`, `768`, `1024`, or `2048` maximum pixels per
edge), so a large campaign image does not automatically consume its full source
resolution on a low-end Android device.

Public/signed media URLs can already be applied at runtime:

```js
getBillboardState();
setBillboardVisible('mcc', true);
setBillboardSample('mcc', 'portrait');
await setBillboardImage('city', 'https://cdn.example.com/campaign.jpg');
await setBillboardVideo('mpp', 'https://cdn.example.com/campaign.mp4', {
  muted: true,
  loop: true,
  autoplay: true,
});
```

Valid IDs are `coldStorage`, `mcc`, `mpp`, and `city`. Remote servers must allow
CORS. Video uses `THREE.VideoTexture`, is inline/muted by default for browser
autoplay compatibility, preserves `videoWidth/videoHeight`, and is stopped and
released during scene changes. A production campaign API should return a media
type, signed/CDN URL, optional poster, duration, and targeting metadata; the app
can then route that response to `setBillboardImage` or `setBillboardVideo`.

## River builder

Toggle debug mode with `Shift+G`, then use the editor mode menu:

1. Choose **Build Rivers** and click the exact scene mesh named **Ground** to place controls. Props, roads, the embedded waterfall terrain, and empty space are ignored; there is no fallback placement plane. River ends and tributary junctions are exact anchors, while ordinary interior controls guide a quadratic Bézier spline without forcing the channel through a sharp corner. Clicking an existing control joins the network, so a new chain can become a tributary.
2. Use **Move River Nodes** or **Delete River Nodes** for topology edits.
3. Use **Select River Branch** to highlight the maximal chain between endpoints/junctions. The River Builder panel can switch that branch between **Muddy** and **Terrain** banks or reverse its direction.
4. Use **Save This Scene**. The editable graph is stored in the active scene's JSON; it never modifies the source GLB.

Defaults are width `6`, bank width `1.25`, bank drop `0.5`, naturalness `0.5`, visible bed depth `0.75`, water lift `0.03`, knee-depth shelf `0.40`, curve smoothness `16`, and visual flow `0.09`. Flow accepts `-0.25` to `0.25`; negative values reverse the animation and zero is still water. Flow is visual and never pushes the character.

**Naturalness** (`0`–`1`) drives procedural variation: the channel widens and narrows along its length, wanders around the Bézier base curve, and its shoreline breaks off a perfect parallel offset into small coves and points. Depth follows width inversely, so wide stretches read as shallow riffles and narrow ones as deeper pools. River ends and tributary junctions stay on the centreline; degree-two controls sit off the curve and pull it smoothly around corners. Set Naturalness to `0` for a uniform channel of constant width while retaining the Bézier smoothing.

The variation is keyed to world position, so it is stable: dragging one node re-rolls only its own neighbourhood, and saving and reloading reproduces the same river exactly.

Rivers are cut into the designated **Ground** mesh rather than laid on top of it. **Bank Drop** sets how far the water surface sits below ground; the corridor is then subdivided out of that mesh's rendered geometry so the sunken water is visible, and the channel walls slope from the cut edge down to the bed. No other object is ever submitted to the render or collision carve, including legacy endpoint surface paths stored before this restriction existed. There is no raised mud shoulder — terrain runs straight into the water, and the walls take the Ground mesh's own vertex colour, darkening with depth. Source GLB geometry is never modified: the carve swaps in a generated copy and restores the original when the river is cleared or the scene detaches.

Carving is expensive, so it runs on the debounced change hook that also rebuilds the world collider — never per drag frame.

Terrain banks clone the material slot from **Ground** and use world-projected bank UVs. If that material is unavailable after a GLB re-export, the branch falls back to Muddy with an editor warning. Collision cuts are likewise restricted to Ground and the river corridor; generated invisible shelves become the knee-deep walking surface while buildings, waterfall terrain, and unrelated meshes keep their collision.

River-bank triangles are reordered by material after generation. All
non-contiguous bands using the same material therefore share one geometry group
and one draw call; river length and smoothness no longer multiply bank draw
calls. A typical Terrain-bank river uses one water draw plus one draw each for
Ground, shoreline and bed.

Loading a saved scene reapplies the rendered Ground carve before collision is
rebuilt, so a recessed river cannot remain hidden beneath the uncut terrain.
When both project-file and browser-local scene data exist, a newer local
payload may still supply normal edits, but an empty local road or river graph
cannot silently replace a non-empty Git-tracked graph.

The merged Original Main Map is missing the authored MainPool and SecondaryPool
water trigger meshes from the standalone Mountain River asset. Runtime setup
reconstructs a lower-pool gameplay volume from
`RT_WaterSurface_LowerPool`, producing the same invisible collision bed at
`0.40` world units below the surface. The player therefore wades at no more
than knee depth at the base of the waterfall.

**Download Edited GLB** includes visible water, banks, and bed, substitutes a portable standard water material during export, and omits node gizmos, ripple helpers, and collision shelves. Scene JSON remains the authoritative editable format.

## Project layout

- `src/`: active application source
- `public/assets/`: models and textures used or retained by the active project
- `scripts/`: local server and verification commands
- `tools/`: standalone asset-authoring/viewer pages
- `archive/`: preserved experiments and earlier prototypes
- `implementation.md`: detailed architecture, runtime flow, coordinates, asset notes, and known limitations

Read [implementation.md](./implementation.md) before adding a feature; it is the maintained project context checkpoint.
