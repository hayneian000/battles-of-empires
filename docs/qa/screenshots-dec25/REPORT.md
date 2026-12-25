# Screenshot and mobile proof sweep, Dec 25 2026

**Tested commit:** `614eda69ab9431bba9d5cd04f9da96850e2be849` (`agent/review-dec24`), production build, unmodified.
The branch did not move during the sweep, so no screenshot predates an Agincourt change. `agent/agincourt-readability` was not merged when this was shot; reshoot Agincourt after it lands.

**Verdict:** desktop is playable with UI defects. Phone play is not ready: the selected-unit panel is broken in both orientations, and several tray buttons cannot be tapped.

## Coverage

- 45 runs: Posada, Targoviste, Calugareni, Plevna, Agincourt, custom and siege on both sides, plus the test Field Battle (one side only), each at three sizes.
- Desktop 1366x768. Mobile landscape 844x390. Mobile portrait 390x844. Tray and panel geometry was also measured at 1440x900, 1920x1080, 375x667 and 932x430.
- 2,607 control checks. Zero console or page errors in the 45 runs.
- Custom, test and siege have no briefing screen. Custom has a setup screen instead.

### How it was run, and the limits

- Real Chromium, the actual game, real mouse clicks and touch taps at each control's centre. Phones are Chromium emulation, **not iOS Safari**. A real iPhone check is still needed.
- Rendering was in software, so nothing here says anything about frame rate. Frames were rendered on demand and battle time was fast-forwarded with the game's own fixed-step simulator.
- Where armies had not met, one "advance" order was given to the player's army through the game's QA hook.
- Mid-battle controls below the panel fold were scrolled into view before tapping. Formation choices were set through the page's select element, not the phone's native picker.
- Results: the eight desktop side-A runs played to a natural end. All other results screens were forced through the QA hook and say "Test finish."; ignore their winner and casualty numbers.
- Rotation was a viewport change, not a physical device. Pinch, twist, drag-to-place and long-press formation drag were not tested.

### File names

`<battle>-<side>-<device>-<stage>.webp`. Side `a` is the first faction (Wallachia, Romania, England, Redcoats, besiegers), `b` the other.
Stages: `1menu`, `2briefing` / `2setup`, `3deployment`, `4battle-start`, `5mid`, `5panel`, `5statcard`, `6pause`, `6help`, `7closeup` (desktop), `8rotated` (mobile), `9results`.
`*-extra-*` are targeted follow-ups. `ANNOTATED-*` images are marked up, and each names its clean original in the corner.

## Defects, ranked

Lanes: **UI** = hud.ts, menu.ts, stat-card.ts. **CSS** = index.html (integrator owned). **Render** = scene/render/art. **Movement**, **Posada**, **Targoviste**, **Calugareni/data** as named.

### High

| ID | Battle | Device | Screenshot | What is wrong | Lane |
|---|---|---|---|---|---|
| D01 | All | Both phone sizes | `custom-a-portrait-5mid-selected`, `posada-b-landscape-5mid-selected`; annotated `ANNOTATED-D01-portrait-panel`, `ANNOTATED-D01-landscape-panel` | Selected-unit panel is broken. Order buttons are squeezed to 32 to 35px wide with labels stacked letter by letter. The formation dropdown runs off the panel edge. The men/morale area is 0px high in landscape and 17px in portrait. The panel covers the top bar. Likely cause: the coarse-pointer rule `#orderBtns{display:grid;grid-template-columns:repeat(3,1fr)}` still targets loose buttons, but the panel now holds labelled groups. | CSS / UI |
| D02 | All | Landscape | `custom-a-landscape-5mid`; `ANNOTATED-D02-landscape-tray` | Tray layout collapses. Zoom out sits under the deselect X and cannot be tapped. Melee, Missile and Cav filters are cut off. Only about 1.3 unit cards show beside a large empty area. Likely cause: the landscape `.tray-foot` grid areas never got the new camera (`cam`) and `clear` areas. | CSS |
| D03 | Plevna side b (also blocked in custom and test) | Landscape | `plevna-b-landscape-3deployment-selected`; `ANNOTATED-D03-start-covers-autodeploy` | With a unit selected, the sticky Start Battle button covers the controls under it. In Plevna, tapping where Auto-deploy sits **started the battle**. In custom and test, Auto-deploy and Historical could not be reached without scrolling the panel. | CSS / deployment |
| D04 | All | Portrait | `custom-a-portrait-5mid`; `ANNOTATED-D04-portrait-tray` | Collapse-tray is hidden under zoom out, and the general medallion is under the deselect X. Neither can be tapped at its centre. Also true at 375x667. | CSS |
| D05 | Plevna side a | Seen on desktop; simulation, so any size | `plevna-extra-drift-overview`, `plevna-extra-drift-focus`; both annotated | After an army-wide order onto the nearest Ottoman position, each unit's centre walks away while its men stay put. After 60s, 4th Division's centre was about 76m from its men. Focus then shows empty grass, the unit reads "Running", and eight infantry units were affected. Not reproduced with idle units, a single-unit move, or in the other battles checked. Likely connected to orders onto earthworks. | Movement / earthworks |
| D06 | Posada side a | Any | `posada-a-desktop-9results` | Wallachia loses in 43 to 48 seconds because King Charles walks out, with the player idle or ordered to advance, still holding about 535 of 543 men. Target is 5 to 10 minutes and winnable. | Posada |
| D07 | Targoviste | Any | `targoviste-a-desktop-9results` (side a) | An idle Ottoman player loses in 22 seconds. As Wallachia, giving only an advance order ran to 11:00 and a dawn defeat. Target is 2 to 4 minutes. | Targoviste |

### Medium

| ID | Battle | Device | Screenshot | What is wrong | Lane |
|---|---|---|---|---|---|
| D08 | All | Desktop, portrait | `agincourt-a-desktop-5mid-selected`; `ANNOTATED-D08-desktop-cards-panel` | Unit card men and morale bars shrink to under 1px of fill and read as black lines. The unit portrait is 3px tall at 1366x768, 12px in portrait and 0px at 375x667. Likely cause: flex children shrinking inside a fixed-height card. | CSS |
| D09 | All | All | `plevna-a-desktop-5mid-selected`; `ANNOTATED-D09-D10-desktop-panel` | Formation dropdown is fixed at 78px, so it reads "Line - 6" or "Line - fu". Stable, but unreadable. | CSS / UI |
| D10 | All | All | same as D09 | Selected panel shows men twice (48/91 and 53%) and morale twice (star 62 and bar 62). A long state squeezes the unit name to "L" or "Foot...", as in `custom-a-desktop-5mid-selected`. | UI |
| D11 | All | All, worst on phones | `custom-a-desktop-5statcard-artillery`, `custom-a-portrait-5mid-selected`; `ANNOTATED-D11-toasts-cover-card` | Toasts and the advisor cover the selected panel and stat card, hiding the name, health and some buttons. | UI / CSS |
| D12 | See screenshots | Phones; siege on desktop | `siege-a-desktop-4battle-start` vs `siege-a-desktop-5mid`; `custom-a-portrait-4battle-start` vs `custom-a-portrait-5mid` | Top bar resizes mid-battle. All phone runs except Targoviste: it shrinks when the objective hides after 25s. Custom, test and siege portrait: "(19 routing)" pushes the clock onto a second line. Siege desktop: 73.5px grows to 89.8px. Targoviste side b landscape: 114px grows to 130px. | UI / CSS |
| D13 | All | All | `posada-a-desktop-0menu-top`, `posada-a-desktop-6pause`, `custom-a-desktop-5statcard-artillery`; `ANNOTATED-D13-menu-debug-text` | Developer text in player UI: "Debug URL: ?arena&a=legionary..." and "defs" on the menu, "Debug overlay: OFF" and an fps counter on the pause sheet, and "derived display only, no sim bonus" on the stat card. | UI |
| D14 | Plevna | All | `plevna-extra-white-object`; `ANNOTATED-D14-plevna-white-bush` | A bright white, uncoloured bush-shaped object stands in front of the redoubts. | Render |
| D15 | Calugareni side b | Desktop, close zoom | `calugareni-b-desktop-7closeup-own-front`; `ANNOTATED-D15-arrow-slabs` | Wide dark translucent slabs cross the ground and sky while archers fire. They look like arrow trails drawn far too thick up close. | Render |
| D16 | Posada side b | All | `posada-b-desktop-extra-blank-formation` | Formation dropdown is blank for Hungarian Archers and Crossbowmen. They start in column, which those unit types do not list. No other in-scope unit does this. | Posada / data |
| D17 | Agincourt, Posada, custom | Desktop | `agincourt-a-desktop-7closeup-enemy`, `posada-a-desktop-5mid-selected`, `custom-a-desktop-5mid-selected` | Enemy French cloth reads almost black up close. Hungary's and the Redcoats' flag icons read mostly white at battle zoom, which competes with "white means routing". | Render / flags |
| D18 | All | Phones | `plevna-b-landscape-3deployment-selected`, `posada-a-portrait-2briefing-start` | Touch targets under 44px: deployment Exit (24px landscape, 31px portrait), rotate (35px and 43px), every order button in D01, briefing unit chips (36px tall). | CSS |
| D19 | All historical | Phones | `plevna-a-portrait-2briefing`, `plevna-a-portrait-2briefing-start` | To Battle is far below the fold: 3,433 to 4,728px down in portrait on an 844px screen. Also below the fold on desktop (1,153 to 1,536px down on 768px). | UI / CSS |

### Low

| ID | Battle | Device | Screenshot | What is wrong | Lane |
|---|---|---|---|---|---|
| D20 | All | All | `calugareni-b-desktop-5mid-selected` | Longer card states are cut mid-line, such as "Holding fire - friends in the line of fire". | UI |
| D21 | All | Desktop | `posada-a-desktop-7closeup-selected` | Tooltips for More and Withdraw cover the formation dropdown above them. | CSS |
| D22 | Posada and others | All | `posada-a-desktop-5mid-selected` | Strength bar is always red for you and blue for the enemy, even when your flags are blue and theirs are red. | UI |
| D23 | All | Phones | `calugareni-a-portrait-6help`, `posada-b-portrait-3deployment` | Phone help and deployment text say left-click, right-click, right-drag and WASD. | UI |
| D24 | Most | All | `calugareni-a-landscape-9results` | Rematch and Exit are often below the fold on results. In landscape, always. | CSS |
| D25 | Menu | All | `posada-a-desktop-0menu-top` | Archived battles are still listed, and the intro says "Twelve historical battles". Expected only if archiving has not landed on this branch. | UI / data |
| D26 | All | Phones | `posada-b-portrait-5mid` | The battlefield looks soft because phones default to Low quality at 1x pixel ratio. This is a design choice; check it on a real phone. | Render |
| D27 | Calugareni side b | All | `calugareni-b-desktop-7closeup-selected` | The Ottoman objective ends "Phase 1: check the crossing", which is the Wallachian goal. | Calugareni/data |
| D28 | Plevna side a | Desktop | `plevna-a-desktop-3deployment-guns` | From behind, the Romanian flag cloth is mirrored red-yellow-blue, beside an icon reading blue-yellow-red. The code does this on purpose, but it looks wrong on a tricolour. | Render / flags |
| D29 | Siege side a | Desktop, close zoom | `siege-a-desktop-7closeup-selected` | Three flag icons near the gate stay large and opaque, covering men. Elsewhere they fade up close. | Render |
| D30 | Targoviste side a | Desktop, close zoom | `targoviste-a-desktop-7closeup-own-front` | Black and grey bands show past the map edge. | Render |

## Controls that failed

| Control | Desktop | Landscape | Portrait |
|---|---|---|---|
| Filter: Melee, Missile, Cav | pass | **fail 15/15** (D02) | pass |
| Zoom out | pass | **fail 15/15** (D02) | pass |
| Collapse / expand tray | pass | pass | **fail 15/15** (D04) |
| General medallion | pass | pass | **fail 15/15** (D04) |
| Deployment Auto-deploy and Historical | pass | **fail 4/15** (D03) | pass |
| Start Battle | pass | 1/15 already started by the mis-tap in D03 | pass |

## Mobile-specific failures

D01, D02, D03, D04, D18, D23 and D26 are phone only. D11, D12 and D19 are worst on phones.
Fix D01 to D04 first, since they are layout faults that appear in every battle.

## What passed

Controls. The tap landed and the state changed, unless noted:

- Pause (clock stops, checked with the live loop), resume, speed cycle, and Space and Esc on desktop.
- Exit to menu with two-tap confirm, Restart, deployment Exit, Rematch, results Exit.
- Unit card select, panel X, tray X, tap-select on the field, move orders on the field, box-select toggle, focus, zoom in, minimap jump.
- Run/walk, fire at will, melee mode, auto-retreat, volley drill, stance, and round shot/canister. On phones they respond, but look as described in D01.
- Formation dropdown changes formation for every offered option and keeps a constant width.
- Halt and rotate: effect confirmed on desktop in the Field Battle. In the other runs only the tap was checked.
- Advisor "Do it" and dismiss at all three sizes (Field Battle).
- Every pause-sheet toggle responded: range rings, advisor, flags, troops per unit, sound, quality, footprints, help.
- Stat card opens and closes for ranged, melee and artillery.

Visuals and state:

- Desktop top bar held its size in every battle except siege.
- Rotation: portrait to landscape and back, and the reverse, in all 30 phone runs. Selection, clock and men were unchanged. The pause sheet stayed open and centred with no slip.
- Artillery: every gun the game expects was present in deployment in every battle that has guns. Close-ups were checked in Calugareni, Plevna, custom and siege.
- Selection markers covered front and rear ranks in every close-up reviewed. Judged by eye, not counted man by man.
- Routing flags flash between white and faction colours in the two routs captured (`custom-extra-routing-flash-1` to `-4`, `calugareni-extra-routing-flag`). No steady unit was seen flashing white.
- No floating units and no shadow-only horses in the close-ups reviewed. Riderless horses render as full horses (`posada-a-desktop-7closeup-enemy`).
- Own flags show faction colours from the front in the close-ups reviewed, apart from the points in D17.

## Natural battle lengths (desktop, side a, one advance order at most)

| Battle | Length | Winner |
|---|---|---|
| Posada | about 0:48 | Hungary |
| Targoviste | 11:00 | Ottomans |
| Calugareni | 9:50 | Ottomans |
| Plevna | 14:00 | Ottomans |
| Agincourt | 4:30 | England |
| Custom and test | 6:09 | Bluecoats |
| Siege | 7:38 | Defenders |

One run each with a near-passive player, so treat these as pacing hints, not balance results.
