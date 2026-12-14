import {Group, Object3D, Vector3} from "three";
import {SceneKit} from "./scene-kit";
import {MODULE_BOARD_TOP} from "./parts/custom-module";
import {bodyBounds} from "./parts/part-geometry";
import {ViewerAdvancedPart} from "./project-data";
import {advancedDefinitionFor, CUSTOM_PART_ID, modelIdFor} from "../parts/custom-parts";
import {advancedPartShape, advancedPinOffsets} from "../parts/part-geometry";
import {gridToPx, toGridPos} from "../project-file/grid";
import {buildCatalogPart} from "./build-catalog-parts";
import {buildHeaderPins} from "./parts/header-pins";
import {buildPotentiometer} from "./parts/potentiometer";
import {buildTo126, buildTo220} from "./parts/to220";
import {buildTransistor} from "./parts/transistor";
import {buildUnknown} from "./parts/unknown";
import {buildCustomModule} from "./parts/custom-module";
import {buildEpaperHatFace} from "./parts/epaper-hat";

// Parts are modelled in a local frame where the anchor pin is the origin and the definition's
// pin offsets (dx, dy) sit at (dx * PITCH, 0, dy * PITCH), then swung by the part's rotation -
// the same anchor + rotated-offset scheme the editor places them with.

export function buildAdvancedPart(kit: SceneKit, part: ViewerAdvancedPart): Object3D | null {
  const def = advancedDefinitionFor(part);
  // In the part's own frame, for modelling it; the board places the solder joints.
  const offsets = def ? advancedPinOffsets(def, part.rows, part.cols) : [{dx: 0, dy: 0}];

  if (def) {
    const at = toGridPos({x: part.anchorX, y: part.anchorY});
    const shape = advancedPartShape(def, {at, rotation: part.rotationAngle, rows: part.rows, cols: part.cols});
    for (const pin of shape.pins) kit.solder(gridToPx(pin.x), gridToPx(pin.y));
  } else {
    kit.solder(part.anchorX, part.anchorY);
  }

  // A custom part with a built-in part's package is modelled as that package.
  const modelId = modelIdFor(part);
  let group: Group;
  switch (modelId) {
    case "transistor": group = buildTransistor(kit, part.value); break;
    case "mosfet": group = buildTo220(kit, part.value); break;
    case "power-transistor": group = buildTo220(kit, part.value); break;
    case "regulator-7805": group = buildTo220(kit, part.value || "7805"); break;
    case "regulator-lm317": group = buildTo220(kit, part.value || "LM317"); break;
    case "regulator-ld1117": group = buildTo220(kit, part.value || "1117"); break;
    case "regulator-7809":
    case "regulator-7812":
    case "regulator-7815":
    case "regulator-7905":
    case "regulator-7912":
    case "regulator-7915": group = buildTo220(kit, part.value || def?.fallbackLabel); break;
    case "transistor-to126": group = buildTo126(kit, part.value); break;
    case "regulator-78l05": group = buildTransistor(kit, part.value || "78L05"); break;
    case "ds18b20": group = buildTransistor(kit, part.value || "DS18B20"); break;
    case "lm35": group = buildTransistor(kit, part.value || "LM35"); break;
    case "potentiometer": group = buildPotentiometer(kit, part.value); break;
    case "header-pins": group = buildHeaderPins(kit, part.rows, part.cols); break;
    // The BOM's breakout modules: their own board with the header pins along its edges.
    case "core2021-hf-m":
    case "ina226-module":
    case "charger-2s-2a":
    case "bms-2s-10a":
    case "buck-boost-5v-3a":
    case "usb-a-breakout":
    case "usb-c-16p-breakout":
    case "mosfet-switch-module":
    case "pmos-switch-module":
    case "pogo-2p":
    case "blade-fuse-holder-5a":
    case "buzzer-23mm":
    case "tf-to-dip-adapter":
    case "battery-21700-2s":
    case "nickel-strip-2s":
    case "shunt-2512-10mohm":
    case "ss54-schottky":
    case "dc-block-100pf":
    case "qfn-adapter-16":
    case "rf-switch-pe4259":
    case "fpc-915-95x14":
    case "fpc-915-45x10":
    case "sma-bulkhead-jack":
    case "ipex1-jack":
    case "ant-920-rooftop":
    case "ipex1-solder-pigtail-10cm":
    case "sma-solder-pigtail-10cm": {
      const board = def ? buildCustomModule(kit, def, def.fallbackLabel) : buildUnknown(kit, offsets);
      if (def?.id === "core2021-hf-m") {
        const bounds = bodyBounds(def);
        const shield = kit.standard("module-shield", {color: "#c9ced4", metalness: 0.85, roughness: 0.35});
        board.add(kit.box(bounds.width * 0.86, 1.4, bounds.depth * 0.7, shield,
          new Vector3(bounds.centerX, MODULE_BOARD_TOP + 0.7, bounds.centerZ)));
      }
      group = board;
      break;
    }
    // The e-Paper HAT's face as the board has it: FPC, GH1.25 socket, switches and silk. Its
    // board carries no solder leads, the cable plugs into the socket.
    case "epaper-7in5-hat": {
      const board = def ? buildCustomModule(kit, {...def, pinOffsets: []}, "") : buildUnknown(kit, offsets);
      if (def) board.add(buildEpaperHatFace(kit));
      group = board;
      break;
    }
    // The QFN switch is a bare package resting on its adapter's pads: lift it onto the adapter board.
    case "rf-switch-pe42641": {
      const chip = def ? buildCustomModule(kit, def, "PE42641") : buildUnknown(kit, offsets);
      group = new Group();
      chip.position.y = 1.61;
      group.add(chip);
      break;
    }
    default: group = modelId === CUSTOM_PART_ID && def
      ? buildCustomModule(kit, def)
      : buildCatalogPart(kit, {...part, definitionId: modelId}, def, offsets) ?? buildUnknown(kit, offsets);
  }
  group.position.copy(kit.frame.point(part.anchorX, part.anchorY));
  // A rotation turns (1, 0) into (0, 1) at 90° (see rotateOffset) - clockwise on the y-down
  // canvas, which is a negative turn about the scene's y axis.
  group.rotation.y = -part.rotationAngle * Math.PI / 180;
  return group;
}
