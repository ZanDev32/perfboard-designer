import type {Part} from "../interfaces/placed-part.interface";
import {PartState} from "../state/PartState";
import {advancedDefinitionFor} from "../parts/custom-parts";
import {AdvancedComponentDefinition} from "../parts/advanced-component-definitions";
import {advancedPartShape, GridPoint} from "../parts/part-geometry";
import {toGridPos} from "../project-file/grid";

// A part whose definition carries a `mountsOn` rule (an adapter on its 1 x 10 header, the LR2021
// on its two adapters) may only be placed where those parts already are: its attach pads have to
// line up with the candidates' pins or pads, by at least `count` different parts. Says what is
// missing, or undefined when it will fit.
export function mountProblem(part: Part): string | undefined {
  if (part.kind !== "advanced-component") return undefined;
  const def = advancedDefinitionFor(part);
  const rule = def?.mountsOn;
  if (!def || !rule) return undefined;
  const shape = shapeOf(part, def);
  const attach = (rule.attach ? rule.attach.map(i => shape.pads[i]) : shape.pads).filter((point): point is GridPoint => !!point);
  const tolerance = rule.tolerance ?? 0.05;
  const candidates = mountCandidates(part);
  const used = new Set<Part>();
  for (const point of attach) {
    const match = candidates.find(candidate => featurePoints(candidate, rule.on).some(other =>
      Math.abs(other.x - point.x) <= tolerance && Math.abs(other.y - point.y) <= tolerance));
    if (!match) return rule.message;
    used.add(match);
  }
  return used.size >= rule.count ? undefined : rule.message;
}

// The parts this one mounts on, of the rule's definition, that line up with at least one of its
// attach pads (moving an assembly moves these with it).
export function mountedOn(part: Part): Part[] {
  return part.kind === "advanced-component" ? mountCandidates(part) : [];
}

function mountCandidates(part: Extract<Part, {kind: "advanced-component"}>): Extract<Part, {kind: "advanced-component"}>[] {
  const def = advancedDefinitionFor(part);
  const rule = def?.mountsOn;
  if (!def || !rule) return [];
  const shape = shapeOf(part, def);
  const attach = (rule.attach ? rule.attach.map(i => shape.pads[i]) : shape.pads).filter((point): point is GridPoint => !!point);
  const tolerance = rule.tolerance ?? 0.05;
  return PartState.parts.filter((other): other is Extract<Part, {kind: "advanced-component"}> => {
    if (other.kind !== "advanced-component") return false;
    if (advancedDefinitionFor(other)?.id !== rule.definitionId) return false;
    return featurePoints(other, rule.on).some(feature => attach.some(point =>
      Math.abs(feature.x - point.x) <= tolerance && Math.abs(feature.y - point.y) <= tolerance));
  });
}

function featurePoints(part: Extract<Part, {kind: "advanced-component"}>, on: "pins" | "pads"): GridPoint[] {
  const def = advancedDefinitionFor(part);
  return def ? shapeOf(part, def)[on] : [];
}

// `parts` with everything attached to them, either way round (an adapter with its female header,
// a module with its two adapters, and their headers): moving one moves the whole assembly.
export function partsWithAttachments(parts: Part[]): Part[] {
  const set = new Set(parts);
  let grew = true;
  while (grew) {
    grew = false;
    for (const part of [...set]) {
      if (part.kind !== "advanced-component") continue;
      for (const other of mountCandidates(part)) if (!set.has(other)) { set.add(other); grew = true; }
    }
    for (const other of PartState.parts) {
      if (set.has(other) || other.kind !== "advanced-component") continue;
      if (mountCandidates(other).some(mounted => set.has(mounted))) { set.add(other); grew = true; }
    }
  }
  return [...set];
}

function shapeOf(part: Extract<Part, {kind: "advanced-component"}>, def: AdvancedComponentDefinition) {
  return advancedPartShape(def, {
    at: toGridPos(part.anchorDot), rotation: part.rotationAngle, rows: part.rows, cols: part.cols,
  });
}
