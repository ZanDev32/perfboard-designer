import type {Part} from "../interfaces/placed-part.interface";
import {advancedDefinitionFor} from "../parts/custom-parts";
import {pluggedParts} from "../project-file/plugged-parts";
import {mountedOn} from "./mounting";
import {PartState} from "../state/PartState";
import {getSaveJson} from "./project/save-project";
import {tell} from "./ask-dialog";

// A female header can't come off the board while parts are plugged into it: what is soldered to it
// would be left in the air. Says so and returns true (the removal is refused); a part going with
// the header doesn't count.
export function refusesRemoval(parts: Part[]): boolean {
  const removed = new Set(parts.map(part => part.ref));
  const headers = parts
    .filter(part => part.kind === "advanced-component" && advancedDefinitionFor(part)?.connector === "socket")
    .map(part => part.ref);
  if (!headers.length) return false;
  const headerSet = new Set(headers);
  const plugged = pluggedParts(getSaveJson());
  const attached = new Set<string>();
  for (const [ref, into] of plugged) if (!removed.has(ref) && into.some(header => headerSet.has(header))) attached.add(ref);
  // An adapter (or any part with a `mountsOn` rule) soldered onto the header counts too, even if
  // it has been nudged a little off its sockets.
  for (const part of PartState.parts) {
    if (!removed.has(part.ref) && mountedOn(part).some(header => headerSet.has(header.ref))) attached.add(part.ref);
  }
  const refs = [...attached];
  if (!refs.length) return false;
  void tell("Parts are plugged in", `${headers.join(", ")} still has ${refs.join(", ")} attached. Remove ${refs.length === 1 ? "it" : "them"} first.`);
  return true;
}
