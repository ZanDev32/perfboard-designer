import {getIconFile} from "../../parts/component-definitions";
import {PIN_TILE_HALF} from "../../parts/advanced-component-definitions";
import {catalogDefinitionFor} from "../../parts/custom-parts";
import {isInlineThree, symbolReversed} from "../../parts/part-symbols";
import {rotateOffset} from "../../parts/rotate-offset";
import {GRID_PITCH_PX, gridToPx} from "../../project-file/grid";
import {SavedAdvancedComponent} from "../../project-file/project-file";
import {Painter, Point, ShapeStyle} from "../painter/painter";
import {GHOST_DASH, GHOST_OPACITY, LABEL_HALO, SELECTION_COLOR} from "../palette";
import {AdvancedGeometry, advancedPartGeometry, boundingRect, Rect} from "./advanced-geometry";
import {labelText, PartArtist, PartLook} from "./part-artist";
import {drawPinMark, PIN1_COLOR, PIN1_MARKER_RADIUS, PIN_COLOR, PIN_MARKER_RADIUS} from "./pin-mark";
import {drawInlineThree} from "./symbols/inline-three";
import {drawBox, drawBoxName, drawFootprint} from "./symbols/part-box";
import {symbolPaint, withGhost} from "./symbols/symbol-style";
import {drawTwoTerminal} from "./symbols/two-terminal";

// Fixed-pin parts (pots, transistors, switches, header pins…): pin markers, the body (its outline
// or a box around the pins), the part's icon on it, and the pin numbers.

const BODY_COLOR = "rgba(17,24,39,0.85)";
const BODY_COLOR_SELECTED = "rgba(30,58,138,0.9)";
const BORDER_COLOR = "#475569";
const SHADED_PIN_COLOR = "rgba(148,163,184,0.35)";
const PIN_LABEL_FONT = {family: "mono", size: 11, weight: 700} as const;
const PIN_LABEL_COLOR = "#f8fafc";
// How much room a pin's name takes, halo included, in its monospace font.
const PIN_LABEL_CHAR_HALF_WIDTH = 3.6;
const PIN_LABEL_HALF_HEIGHT = 8;
// Local, pre-rotation offset (grid units) from a pin to where its number label is drawn.
// Definitions whose body would sit on top of that spot override it with pinLabelOffset.
const PIN_LABEL_OFFSET = {dx: 0, dy: -0.35};
// Stand-in colors for a perPinIcon tile, used until its SVG has loaded (and if it never does).
// Deliberately close to the artwork so a missing icon degrades rather than breaks the drawing.
const TILE_BODY_COLOR = "#1f1f26";
const TILE_PAD_COLOR = "#e8d296";
// A fine-pitch pad and the trace fanning it out to its pin, on a part that draws its own pads.
const FINE_PAD_COLOR = "#d8b25e";
const FINE_PAD_TRACE = "#b08a3c";
// A trace under the solder mask, as on a real adapter: the board's light green, not bare copper.
const FINE_TRACE_COLOR = "#94bc5d";
const DEFAULT_PAD_DIAMETER = 0.35;
const DEFAULT_MOUNTING_HOLE_DIAMETER = 0.69;
// A drilled hole, through a pad or a part's own board: the board's dark behind the copper.
const DRILL_COLOR = "#0a170b";
const TILE_PAD_RADIUS_RATIO = 0.13;
const LABEL_GAP = 3;

// Where a pin's name goes, in drawing px.
function pinLabelSpot(g: AdvancedGeometry, i: number, rotation: number): Point {
  const offset = g.def.pinLabelOffsets?.[i] ?? g.def.pinLabelOffset ?? PIN_LABEL_OFFSET;
  const shift = rotateOffset(offset.dx, offset.dy, rotation as 0 | 90 | 180 | 270);
  return {x: g.pins[i].x + shift.x * GRID_PITCH_PX, y: g.pins[i].y + shift.y * GRID_PITCH_PX};
}

const pinLabelText = (g: AdvancedGeometry, i: number) => g.def.pinLabels?.[i] || String(i + 1);

// The labels round a part's pins, and where each goes: every pin's name, or its number when it has
// none, but only the named pins of a pin block (a header whose pins are RS and EN), whose tiles
// carry no numbers. Drawn and measured from this one list, so the board grows to fit what's drawn.
function shownPinLabels(g: AdvancedGeometry, rotation: number): {text: string; at: Point}[] {
  return g.pins.flatMap((_, i) => {
    const text = g.def.perPinIcon ? g.def.pinLabels?.[i]?.trim() ?? "" : pinLabelText(g, i);
    return text ? [{text, at: pinLabelSpot(g, i, rotation)}] : [];
  });
}

function drawPinLabel(painter: Painter, {text, at}: {text: string; at: Point}) {
  painter.text(text, at.x, at.y, {font: PIN_LABEL_FONT, color: PIN_LABEL_COLOR, align: "center", baseline: "middle", halo: LABEL_HALO});
}

// Whether `p` is inside `polygon` (even-odd).
function insidePolygon(p: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

// The body's shape: its outline, or the box around its pins.
function drawBodyShape(painter: Painter, g: AdvancedGeometry, style: ShapeStyle) {
  if (g.outline.length >= 3) painter.polygon(g.outline, style);
  else painter.rect(g.bodyRect.x, g.bodyRect.y, g.bodyRect.w, g.bodyRect.h, style);
}

// Parts whose icon is one pin's artwork (header pins): the tiles themselves are the body, so
// there's no body polygon, no pin markers and no pin numbers to draw - a 2x20 header would
// otherwise be buried under 40 numbers and 40 marker dots. Only names given to its pins show.
function drawTiledPins(painter: Painter, g: AdvancedGeometry, rotation: number, look: PartLook) {
  // One full grid pitch per tile, so neighbouring pins butt into a continuous strip.
  const tile = PIN_TILE_HALF * 2 * GRID_PITCH_PX;
  const half = tile / 2;
  for (const pin of g.pins) {
    // The tile is square, so it looks the same at every rotation.
    if (painter.image(getIconFile(g.def), pin.x - half, pin.y - half, tile, tile)) continue;
    painter.rect(pin.x - half, pin.y - half, tile, tile, {fill: TILE_BODY_COLOR});
    painter.circle(pin.x, pin.y, tile * TILE_PAD_RADIUS_RATIO, {fill: TILE_PAD_COLOR});
  }
  // Without a body fill there's nothing else to carry the selected or ghost look, so outline the
  // whole block instead.
  if ((look.selected || look.ghost) && g.outline.length >= 3) {
    const rect = boundingRect(g.outline);
    painter.rect(rect.x, rect.y, rect.w, rect.h, {
      stroke: {paint: SELECTION_COLOR, width: look.selected ? 3 : 2, ...(look.ghost ? {dash: GHOST_DASH} : {})},
    });
  }
  for (const label of shownPinLabels(g, rotation)) drawPinLabel(painter, label);
}

// How big the icon is drawn, in the part's unrotated frame.
function iconBox(painter: Painter, g: AdvancedGeometry, rect: Rect, quarterTurned: boolean): {w: number; h: number} {
  // rect measures the body box *after* rotation, so at 90/270 its width and height are
  // swapped relative to the artwork. Size the icon against the unrotated box, then turn it
  // into place - sizing it against rect instead squashes a wide part into a tall box.
  const boxW = quarterTurned ? rect.h : rect.w;
  const boxH = quarterTurned ? rect.w : rect.h;
  if (g.def.iconSize) return {w: g.def.iconSize, h: g.def.iconSize};
  // Stretch to exactly fill the body box, rather than keeping the icon's own aspect ratio, so a
  // definition's bodyOutline shapes the part's proportions independently of the source artwork
  // (e.g. a MOSFET stretched a bit longer/thinner than its icon file).
  if (g.def.iconFillsBody) return {w: boxW, h: boxH};
  // Fit the icon's real aspect ratio inside the body box instead of forcing it into a square,
  // so parts with a non-square icon (e.g. a wide MOSFET footprint) fill the box.
  const size = painter.iconSize(getIconFile(g.def));
  if (size) {
    const scale = Math.min((boxW * 0.9) / size.width, (boxH * 0.9) / size.height);
    return {w: size.width * scale, h: size.height * scale};
  }
  const side = Math.min(boxW, boxH) * 0.7;
  return {w: side, h: side};
}

// The holes drilled through the part's own board (a definition's mountingHoles): dark, with the
// board's cut edge showing, drawn under the copper and the pads.
function drawMountingHoles(painter: Painter, g: AdvancedGeometry) {
  if (!g.mountingHoles.length) return;
  const radius = (g.def.mountingHoleDiameter ?? DEFAULT_MOUNTING_HOLE_DIAMETER) / 2 * GRID_PITCH_PX;
  for (const hole of g.mountingHoles) painter.circle(hole.x, hole.y, radius, {fill: DRILL_COLOR, stroke: {paint: FINE_PAD_TRACE, width: 1}});
}

// The copper traces a definition draws on its own board (an adapter's fan-out).
function drawTraces(painter: Painter, g: AdvancedGeometry) {
  for (const trace of g.traces) painter.line(trace, {paint: FINE_TRACE_COLOR, width: 20});
}

// The pads a definition draws at a pitch finer than the board's (a 2.0 mm castellated module on its
// adapter), a ring round a hole when it's a plated-through one, and each pad's own name. Not pins.
function drawPads(painter: Painter, g: AdvancedGeometry) {
  if (!g.pads.length) return;
  const radius = (g.def.padDiameter ?? DEFAULT_PAD_DIAMETER) / 2 * GRID_PITCH_PX;
  const hole = (g.def.padHoleDiameter ?? 0) / 2 * GRID_PITCH_PX;
  g.pads.forEach((pad, i) => {
    painter.circle(pad.x, pad.y, radius, {fill: FINE_PAD_COLOR, stroke: {paint: FINE_PAD_TRACE, width: 1}});
    if (hole > 0) painter.circle(pad.x, pad.y, hole, {fill: DRILL_COLOR});
    // A pad's own name, printed inside the body beside it (a module's silkscreen).
    const label = g.def.padLabels?.[i];
    if (label) {
      const inward = pad.y < g.bodyRect.y + g.bodyRect.h / 2 ? 1 : -1;
      drawPinLabel(painter, {text: label, at: {x: pad.x, y: pad.y + inward * 0.55 * GRID_PITCH_PX}});
    }
  });
}

function drawBody(painter: Painter, g: AdvancedGeometry, rotation: number, look: PartLook) {
  const {def} = g;
  // Shaded (covered-but-unconnected) holes, drawn dimmer and underneath the real pin markers.
  for (const pin of g.shaded) painter.circle(pin.x, pin.y, PIN_MARKER_RADIUS, {fill: SHADED_PIN_COLOR});
  // Pin markers, drawn first so the body shape covers the inner ends of each pin.
  g.pins.forEach((pin, i) => {
    painter.circle(pin.x, pin.y, i === 0 ? PIN1_MARKER_RADIUS : PIN_MARKER_RADIUS, {fill: i === 0 ? PIN1_COLOR : PIN_COLOR});
  });

  // A user-made part has no artwork: its body is its colour, with its name on it.
  const icon = def.noIcon ? undefined : getIconFile(def);
  const iconAvailable = icon !== undefined && painter.iconSize(icon) !== undefined;
  // For parts whose icon is meant to be the entire visible body, skip the box (fill + border)
  // entirely once the icon is there, so only the SVG artwork shows.
  const skipBody = def.iconFillsBody && iconAvailable;
  if (!skipBody) {
    drawBodyShape(painter, g, {
      fill: def.bodyColor ?? (look.selected ? BODY_COLOR_SELECTED : BODY_COLOR),
      stroke: {paint: look.selected ? SELECTION_COLOR : BORDER_COLOR, width: look.selected ? 3 : 2, ...(look.ghost ? {dash: GHOST_DASH} : {})},
    });
  }

  // Only the artwork turns with the part - the stand-in label and pin numbers stay upright so
  // they remain readable at every rotation.
  let drawn = false;
  if (icon) {
    const {w, h} = iconBox(painter, g, g.bodyRect, rotation === 90 || rotation === 270);
    painter.group({translate: [g.iconAnchor.x, g.iconAnchor.y], rotate: (rotation * Math.PI) / 180}, () => {
      drawn = painter.image(icon, -w / 2, -h / 2, w, h);
    });
  }
  if (!drawn && def.fallbackLabel) {
    painter.text(def.fallbackLabel, g.iconAnchor.x, g.iconAnchor.y, {
      font: {family: "sans", size: def.noIcon ? 13 : 11, weight: 700}, color: "#ffffff", align: "center", baseline: "middle",
      // A user-made part's name is as long as its maker wrote it: kept within the body.
      ...(def.noIcon ? {maxWidth: Math.max(10, g.bodyRect.w - 8), halo: LABEL_HALO} : {}),
    });
  }

  drawMountingHoles(painter, g);
  drawTraces(painter, g);
  drawPads(painter, g);
  if (skipBody && look.selected) drawBodyShape(painter, g, {stroke: {paint: SELECTION_COLOR, width: 3}});

  // Pin number labels, drawn last so they stay legible over the body and icon.
  for (const label of shownPinLabels(g, rotation)) drawPinLabel(painter, label);
}

// The circuit view's drawing: its symbol across its pins inside its dashed footprint, or, for a part
// without one (or whose pins the symbol can't take), its body as a box with its name. A box names
// all its pins as the realistic drawing does; a symbol shows only the names this board gives them.
function drawSymbol(painter: Painter, part: SavedAdvancedComponent, look: PartLook) {
  const g = advancedPartGeometry(part);
  if (!g) return;
  const paint = symbolPaint(look);
  const symbol = g.def.symbol;
  const selected = !!look.selected;
  const catalog = catalogDefinitionFor(part);
  let drawn = false;
  if (symbol && isInlineThree(symbol)) {
    drawFootprint(painter, g.outline, g.bodyRect, paint, selected);
    drawn = drawInlineThree(painter, symbol, g.pins, part.rotation, paint);
  } else if (symbol && g.pins.length === 2) {
    drawFootprint(painter, g.outline, g.bodyRect, paint, selected);
    // Up to twice its size in a body over two holes across: a battery holder, a buzzer.
    const grow = Math.min(2, Math.max(1, Math.min(g.bodyRect.w, g.bodyRect.h) / (2 * GRID_PITCH_PX)));
    drawTwoTerminal(painter, symbol, g.pins[0], g.pins[1], paint, {reversed: symbolReversed(symbol, catalog?.pinLabels?.[0]), grow});
    drawn = true;
  }
  if (!drawn) {
    // A pin block's tiles are its body: a box round them, no name in the way of its pins.
    if (g.def.perPinIcon) drawBox(painter, [], boundingRect(g.pins, PIN_TILE_HALF * GRID_PITCH_PX), paint);
    else drawBox(painter, g.outline, g.bodyRect, paint);
    // A part of the user's own by its own name: one in a catalog package keeps the package's label.
    if (!g.def.perPinIcon) drawBoxName(painter, part.custom ? g.def.name : g.def.fallbackLabel, g.bodyRect, g.iconAnchor, selected, g.pins);
    for (const label of shownPinLabels(g, part.rotation)) drawPinLabel(painter, label);
    return;
  }
  // Names this board gave its pins (a battery's "+9V").
  g.pins.forEach((_, i) => {
    const name = g.def.pinLabels?.[i]?.trim();
    if (name && name !== catalog?.pinLabels?.[i]?.trim()) drawPinLabel(painter, {text: name, at: pinLabelSpot(g, i, part.rotation)});
  });
}

export const advancedArtist: PartArtist<SavedAdvancedComponent> = {
  layer: "over-wires",

  drawSymbol(painter, part, look) {
    withGhost(painter, look, () => drawSymbol(painter, part, look));
  },

  draw(painter, part, look) {
    const g = advancedPartGeometry(part);
    if (!g) return;
    painter.group(look.ghost ? {opacity: GHOST_OPACITY} : {}, () => {
      if (g.def.perPinIcon) drawTiledPins(painter, g, part.rotation, look);
      else drawBody(painter, g, part.rotation, look);
    });
  },

  // Each pin marked, so the pins show where the body covers them: a blue ring with the pin's dot
  // (pin 1's blue) in it. Not for pin blocks, whose tiles are the pins.
  drawPinMarks(painter, part) {
    const g = advancedPartGeometry(part);
    if (!g || g.def.perPinIcon || g.def.hidePinMarks) return;
    g.pins.forEach((pin, i) => drawPinMark(painter, pin.x, pin.y, i === 0));
  },

  // The body as drawn: a pin block's tiles, the outline, or the box round the pins.
  covers(part) {
    const g = advancedPartGeometry(part);
    if (!g || g.pins.length === 0) return () => false;
    if (g.def.perPinIcon) {
      const half = PIN_TILE_HALF * GRID_PITCH_PX;
      return p => g.pins.some(pin => Math.abs(p.x - pin.x) < half && Math.abs(p.y - pin.y) < half);
    }
    if (g.outline.length >= 3) return p => insidePolygon(p, g.outline);
    const {x, y, w, h} = g.bodyRect;
    return p => p.x > x && p.x < x + w && p.y > y && p.y < y + h;
  },

  // The body, and the labels round its pins as far as the font reaches.
  extent(part) {
    const g = advancedPartGeometry(part);
    if (!g) return undefined;
    const {x, y, w, h} = g.bodyRect;
    const corners = [{x, y}, {x: x + w, y: y + h}];
    for (const {text, at} of shownPinLabels(g, part.rotation)) {
      const halfWidth = text.length * PIN_LABEL_CHAR_HALF_WIDTH;
      corners.push({x: at.x - halfWidth, y: at.y - PIN_LABEL_HALF_HEIGHT}, {x: at.x + halfWidth, y: at.y + PIN_LABEL_HALF_HEIGHT});
    }
    return boundingRect(corners);
  },

  // Printed on the body where the package has room for it (valueLabelOffset), else below the
  // body (pin numbers sit above the pins), or above it on the board's bottom edge.
  label(part) {
    const text = labelText(part.ref, part.value);
    const g = advancedPartGeometry(part);
    if (!text || !g) return undefined;
    const onBody = g.def.valueLabelOffset;
    if (onBody) {
      const r = rotateOffset(onBody.dx, onBody.dy, part.rotation);
      const at: Point = {x: gridToPx(part.at[0]) + r.x * GRID_PITCH_PX, y: gridToPx(part.at[1]) + r.y * GRID_PITCH_PX};
      return {text, at, vertical: part.rotation === 90 || part.rotation === 270};
    }
    const rect = g.bodyRect;
    const centerX = rect.x + rect.w / 2;
    return {text, spots: [
      (w) => ({x: centerX - w / 2, y: rect.y + rect.h + LABEL_GAP}),
      (w, h) => ({x: centerX - w / 2, y: rect.y - LABEL_GAP - h}),
    ]};
  },
};
