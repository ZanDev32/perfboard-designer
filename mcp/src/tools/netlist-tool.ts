import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import {
  alignedRequirements, boardPins, catalogDefinitionFor, computeNets, importRequirements, isOnBoard, matchParts,
  NetlistImportError, ON_BOARD, partPins, pinName, readNetlist, requiredPinKey, type ProjectFile,
} from "../editor";
import type {SchematicNetlist} from "../editor";
import {checkExpectedNets} from "../expected-nets";
import {holdProject, saveHeldProject, type HeldProject} from "../project-handles";
import {projectIdInput, projectInput, projectSource, readSource} from "../project-source";
import {failure, reply} from "../reply";

// compare_netlist: a netlist drawn in another program (KiCad's .net), read by the editor's own
// importer (src/integrations), set against the board as it stands. It reports what doesn't line up
// part by part and net by net, and can write the netlist's nets as the board's required
// connections, which validate_project then holds it to. The reading, the matching and the required
// nets are the editor's code; nothing here re-derives a connection.

export function registerNetlistTool(server: McpServer) {
  server.registerTool("compare_netlist", {
    title: "Compare a netlist",
    description: "Sets a netlist exported by a schematic program (KiCad's .net text) against the board and reports what doesn't line up: netlist parts with no board part (with what they could become here), board parts the netlist doesn't name (an off-board switch or buzzer is often meant), pads of a part the board's version doesn't have (its pin count or names differ), refs whose value differs between the two (the same ref can be two different parts), and nets whose membership differs, naming the pins on each side. The two are then read as corresponding or not, not as right or wrong: a mistake where both sides join the same pins for different reasons (a charger's BAT− moved onto the sense resistor's ground: one net either way) has no net-set difference, so read a small diff count as correspondence, never as correctness. With apply, the netlist's nets become the board's required connections, so validate_project checks every connection against them. It echoes the map it used: mapping.renamed (the refs you mapped), mapping.identity (the refs matched by their own names, empty when every ref is mapped) and mapping.connectors (the terminals left out), plus refMapMerges for two netlist parts on one board part. Reads the formats the editor imports.",
    inputSchema: {
      project: projectInput,
      projectId: projectIdInput,
      netlist: z.string().describe("The netlist file's text, as the schematic program exported it (KiCad: File > Export > Netlist, its .net file)."),
      fileName: z.string().optional().describe('Its file name, so the format is known from its extension (default "netlist.net").'),
      refMap: z.record(z.string(), z.union([z.string(), z.object({
        ref: z.string(),
        pads: z.record(z.string(), z.number().int().min(1)).optional()
          .describe('A cable that reorders pins: the netlist pad to the board pin, {"1": 1, "2": 3, "3": 2}. Pads left out map as the board part numbers them.'),
      })])).optional()
        .describe('The schematic ref to the board ref where they differ, {"U2": "M1", "J17": "SW1"}: refs get renumbered on a board. Both sides are reported by their own names. Two netlist refs on one board ref are allowed and named (a bulkhead and its detect contact on one 3-pin part). An empty target ("C1": "") says that netlist part has no board part at all, whatever the board calls something by this name. Map a cable header to the device it carries (the encoder header to SW1), never to the connector it ends in: connectors pass and the device would vanish.'),
      connectors: z.enum(["pass", "report"]).optional()
        .describe('"pass" (default): a socket strip, JST, screw terminal or pin header (the definition says `connector`) is a terminal, not an element of a net: its pins join and leave the comparison on both sides, so a socket the devkit sits in and a JST a harness ends in do not read as extra connections. "report": compare everything, connectors included.'),
      apply: z.boolean().optional().describe("Write the netlist's nets as the board's required connections, replacing any it has (the editor's import does the same, and lists them in its Nets panel). The reply's projectId keeps the change. Left out, nothing changes."),
    },
    annotations: {readOnlyHint: false, destructiveHint: false, openWorldHint: false},
  }, async ({project, projectId, netlist, fileName, refMap, connectors, apply}) => {
    const from = await projectSource({project, projectId});
    if ("error" in from) return failure(from.error);
    const read = readSource(from.raw);
    if ("error" in read) return failure(read.error);
    const board = read.project;

    let imported;
    try {
      imported = readNetlist(netlist, fileName ?? "netlist.net");
    } catch (error) {
      if (error instanceof NetlistImportError) return failure(error.message);
      throw error;
    }
    // The board's refs under the schematic's names, when a map is given.
    const refEntries = refMap ? Object.entries(refMap).map(([netlist, to]) => typeof to === "string"
      ? {netlist, board: to}
      : {netlist, board: to.ref, ...(to.pads ? {pads: to.pads} : {})}) : [];
    const renamed = refEntries.map(({netlist, board}) => ({netlist, board}));
    const mapped = refEntries.length ? relabel(imported.netlist, refEntries) : imported.netlist;
    // A netlist ref given an empty board ref has no board part: it's kept apart (renamed out of the
    // way, so the board's own part of the same name isn't taken for it) and counted under noBoard.
    const excluded = new Set(refEntries.filter(entry => entry.board === "").map(entry => `#${entry.netlist}`.toUpperCase()));
    const refMapProblems: string[] = [];
    const refMapMerges: {ref: string; netlistRefs: string[]}[] = [];
    if (renamed.length) {
      const inNetlist = new Set(imported.netlist.parts.map(part => part.ref.toUpperCase()));
      const onBoard = new Set([...board.placedIcs, ...board.placedStandardComponents, ...board.placedAdvancedComponents].map(entry => entry.ref.toUpperCase()));
      for (const {netlist: from, board: to} of renamed) {
        if (!inNetlist.has(from.toUpperCase())) refMapProblems.push(`${from} is in refMap but not in the netlist.`);
        if (to && !onBoard.has(to.toUpperCase())) refMapProblems.push(`${from} maps to ${to}, which isn't on the board.`);

      }
      const byTarget = new Map<string, string[]>();
      for (const {netlist: from, board: to} of renamed) {
        if (to === "") continue;
        byTarget.set(to.toUpperCase(), [...(byTarget.get(to.toUpperCase()) ?? []), from]);
      }
      // Two netlist parts on one board part is a merge, not a mistake: a bulkhead and its detect
      // contact are one 3-pin part here. It's named apart from the problems.
      for (const [to, from] of byTarget) if (from.length > 1) refMapMerges.push({ref: to, netlistRefs: from});
    }
    const readForCompare = mapped === imported.netlist ? imported : {...imported, netlist: mapped};
    const imports = matchParts(readForCompare, board);
    // The board's parts by ref, and each one's pins, for telling "this ref is on the board" from
    // "the netlist wants one here" — a ref whose pads don't fit still names a part on the board.
    const pinsByRef = new Map(partPins(board).map(part => [part.ref.toUpperCase(), part]));
    // A connector is a terminal: a socket a module sits in, a JST a harness ends in, a screw
    // terminal. Its pins are where things are joined, not members of a net.
    const terminals = new Set(board.placedAdvancedComponents.flatMap(entry => {
      const def = catalogDefinitionFor({definitionId: entry.definitionId, ...(entry.custom ? {custom: entry.custom} : {})});
      return def?.connector ? [entry.ref.toUpperCase()] : [];
    }));
    // A pad map is checked where the parts are known: a pad the netlist doesn't have, a pin the
    // board part doesn't have, and a pad left out (its connection then doesn't come through).
    for (const entry of refEntries.filter(entry => entry.pads)) {
      const target = entry.board.toUpperCase();
      const imp = imports.find(part => part.ref.toUpperCase() === target);
      const mine = pinsByRef.get(target);
      if (!imp || !mine) continue;
      const boardPins = new Set(mine.pins.map(pin => pin.pin));
      const netlistPads = new Set(imp.pads.map(pad => pad.pad));
      for (const [pad, pin] of Object.entries(entry.pads as Record<string, number>)) {
        if (!netlistPads.has(pad)) refMapProblems.push(`${entry.netlist}: its pad map names pad ${pad}, which the netlist doesn't have.`);
        if (!boardPins.has(pin)) refMapProblems.push(`${entry.netlist}: its pad map sends pad ${pad} to ${entry.board} pin ${pin}, which ${entry.board} doesn't have.`);
      }
      const unmapped = imp.pads.filter(pad => !pad.unconnected && !(pad.pad in (entry.pads as Record<string, number>))).map(pad => pad.pad);
      if (unmapped.length) refMapProblems.push(`${entry.netlist}: its pad map leaves out pad${unmapped.length === 1 ? "" : "s"} ${unmapped.join(", ")}, so those connections don't come through.`);
    }

    // A ref mapped to a part on the board is that part: its pins are the physical landing, whatever
    // the schematic's pads say, so the netlist's pads map onto them (and what doesn't fit is named).
    const forced = new Set(refEntries.filter(entry => entry.board !== "").map(entry => entry.board.toUpperCase()));
    const padMaps = new Map(refEntries.filter(entry => entry.pads).map(entry => [entry.board.toUpperCase(), entry.pads as Record<string, number>]));
    const picks = Object.fromEntries(imports.filter(part => forced.has(part.ref.toUpperCase()) && pinsByRef.has(part.ref.toUpperCase()))
      .map(part => [part.ref, padMaps.has(part.ref.toUpperCase()) ? {...ON_BOARD, pads: padMaps.get(part.ref.toUpperCase())} : ON_BOARD]));
    const result = importRequirements(readForCompare, imports, picks, board);
    const passConnectors = connectors !== "report";
    const passedRefs = new Set<string>();
    if (passConnectors) {
      for (const part of imports) {
        const ref = part.ref.toUpperCase();
        const choice = part.suggested.part;
        const connector = terminals.has(ref)
          || (choice?.kind === "advanced-component" && !!catalogDefinitionFor({definitionId: choice.definitionId, ...(choice.custom ? {custom: choice.custom} : {})})?.connector);
        if (connector) passedRefs.add(ref);
      }
    }

    const entries = [...board.placedIcs, ...board.placedStandardComponents, ...board.placedAdvancedComponents];
    // Only parts whose value is a value ("10k", "100nF"): a chip's name and a module's value
    // ("NE555P" against "NE555 Timer") say nothing certain about whether it's the same part.
    const valueByRef = new Map([
      ...board.placedStandardComponents.flatMap(entry => entry.value ? [[entry.ref.toUpperCase(), entry.value] as const] : []),
      ...board.placedAdvancedComponents.flatMap(entry => entry.value ? [[entry.ref.toUpperCase(), entry.value] as const] : []),
    ]);
    // A part the user made here carries its own name ("SP3T switch island (SKY13317-373LF)"): the
    // one place a mapped ref that became another part can be told from the same part renamed.
    const madeByRef = new Map(board.placedAdvancedComponents.flatMap(entry =>
      entry.custom?.name ? [[entry.ref.toUpperCase(), entry.custom.name] as const] : []));
    const netlistRefs = new Set(imports.map(part => part.ref.toUpperCase()));

    // Parts the netlist names that the board doesn't have at all, and what they'd become.
    const shownRef = (ref: string) => excluded.has(ref.toUpperCase()) ? ref.slice(1) : ref;
    const notOnBoard = imports.filter(part => !pinsByRef.has(part.ref.toUpperCase())).map(part => ({
      ref: shownRef(part.ref), value: part.value, ...(part.footprint ? {footprint: part.footprint} : {}),
      ...(excluded.has(part.ref.toUpperCase()) ? {noBoard: true} : {becomes: part.suggested.label}),
      ...(part.note ? {note: part.note} : {}), ...(part.sure ? {} : {guess: true}),
    }));
    // The board's parts the netlist doesn't name; a part off the board is usually meant.
    const boardOnly = partPins(board).filter(part => !netlistRefs.has(part.ref.toUpperCase()))
      .map(part => ({ref: part.ref, ...(part.pins.length && part.pins.every(pin => !isOnBoard(board.board, pin.at)) ? {offBoard: true} : {})}));
    // Pads a netlist net uses that the board's part of the same ref has no pin for: the pad count
    // or names differ, so that connection has nowhere to go (the editor's import calls these lost).
    const normLabel = (text: string) => text.trim().toLowerCase();
    const missingPins = imports.flatMap(part => {
      const mine = pinsByRef.get(part.ref.toUpperCase());
      if (!mine) return [];
      return part.pads.filter(pad => !pad.unconnected && !passedRefs.has(part.ref.toUpperCase())).flatMap(pad => {
        const known = mine.pins.some(pin => String(pin.pin) === pad.pad || (pin.label && normLabel(pin.label) === normLabel(pad.pad)));
        return known ? [] : [`${part.ref}.${pad.pad}`];
      });
    });
    // A part modelled by the pins it uses (a 16-pin USB-C receptacle drawn as 6) isn't a part with
    // five missing pins: its pads are counted apart, where the counts aren't comparable.
    const partial = imports.flatMap(part => {
      const mine = pinsByRef.get(part.ref.toUpperCase());
      if (!mine || passedRefs.has(part.ref.toUpperCase())) return [];
      const missing = missingPins.filter(name => name.startsWith(`${part.ref}.`)).length;
      if (!missing || part.pads.length <= mine.pins.length + 2) return [];
      return [{ref: part.ref, netlistPads: part.pads.length, boardPins: mine.pins.length}];
    });
    const partialRefs = new Set(partial.map(part => part.ref.toUpperCase()));
    // What the import itself couldn't bring through (a pad two nets share, say).
    // A terminal's pads are connections, not a part's missing pins (a USB-C receptacle modelled
    // by its six used pins is the medium, not a mistake), and neither are a part's when its pad
    // count is far from the board's (see `partial`).
    const padRef = (name: string) => name.slice(0, name.indexOf(".")).toUpperCase();
    const lostPads = [...new Set([...result.lost, ...missingPins])]
      .filter(name => !partialRefs.has(padRef(name)) && !passedRefs.has(padRef(name)));
    // The same ref carrying another value on each side: two different parts, not one. A name the
    // netlist's value appears in ("LR2021" in "LoRa2021 Module (LR2021)") is the same part.
    const refValues = imports.filter(part => pinsByRef.has(part.ref.toUpperCase())
      && (valueByRef.has(part.ref.toUpperCase()) || madeByRef.has(part.ref.toUpperCase()))
      && !passedRefs.has(part.ref.toUpperCase())).flatMap(part => {
      const ref = part.ref.toUpperCase();
      const mine = (valueByRef.get(ref) ?? madeByRef.get(ref)) as string;
      if (sameValue(part.value, mine)) return [];
      // The netlist's value inside the board's name is usually the same part ("LR2021" in
      // "LoRa2021 Module (LR2021)"), but a suffix can be a different part ("LM317" and "LM317L"):
      // it's reported softly, so a real difference stays visible.
      const contained = containedValue(part.value, mine);
      return [{ref: part.ref, netlist: part.value, board: mine, ...(contained ? {sameByContainment: true} : {}), ...(madeByRef.has(ref) ? {made: true} : {})}];
    });

    // The netlist's nets as the board's pins, and the board's nets among those pins only: a pin
    // whose part the netlist doesn't name (or names but the board lacks) is reported above, not
    // compared as a missing connection.
    const idOf = new Map(entries.map(entry => [entry.ref, entry.instanceId ?? entry.ref]));
    const refById = new Map(entries.map(entry => [entry.instanceId ?? entry.ref, entry.ref]));
    const nameByKey = new Map(boardPins(board).flatMap(pin => {
      const id = idOf.get(pin.ref);
      return id ? [[requiredPinKey({componentId: id, pin: pin.pin}), pinName(pin)] as const] : [];
    }));
    const nets = computeNets(board);
    // The netlist's nets as the board's own leads take them: a two-lead part whose leads are alike
    // is the board's way round (requirements.ts's alignedRequirements), as the editor's check takes it.
    const required = alignedRequirements({...board, requirements: result.requirements}, nets.nets)?.nets ?? result.requirements.nets;
    const expected = required
      .map(net => net.pins.flatMap(pin => {
        const key = requiredPinKey(pin);
        const name = nameByKey.get(key);
        const ref = refById.get(pin.componentId);
        // A terminal's pin leaves the comparison on this side too (see passedRefs).
        if (!name || (ref && passedRefs.has(ref.toUpperCase()))) return [];
        return [name];
      }))
      .filter(pins => pins.length >= 2);
    const scoped = {...nets, nets: nets.nets.map(net => ({...net, pins: net.pins.filter(pin =>
      netlistRefs.has(pin.ref.toUpperCase()) && !passedRefs.has(pin.ref.toUpperCase()))})).filter(net => net.pins.length)};
    const differences: string[] = [];
    checkExpectedNets(scoped, expected, (message: string) => differences.push(message));

    const held = apply ? await keepRequirements(board, result.requirements, from.held) : undefined;
    return reply({
      format: imported.format.name,
      // The map this run used, as given, and what it resolved to: every ref that matched by its
      // own name (the quiet case a missing map hides), the renames, and the terminals left out.
      ...(refMap ? {refMap} : {}),
      mapping: {
        ...(renamed.length ? {renamed} : {}),
        // Empty when every ref was mapped: nothing then matches by its own name.
        identity: imports.filter(part => pinsByRef.has(part.ref.toUpperCase())
          && !renamed.some(entry => entry.board.toUpperCase() === part.ref.toUpperCase())).map(part => part.ref),
        ...(passedRefs.size ? {connectors: [...passedRefs]} : {}),
      },
      ...(refMapMerges.length ? {refMapMerges} : {}),
      parts: {
        netlist: imports.length,
        onBoard: imports.filter(part => pinsByRef.has(part.ref.toUpperCase())).length,
        ...(notOnBoard.length ? {notOnBoard} : {}),
        ...(boardOnly.length ? {boardOnly} : {}),
        ...(lostPads.length ? {lostPads} : {}),
        ...(refValues.length ? {refValues} : {}),
        ...(partial.length ? {partialParts: partial} : {}),
        ...(renamed.length ? {renamed} : {}),
        ...(refMapProblems.length ? {refMapProblems} : {}),
        ...(passedRefs.size ? {connectorsPassed: [...passedRefs]} : {}),
      },
      nets: {compared: expected.length, differences},
      expectNets: expected,
      ...(held ? {applied: "The netlist's nets are the board's required connections now.", projectId: held} : {}),
      ...(apply ? {} : {note: "Nothing was changed. Give apply to write these nets as the board's required connections."}),
    });
  });
}

// The netlist with its refs under the board's names, so the matcher and the import see one part.
function relabel(netlist: SchematicNetlist, refEntries: {netlist: string; board: string}[]): SchematicNetlist {
  // "" means no board part: a name starting with "#" matches nothing on a board.
  const name = (ref: string) => {
    const to = refEntries.find(entry => entry.netlist.toUpperCase() === ref.toUpperCase())?.board;
    if (to === undefined) return ref;
    return to === "" ? `#${ref}` : to;
  };
  return {
    ...netlist,
    parts: netlist.parts.map(part => ({...part, ref: name(part.ref)})),
    nets: netlist.nets.map(net => ({...net, nodes: net.nodes.map(node => ({...node, ref: name(node.ref)}))})),
  };
}

// The netlist's value as part of the board's name or value, ignoring case and spacing.
function containedValue(value: string, mine: string): boolean {
  const said = value.trim().toLowerCase().replace(/\s+/g, "");
  const words = mine.toLowerCase().replace(/\s+/g, "");
  return said.length >= 2 && words.includes(said) && said !== words;
}

// Two values as a person reads them: "10uF" and "10u" are one value, "100nF" and "10uF" aren't.
function sameValue(a: string, b: string): boolean {
  const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/g, "").replace(/[µμ]/g, "u")
    .replace(/ohms?|[ωΩ]/g, "").replace(/[fh]$/g, "");
  return norm(a) === norm(b);
}

// The board with the netlist's nets as its requirements, kept so later tools (validate_project,
// autoroute, get_nets) work from it.
async function keepRequirements(board: ProjectFile, requirements: NonNullable<ProjectFile["requirements"]>, held: HeldProject | undefined): Promise<string> {
  if (held) {
    held.project.requirements = requirements;
    held.revision++;
    await saveHeldProject(held);
    return held.id;
  }
  const kept = await holdProject({...board, requirements});
  return kept.id;
}
