import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import {
  alignedRequirements, boardPins, computeNets, importRequirements, isOnBoard, matchParts, NetlistImportError, partPins,
  pinName, readNetlist, requiredPinKey, type ProjectFile,
} from "../editor";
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
    description: "Sets a netlist exported by a schematic program (KiCad's .net text) against the board and reports what doesn't line up: netlist parts with no board part (with what they could become here), board parts the netlist doesn't name (an off-board switch or buzzer is often meant), pads of a part the board's version doesn't have (its pin count or names differ), refs whose value differs between the two (the same ref can be two different parts), and nets whose membership differs, naming the pins on each side. With apply, the netlist's nets become the board's required connections, so validate_project checks every connection against them. Reads the formats the editor imports.",
    inputSchema: {
      project: projectInput,
      projectId: projectIdInput,
      netlist: z.string().describe("The netlist file's text, as the schematic program exported it (KiCad: File > Export > Netlist, its .net file)."),
      fileName: z.string().optional().describe('Its file name, so the format is known from its extension (default "netlist.net").'),
      apply: z.boolean().optional().describe("Write the netlist's nets as the board's required connections, replacing any it has (the editor's import does the same, and lists them in its Nets panel). The reply's projectId keeps the change. Left out, nothing changes."),
    },
    annotations: {readOnlyHint: false, destructiveHint: false, openWorldHint: false},
  }, async ({project, projectId, netlist, fileName, apply}) => {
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
    const imports = matchParts(imported, board);
    const result = importRequirements(imported, imports, {}, board);
    // The board's parts by ref, and each one's pins, for telling "this ref is on the board" from
    // "the netlist wants one here" — a ref whose pads don't fit still names a part on the board.
    const pinsByRef = new Map(partPins(board).map(part => [part.ref.toUpperCase(), part]));

    const entries = [...board.placedIcs, ...board.placedStandardComponents, ...board.placedAdvancedComponents];
    // Only parts whose value is a value ("10k", "100nF"): a chip's name and a module's value
    // ("NE555P" against "NE555 Timer") say nothing certain about whether it's the same part.
    const valueByRef = new Map([
      ...board.placedStandardComponents.flatMap(entry => entry.value ? [[entry.ref.toUpperCase(), entry.value] as const] : []),
      ...board.placedAdvancedComponents.flatMap(entry => entry.value ? [[entry.ref.toUpperCase(), entry.value] as const] : []),
    ]);
    const netlistRefs = new Set(imports.map(part => part.ref.toUpperCase()));

    // Parts the netlist names that the board doesn't have at all, and what they'd become.
    const notOnBoard = imports.filter(part => !pinsByRef.has(part.ref.toUpperCase())).map(part => ({
      ref: part.ref, value: part.value, ...(part.footprint ? {footprint: part.footprint} : {}),
      becomes: part.suggested.label, ...(part.note ? {note: part.note} : {}), ...(part.sure ? {} : {guess: true}),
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
      return part.pads.filter(pad => !pad.unconnected).flatMap(pad => {
        const known = mine.pins.some(pin => String(pin.pin) === pad.pad || (pin.label && normLabel(pin.label) === normLabel(pad.pad)));
        return known ? [] : [`${part.ref}.${pad.pad}`];
      });
    });
    // What the import itself couldn't bring through (a pad two nets share, say).
    const lostPads = [...new Set([...result.lost, ...missingPins])];
    // The same ref carrying another value on each side: two different parts, not one.
    const refValues = imports.filter(part => pinsByRef.has(part.ref.toUpperCase()) && valueByRef.has(part.ref.toUpperCase())).flatMap(part => {
      const mine = valueByRef.get(part.ref.toUpperCase()) as string;
      if (sameValue(part.value, mine)) return [];
      return [{ref: part.ref, netlist: part.value, board: mine}];
    });

    // The netlist's nets as the board's pins, and the board's nets among those pins only: a pin
    // whose part the netlist doesn't name (or names but the board lacks) is reported above, not
    // compared as a missing connection.
    const idOf = new Map(entries.map(entry => [entry.ref, entry.instanceId ?? entry.ref]));
    const nameByKey = new Map(boardPins(board).flatMap(pin => {
      const id = idOf.get(pin.ref);
      return id ? [[requiredPinKey({componentId: id, pin: pin.pin}), pinName(pin)] as const] : [];
    }));
    const nets = computeNets(board);
    // The netlist's nets as the board's own leads take them: a two-lead part whose leads are alike
    // is the board's way round (requirements.ts's alignedRequirements), as the editor's check takes it.
    const required = alignedRequirements({...board, requirements: result.requirements}, nets.nets)?.nets ?? result.requirements.nets;
    const expected = required
      .map(net => net.pins.flatMap(pin => { const name = nameByKey.get(requiredPinKey(pin)); return name ? [name] : []; }))
      .filter(pins => pins.length >= 2);
    const scoped = {...nets, nets: nets.nets.map(net => ({...net, pins: net.pins.filter(pin => netlistRefs.has(pin.ref.toUpperCase()))})).filter(net => net.pins.length)};
    const differences: string[] = [];
    checkExpectedNets(scoped, expected, (message: string) => differences.push(message));

    const held = apply ? await keepRequirements(board, result.requirements, from.held) : undefined;
    return reply({
      format: imported.format.name,
      parts: {
        netlist: imports.length,
        onBoard: imports.filter(part => pinsByRef.has(part.ref.toUpperCase())).length,
        ...(notOnBoard.length ? {notOnBoard} : {}),
        ...(boardOnly.length ? {boardOnly} : {}),
        ...(lostPads.length ? {lostPads} : {}),
        ...(refValues.length ? {refValues} : {}),
      },
      nets: {compared: expected.length, differences},
      expectNets: expected,
      ...(held ? {applied: "The netlist's nets are the board's required connections now.", projectId: held} : {}),
      ...(apply ? {} : {note: "Nothing was changed. Give apply to write these nets as the board's required connections."}),
    });
  });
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
