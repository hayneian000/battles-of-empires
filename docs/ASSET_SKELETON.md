# Asset pipeline audit + shared skeleton contract

Lane R audit of how troops are built, what is already swappable, what
was standardized in this lane (safe refactors only), and what is debt.
Counts at main `e3ab056`: 117 unit defs, 21 authored kits, 17 hats,
14 weapons, 5 shields, 6 armor kinds, 13 poses.

## The pipeline as found

```
UnitDef (src/data/units/*)          stats + coat/legs/hat/shield/weapon colors
  -> kitFor (was units.ts)          authored Kit or synthesized Kit
  -> Kit (src/art/kits.ts)          one row per silhouette: colors + part choices
  -> buildSoldier / buildHorse      shared skeleton rig (src/art/art.ts)
       hatParts / torsoParts / buildShield / buildWeapon (equipment.ts)
  -> setPose(pose, t)               joint rotations, weapon-grip math
  -> flattenGroup                   rig -> one vertex-colored geometry
  -> soldierGeometry(kit, pose, phase)   cached merged geometry
  -> InstancedMesh per unit x 4 phase groups (units.attachUnitVisuals)
     + dead-pose mesh + riderless-horse mesh + render.ts role meshes
```

Everything is procedural primitives merged into vertex-colored
geometry (`src/art/geo.ts`: `P.*` part factories, `mergeParts`, one
Lambert material). No external model/texture assets exist; banners and
flags are canvas-drawn. That is the pipeline: **a new troop type is
data (a Kit row or just a UnitDef), never a new model file.**

Local space: soldier faces `-Z`, feet at `y=0`, ~1.95 tall before the
1.16 render scale. Weapons are built blade-up along `+Y` with the
grip at the origin; `setPose`'s `setBlade(A)` convention (blade angle
in body space, edge leading) is documented at the call site and is
load-bearing - do not re-derive it.

## Skeleton / rig contract (now explicit)

`buildSoldier(kit)` returns `{ group, kit, setPose, sockets }`:

| Node | Name | Carries |
|---|---|---|
| root | `soldier` | whole man (scale = kit.scale) |
| torso mesh | `socket:torso` | uniform: coat, armor overlay, crossbelt, cloak |
| head group @y1.66 | `socket:head` | `head` mesh + `hat` mesh |
| shoulder/elbow/hand L/R | `armL.shoulder` ... `socket:handL/R` | weapon in handR |
| hip/knee L/R | `legL.hip` ... | legs/boots |
| shield group | `socket:shield` | shield (null socket when `none`) |

`buildHorse(kit)` returns `{ group, setGait, saddle, rider }` with
`socket:saddle` at the rider seat; the rider rig is a child of the
saddle socket. Node names mirror socket keys, so
`group.getObjectByName('socket:handR')` works on any rig. Poses are
the 13-value `Pose` union; animated poses bake at phase-group offsets
(`POSE_FREQ` must stay in sync with render.ts `cycleW` - pinned by
`tests/animation-units.test.mjs`).

## Swappable parts (catalogs)

A Kit is the skeleton plus one choice per catalog plus colors:

- **Head**: `HAT_KINDS` (17) via `hatParts(kind, color, facings)`,
  plus skin tone + optional beard (kit-id gated in buildSoldier).
- **Uniform**: coat/facings/legs colors, `ARMOR_KINDS` torso overlay
  (none/lorica/mail/plate/cuirass/coat), crossbelt, cloak.
- **Weapon**: `WEAPON_KINDS` (14) via `buildWeapon(kind)`.
- **Shield**: `SHIELD_KINDS` (5) via `buildShield(kind, color)`.
- **Horse**: coat color, mounted flag, saddle blanket = kit coat.

Catalogs are now const arrays the types derive from
(`HAT_KINDS`/`SHIELD_KINDS`/`ARMOR_KINDS` in kits.ts,
`WEAPON_KINDS` in equipment.ts), so editors/tests enumerate parts at
runtime. `validateKit(kit)` checks catalog membership + color ranges.

Resolution: `kitFromUnitDef(defKey, def)` (moved from `units.kitFor`,
which now delegates) returns the authored kit from `KIT_ID_BY_DEF`
when mapped and mounted-ness agrees, else synthesizes one from the
def's own hat/shield/weapon/colors. All 117 defs resolve; 21 defs sit
on authored kits, the rest synthesize - adding a def needs no art
work, adding a signature silhouette is one `KITS` row + one mapping
entry. Pinned in `tests/asset-skeleton.test.mjs`.

## Safe refactors shipped in this lane

1. **Geometry cache key = full kit signature.** `soldierGeometry`
   keyed on `kit.id:pose:phase`; swapping a hat/coat/weapon on a
   same-id kit silently returned the old geometry - fatal for a
   swappable-parts pipeline. Now `kitSignature(kit)` (every visual
   field) keys the cache. Test pins swap-changes-geometry and
   identical-kit cache hit.
2. **Rig sockets + node names** (above), rider parented to the saddle
   socket (identical world transform).
3. **kitFor moved to art/kits.ts** as `kitFromUnitDef` + exported
   `KIT_ID_BY_DEF`; units.ts keeps the entry point.
4. **Part catalogs as const arrays** + `validateKit`.
5. **Art internal imports carry `.ts` extensions** (as data/ already
   did), so the whole art tree is node-importable and unit-testable
   without a bundler. `allowImportingTsExtensions` was already on.

No visual output changes intended; geometry is byte-identical for
existing kits (same builders, same seeds).

## Debt / stretch (not touched, integrator calls)

- **Legacy part instancing is dead weight.** `scene.buildSoldierMeshes`
  still builds 36 `G.parts` InstancedMeshes (torso/head/limbs/hats/
  shields/weapons/horses, sized total men) and `attachUnitVisuals`
  colors them, then hides them (`visible=false`); `renderMen` still
  writes their matrices every frame. It also has no `wep_pike` mesh
  (falls back to sword). Removing it touches scene/render/units/core
  (`G.parts`, `usedPartKeys`, `renderIdx`) - a perf lane, not a safe
  drive-by. Estimated win: 36 draw-call-free but matrix-written
  instanced meshes per battle.
- **Shared red/blue kits**: grenadier/hussar/cuirassier kits are one
  blue-coat kit mapped from both Red and Blue defs. Fix is two more
  KITS rows + mapping split; visual change, needs Ian's eye.
- **Dead Kit fields**: `plume` and `commander` are authored but never
  read (commander size comes from `scale`). Either wire plume into
  hatParts or drop the fields.
- **Beard/sash flavor is kit-id gated** in buildSoldier/torsoParts
  (`vlad/stephen/hajduk/falxman`, `hajduk/janissary`) instead of Kit
  fields. A `beard?: boolean` / `sash?: number` field would finish
  the data-driven story.
- **Two hat vocabularies**: UnitDef `HatType` (9, legacy parts era)
  vs Kit `HatKind` (17); `HAT_FROM_DEF` bridges them lossily
  (helmet -> greatHelm for everyone synthesized). Collapsing to
  HatKind in UnitDef is a data-wide edit.
- **No per-man part variation** beyond tint/phase: every man in a
  unit shares kit geometry per phase group. Head/hat swaps per man
  would need either more phase groups or split instancing
  (body mesh + head mesh), a render-architecture change.
- `kitTriCounts`/`equipmentTriCounts` exist but nothing calls them;
  wire into a QA probe if tri budgets become a gate.
