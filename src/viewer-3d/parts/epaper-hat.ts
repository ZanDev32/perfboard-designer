import {Group, Vector3} from "three";
import {SceneKit, LEAD_TIP_Y} from "../scene-kit";
import {ADVANCED_COMPONENT_DEFINITIONS} from "../../parts/advanced-component-definitions";
import {buildJstXh} from "./jst-xh";
import {MODULE_BOARD_TOP} from "./custom-module";
import {addTopLabel} from "./part-geometry";

// The face of the Waveshare 7.5 inch e-Paper HAT (65.0 x 30.5 mm board) at its measured places: the
// panel's 24-pin FPC on the top edge, the GH1.25 9-pin socket on the bottom edge, the two config
// switches, and the silk. Positions are mm from the part's first pin, the same frame the board and
// its mounting holes are modelled in. The GH1.25's contacts are drawn at their real 1.25 mm pitch;
// the board's connections are the socket's, so they don't follow the drawing's pins.

const TOP = MODULE_BOARD_TOP;
// Where the turned socket sits along z: its mouth flush with the board's bottom edge.
const SOCKET_Z = -5.4;

export function buildEpaperHatFace(kit: SceneKit): Group {
  const group = new Group();
  const white = kit.standard("connector-white", {color: "#e9e7e1", roughness: 0.7});
  const dark = kit.standard("connector-dark", {color: "#14161a", roughness: 0.85});
  const gold = kit.standard("jst-pin", {color: "#d9c27a", metalness: 0.9, roughness: 0.35});
  const silver = kit.standard("switch-tab", {color: "#b9bec6", metalness: 0.8, roughness: 0.4});
  const box = (w: number, h: number, d: number, material: Parameters<SceneKit["box"]>[3], x: number, y: number, z: number) =>
    group.add(kit.box(w, h, d, material, new Vector3(x, y, z)));

  // The panel FPC on the top edge: its white body, the dark flip latch, and 24 contacts.
  const fpcX = 10.46, fpcZ = -25.66;
  box(16.4, 1.5, 4.9, white, fpcX, TOP + 0.75, fpcZ);
  box(14.8, 0.45, 2.3, dark, fpcX, TOP + 1.55, fpcZ + 0.9);
  for (let i = 0; i < 24; i++) box(0.3, 0.2, 1.2, gold, fpcX - 6.38 + i * 0.555, TOP + 1.6, fpcZ - 1.0);

  // The GH1.25 host connector: the catalog's JST XH 9-pin model, turned to face out of the edge.
  const jst = ADVANCED_COMPONENT_DEFINITIONS.find(definition => definition.id === "jst-xh-9");
  if (jst) {
    const socket = buildJstXh(kit, jst);
    socket.rotation.x = Math.PI / 2;
    socket.position.set(0, TOP + 2.235, SOCKET_Z);
    group.add(socket);
    // Its nine leads end over the board: each is bent down into it.
    for (let i = 0; i < 9; i++) box(0.6, 2.235, 0.6, kit.leadMaterial, i * 2.54, TOP + 2.235 / 2, LEAD_TIP_Y + SOCKET_Z);
  }

  // The two slide switches: body, lever and the two solder tabs at the front.
  for (const [switchX, switchZ, switchW, switchD] of [[-7.79, -23.55, 8.1, 3.7], [27.11, -23.6, 8.4, 3.6]]) {
    box(switchW, 1.3, switchD, dark, switchX, TOP + 0.65, switchZ);
    box(2.0, 0.8, 2.4, kit.blackPlasticMaterial, switchX, TOP + 1.7, switchZ);
    for (const side of [-1, 1]) box(1.2, 1.0, 0.7, silver, switchX + side * 2.3, TOP + 0.5, switchZ + switchD / 2 + 0.2);
  }

  // Its silk.
  addTopLabel(group, "e-Paper Driver HAT", 24, 2.4, new Vector3(10.7, TOP + 0.02, -14.8), "#e9eef6");
  addTopLabel(group, "Rev2.3", 6.5, 1.1, new Vector3(19.1, TOP + 0.02, -13.2), "#e9eef6");
  addTopLabel(group, "Waveshare", 10, 1.5, new Vector3(25.3, TOP + 0.02, -0.6), "#e9eef6");
  return group;
}
