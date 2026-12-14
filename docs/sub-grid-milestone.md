# Milestone: fine pitch

Status: B is built (a definition's `pads` draw at their real pitch, modelled in 3D and reported by `get_part`). C and D are not started and stay gated.

## What "sub-grid" can mean

Four different features get called sub-grid. They cost wildly different amounts and only two
of them are useful.

| Version | What the user sees | Cost | Verdict |
|---|---|---|---|
| A. Adapter part | A 2.0 mm module soldered through a breakout that lands on 2.54 mm holes | none, shipped as `castellated-adapter-2x10` | done |
| B. True-scale artwork | The adapter (or module) drawn with its fine pads at their real 2.0 / 1.27 / 0.5 mm pitch, while its electrical pins stay on holes | about a week | worth doing |
| C. Fine coordinates everywhere | Wires bend and end between holes, parts anchor off-hole | 3 to 5 weeks, plus a file format bump | weak payoff |
| D. PCB board type | No perforation: pads at any pitch, SMD parts, user-drawn copper | 4 to 6 weeks | the only real sub-grid |

A and D are the honest endpoints. Perfboard is a 2.54 mm hole grid; a part whose pads are closer
than that cannot be soldered to a hole, so a "sub-grid on a perfboard" only exists as an adapter's
own copper. That is why A already solves the LR2021 case.

## The gate for this milestone

Do not start D until one of these is true:

1. Two boards need SMD or fine-pitch pads that no adapter can express (a QFN fan-out, a 0.5 mm
   FPC row, a castellated module whose breakout would exceed the board).
2. Someone wants to design a PCB in this tool, not a perfboard layout.

Without that evidence, B is the whole milestone and D stays an idea.

## B: true-scale fine-pitch artwork

Scope: a built-in or custom part may carry a `pads` block (fine geometry drawn and modelled) beside
its 2.54 mm `pinOffsets` (the electrical pins). Pads are not holes: they join nothing, hold no wire,
and are not nets. They are how the part really looks, and they let a reader see the 2.0 mm side of an
adapter instead of a blue box.

Work:

- `src/parts/advanced-component-definitions.ts`: `pads?: PinOffset[]` (grid fractions, so 2.0 mm is
  `2.0 / 2.54`), plus optional `padLabels`. The existing `castellated-adapter-2x10` gets 20 pads at
  2.0 mm pitch, one per pin, each with a drawn trace to its host pin.
- `src/parts/part-geometry.ts`: `advancedPartShape()` returns `pads` in drawing units; nothing joins
  them. `advancedPinOffsets()` and `pin-positions.ts` do not see them, so nets, checks, ratsnest and
  the router are untouched.
- `src/board-render/artists/advanced-artist.ts`: draw pads and the fan-out traces under the part body.
  Hit tests keep using pins only.
- `src/viewer-3d/parts/custom-module.ts`: place the pads at `dx * 2.54` mm and draw the short traces.
- `src/ui/dialogs/CustomPartDialog.tsx`: optional pads row for a user-made part. Skip for the first
  cut unless someone asks; the built-in definition proves the feature.
- `mcp/src/tools/catalog-tools.ts` (`get_part`): report `pads` so an agent can describe the part.

Acceptance: the adapter draws its 2.0 mm pads 2.0 mm apart and a 2.54 mm row that still connects
exactly as today; the printer/PDF and 3D show the pads; `validate_project` output is unchanged on
`examples/*`; no file format change (pads are catalog data, not placed data).

Shipped: `pads`/`padDiameter` on a definition, drawn with a fan-out trace to the pin of the same index (2D, 3D, MCP), with the adapter's 20 pads at 2.0 mm. No file format change. Later: `padHoleDiameter` draws a pad as the plated through-hole it is, and `mountingHoles`/`mountingHoleDiameter` a part's own board holes (art only, like pads); the LR2021's 10P adapter used them at its printed 25.96 x 10.87 mm. The final BOM instead uses the Waveshare Core2021-HF-M breakout (`core2021-hf-m`, 2x8 2.54 mm headers, 22 x 19 mm), so the bare module and its adapter are gone.

## C: fine coordinates

Only worth doing if D is rejected but wires still need to route between holes. Design if it happens:
a new board field `subdivision` (1, 2 or 4 holes per step) is a mess, because every stored
coordinate, every net join, `layoutWires()`, `computeNets()`, the a* router, hit tests, the 3D
stacking and the MCP schema assume a hole index. The whole coordinate surface is:

- 71 files reference `GridPos`.
- 147 files import `src/project-file/`.
- 75 integer assumptions sit in `project-file`, `parts`, `board-canvas`, `viewer-3d` and `mcp/src`.
- Nets and the autorouter alone are 2295 lines.

Recommendation: skip C. A wire that ends between holes joins nothing, so it buys neatness only.

## D: PCB board type

The real sub-grid. A second board type beside perfboard and stripboard, where the board holds pads
rather than holes.

Data model:

- `board.type: "pcb"`. No hole grid; pads are entries: `{at: [x, y], size, shape, net?}` in mm.
- Parts place on pads, as today's parts place on holes. Pin positions come from definitions; a pin
  must land on a pad. This keeps the rule that a part's geometry decides where its pins are.
- Copper: reuse `via` wires as traces with a width (jumpers already have `width`), and reuse the
  solder-path kind as the copper layer. A PCB needs a layer field (`side` already exists).
- Nets: `computeNets()` gains a pad graph. The existing hole graph stays for the other board types.
- File format: version 15, `pads` and `traces` arrays. Older readers must refuse it, the way they
  refuse 13, so the Worker and the MCP server release with it (see CLAUDE.md, Persistence).

Work, in order:

1. Board type and look (`board-looks/pcb-look.ts`), pads drawn as copper, no hole stamping.
2. Pad placement tool, pad properties (size, shape), selection and drag.
3. Nets over pads; `checkBoard()` checks that are chemistry-independent (pad overlaps, unrouted
   pads, trace clearance from a width rule). No impedance model.
4. The router: a new grid-free graph. This is the expensive part; the current A* walks hole indices.
   First cut can route on a 0.1 mm lattice limited to the board rectangle, with the same cost model.
5. 3D and PDF: trace and pad geometry, no solder joints.
6. MCP: `set_board` type `pcb`, `add_pad`, `add_trace`, `validate_project` wording.
7. Share links and project storage: the version gate.

Out of scope for the first release: layers beyond two, copper pour, impedance, DRC rules, footprints
with more than one row of pads at arbitrary angles, panelisation. Say so in the guide when it ships.

Acceptance: a board with a 2.0 mm 2x10 castellated module drawn at true pitch, wired to a 2.54 mm
header, validates with no errors, routes with the autorouter, prints to PDF at true size, and opens
in the 3D view with correct pad and trace geometry.

Estimate: 4 to 6 weeks for one engineer, split as board+look (3 d), pads and editing (5 d), nets and
checks (5 d), router (10 d), 3D and PDF (5 d), MCP and storage (4 d).

## Risks

- The router is the whole milestone. If a grid-free router is not in scope, D becomes "draw pads
  and wire by hand", which halves the cost and most of the value.
- A second connectivity model doubles the surface the editor's checks and the MCP must cover. The
  board checks are shared by the editor, the PDF and the MCP server; every new check needs its words
  in two places.
- Older readers must refuse v15, so the hosted Worker, the MCP server and the site release together,
  as the version 13 note in CLAUDE.md already says.

## First step

B, not D: add `pads` to the adapter definition and draw its 2.0 mm side. It is small, it is
visible, and it answers whether true-scale artwork is enough of a reason to keep going.
