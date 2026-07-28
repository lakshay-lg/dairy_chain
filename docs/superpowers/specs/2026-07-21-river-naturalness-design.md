# River naturalness — design

Date: 2026-07-21
Status: implemented (see docs/superpowers/plans/2026-07-21-river-naturalness.md)

## Context

The editor river builder (`src/editor/river-network.js`) produces a channel of
constant width that runs in straight Hermite spans between authored nodes. It
reads as a canal, not a river. The request: rivers should curve and transition
smoothly, and should not hold one uniform width along their length.

The pieces needed already half-exist. Per-node width is authorable (`node.w`,
GUI "Selected Node Width") and is interpolated along an edge, and the path is
already a Hermite curve. What is missing is variation *by default* — today every
river is uniform unless every node is hand-tuned.

Decisions taken during brainstorming:

- Variation is **procedural**, driven by one dial, rather than new manual tools.
- It covers **width wander**, **meander**, and an **irregular waterline**.
  Asymmetric bank profiles on bends were considered and cut.
- The dial defaults to **0.5** (on), so a freshly drawn river already looks
  natural. `0` reproduces today's uniform channel exactly.

## Approach

Modulate the chain samples: in `rebuild()`, once `chainPoints()` has built the
branch polyline, displace sample positions and widths with noise before the
cross-section frames are derived from them. (The waterline jitter is the one
exception and lands slightly later — see Modulations for the exact ordering.)

Everything downstream already consumes per-sample position and width — the
mitred frames, the offset rings, the containment pass, the carve radius, the
collision corridors and the wading shelf — so all of it inherits the variation
without further change.

Two alternatives were rejected:

- **Varying inside `sampleEdge()`.** Each edge is sampled independently, so the
  variation would be discontinuous at every node. That is exactly the defect
  class removed earlier (per-edge ribbons disagreeing at a shared node).
- **Displacing in the shader.** Collision, the terrain carve and the bank
  geometry would not follow the water.

## Components

### `src/editor/river-noise.js` (new)

Deterministic value noise, sampled by **world XZ** — not by sample index and not
by arc length. This is load-bearing:

- Variation becomes a property of *place*, so dragging one node re-rolls only
  its own neighbourhood instead of reshuffling the whole river.
- Inserting or deleting a node does not shift everything downstream.
- Save and reload reproduce the river exactly.

Exports:

- `noiseXZ(x, z, frequency, seed) -> number` in `[-1, 1]`, smooth.
- `fbmXZ(x, z, frequency, seed, octaves = 3) -> number` in `[-1, 1]`.

No new dependencies; the same hash/value-noise construction already used by
`riverbank-texture.js` and `mountain-river-water.js`.

### `naturalness` setting

Added to `RIVER_DEFAULTS` as `naturalness: 0.5`, range `0..1`.

- `configure()` validates it with `safeNumber` and lists it among the keys that
  force a geometry rebuild.
- `toJSON()` / `load()` round-trip it with the other settings.
- `scene-editor.js` exposes it as **Naturalness** in the River Builder folder,
  beside Curve Smoothness, and syncs it in `syncRiverSettings` and
  `syncSettingsFromRiverData`.

At `naturalness === 0` every modulation below evaluates to identity, so the
current geometry is reproduced exactly. This is the regression escape hatch.

### Modulations in `rebuild()`

Applied per chain. **As implemented the order is: width wander, then meander,
then the shoreline jitter.** Wander and meander both run on the sample list
before `mitredFrames(centers)`, so the frames follow the meandered path.

Because wander runs first, meander reads the ALREADY-WANDERED width. The two are
therefore NOT independent: changing the wander clamp moves meander's `room` gate
with it. An earlier draft of this document claimed the opposite; the claim was
wrong and is corrected here.

The jitter acts on the offset rings, which are necessarily built after the
frames, and it must run **after** the containment pass — not before. Containment
touches the bank rings and never the water columns, so a jittered corner vertex
whose global nearest-centreline distance shrinks gets scaled by containment
while the water beside it does not. That breaks the weld at the sharpest corner:
measured bank-over-water went to 1.05% / 1.21% against a 1% cap, versus
0.19% / 0.71% with the jitter running afterwards.

**1. Width wander.** Multiplies each sample's `width`. Runs first.

- `width *= clamp(1 + naturalness * 0.4 * fbmXZ(x, z, 0.09), 0.6, 1.4)`.
  Frequency 0.09, not 0.035: the latter put width extremes ~4.8 channel widths
  apart, too gradual to read as variation.
- Clamped so the channel can neither invert nor pinch shut.
- Depth follows inversely via a per-sample bed-depth scale, so wide stretches
  read as shallow riffles and narrow ones as deeper pools. `bedY` is therefore
  computed from a per-sample depth, not the global `opts.bedDepth` scalar.
- Amplitude: `naturalness * room * min(0.22 * spanLength, 2.0 * width,
  curvatureCap)`, where `spanLength` is the length of the edge the sample
  belongs to and `width` is the sample's already-wandered width.
- **Room ramp.** `room` scales the amplitude to zero at or below 2 channel
  widths of run and to full strength at 6. Without it, one 20-unit river
  (9.9-unit arms on an 8.5-wide channel, already ~0.7% bank-over-water before
  meander exists) dragged the coefficient down 7x for every other river.
- **Curvature guard:** the amplitude is further capped so the added curvature
  cannot drive the local turn radius below the outer bank radius
  (`halfWidth + bankWidth`). Without this, meander would reintroduce the shard
  artifacts fixed earlier.

**2. Meander.** A lateral offset per sample. Runs after the wander.

- Direction: the perpendicular of the **un-meandered** polyline, captured before
  anything moves, so the offset never feeds back on itself.
- Taper: scaled to zero at each authored node and maximum mid-span, so the nodes
  you placed stay exactly on the centreline.

**3. Irregular waterline.** Radial jitter on the waterline rings.

- Higher frequency than the width wander, amplitude a small fraction of local
  width (`naturalness * 0.15 * halfWidth`).
- Sampled **independently per side**, so the two shores are not mirror images.
- Applied to the waterline rings only; the apron and mouth stay smooth so the
  terrain cut edge stays clean.
- Runs AFTER the containment pass — see the ordering note above.

## Invariants that must survive

All are already covered by `scripts/river-geometry-test.mjs`, so a regression is
visible rather than silent:

- The bank band around every interior node stays fully covered (no tearing).
- Inside the channel, the topmost surface is water — no above-water bank over
  the river.
- The carve radius is derived from the **actual emitted** outer ring, so the
  terrain cut follows the irregular shore automatically.
- The wading shelf and the collision corridors are built from the same rings and
  the same sample positions, so collision follows the meandered, varied channel.
- The containment pass must measure against the **local** half-width at the
  point a vertex is nearest to, NOT `max(halfWidth)` over the chain. The
  chain-maximum form was correct only while the width was constant; with width
  wander it pushes the waterline ring up to 0.8 units outside the real water
  edge at narrowed stretches, opening a dry sub-waterline moat over ~9.5% of a
  straight river's footprint at `naturalness: 0.5`. Found by the final review.

## Testing

Extend `scripts/river-geometry-test.mjs`:

1. Run **every existing case at three levels** — `naturalness` 0, 0.5 and 1 —
   asserting the same invariants at each. 1.0 matters because the GUI slider
   reaches it and because it is the only level where meander's curvature cap
   actually binds. The bends already in the
   suite (gentle, sharp 90°, short arms, asymmetric, S-curve, hairpin, tight
   zigzag) become the stress set for the new code.
2. **Identity at zero:** `naturalness: 0` must produce geometry identical to the
   current build, so the escape hatch is real.
3. **Variation is real:** at `0.5`, the ratio of maximum to minimum sample width
   along a river must exceed a threshold — otherwise the feature silently is not
   doing anything.
4. **Determinism:** building the same graph twice must produce byte-identical
   position buffers. This is what makes save/reload and node-dragging stable,
   and it is the property most likely to break silently.

Manual check on the real map: draw a two-node river and confirm it no longer
reads as a ruled line; drag one node and confirm the rest of the river does not
visibly reshuffle.

## Out of scope

- Asymmetric bank profiles on bends (steep outer cut, shallow inner shore) —
  considered and cut during brainstorming.
- Any change to how nodes are placed, selected or edited.
- The two known limits recorded in `ribbon-geometry.js`: hairpins tighter than
  the river is wide, and the rounded terrace at open river ends.

## Risk

Meander moves the channel *between* nodes. Nodes themselves stay on the
centreline, but water can drift by up to about two channel widths at
`naturalness: 0.5`. On a map where nodes were placed to line the river up
against specific terrain features, this will read as wrong. The dial is the
mitigation, and `0` restores the exact current behaviour.

## Note on version control

This repository is being kept deliberately uncommitted at the user's request, so
this document is written but not committed.
