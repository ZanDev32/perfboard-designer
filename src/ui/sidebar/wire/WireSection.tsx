import {KeyboardEvent, useEffect, useState} from "react";
import {ToolState} from "../../../state/ToolState";
import {SelectionState} from "../../../state/SelectionState";
import {setSelectedWireMeta, setWireWidth} from "../../../features/wire";
import {toGridPos} from "../../../project-file/grid";
import {wireLengthMm} from "../../../project-file/wire-length";
import {wireCurrentRating} from "../../../project-file/wire-gauge";
import type {ILine} from "../../../interfaces/line.interface";
import {useEditor} from "../../hooks/use-editor";
import {cx} from "../../lib/class-names";
import {SidebarSection} from "../SidebarSection";
import {ColorPalette} from "./ColorPalette";
import {SpectrumPicker} from "./SpectrumPicker";

// The Wire section: the thickness and colour new wires get, and the selected jumper's own gauge,
// insulation and length. The wire and solder path tools themselves are on the tool rail (on a
// phone, the bottom toolbar).

const GAUGES = [
  {width: 2, label: "Thin", line: "gauge-thin"},
  {width: 4, label: "Normal", line: "gauge-normal"},
  {width: 7, label: "Thick", line: "gauge-thick"},
];

export function WireSection() {
  const color = useEditor(() => ToolState.activeWireColor);
  const width = useEditor(() => ToolState.selectedWireWidth);
  const line = useEditor(() => SelectionState.line);
  const [customColorOpen, setCustomColorOpen] = useState(false);

  const badge = <span id="activeColorBadge" className="active-color-dot" title="The colour new wires get" style={{background: color}}/>;
  // A solder path is bare solder: no gauge, insulation or length of wire to say.
  const jumper = line && line.kind !== "solder" ? line : undefined;

  return (
    <SidebarSection id="wire" bodyId="wireSection" icon="wire" title="Wire" extra={badge} remember>
      <div className="gauge-selector" id="wireGaugeSelector" role="group" aria-label="Thickness">
        {GAUGES.map(gauge => (
          <button key={gauge.width} className={cx("gauge-btn", width === gauge.width && "active-mode")} aria-pressed={width === gauge.width}
            onClick={() => setWireWidth(gauge.width)}>
            <span className={`gauge-line ${gauge.line}`}/>
            <span>{gauge.label}</span>
          </button>
        ))}
      </div>
      <ColorPalette active={color} onToggleCustomColor={() => setCustomColorOpen(open => !open)}/>
      {customColorOpen && <SpectrumPicker/>}
      {jumper && <WireMeta line={jumper}/>}
    </SidebarSection>
  );
}

// The selected jumper's gauge (AWG) and insulation, each typed and kept when it's committed (on
// leaving the box or Enter), and what they come to: the route's length and the wire's rating.
function WireMeta({line}: {line: ILine}) {
  const [gauge, setGauge] = useState(line.gauge === undefined ? "" : String(line.gauge));
  const [insulation, setInsulation] = useState(line.insulation ?? "");

  // A different wire (or an edit from elsewhere) shows its own values again.
  useEffect(() => {
    setGauge(line.gauge === undefined ? "" : String(line.gauge));
    setInsulation(line.insulation ?? "");
  }, [line]);

  const length = Math.round(wireLengthMm({
    from: toGridPos(line.start), via: line.via?.map(dot => toGridPos(dot)), to: toGridPos(line.end),
  }));
  const amps = line.gauge === undefined ? undefined : wireCurrentRating(line.gauge);

  const key = (commit: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      commit();
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      setGauge(line.gauge === undefined ? "" : String(line.gauge));
      setInsulation(line.insulation ?? "");
    }
  };

  return (
    <div className="wire-meta">
      <label className="board-off-space">
        <span>Gauge</span>
        <input type="text" inputMode="numeric" maxLength={2} aria-label="Wire gauge in AWG" placeholder="22"
          value={gauge} onChange={e => setGauge(e.target.value)}
          onBlur={() => setSelectedWireMeta({gauge})} onKeyDown={key(() => setSelectedWireMeta({gauge}))}/>
        <span>AWG</span>
      </label>
      <label className="board-off-space wire-insulation">
        <span>Insulation</span>
        <input type="text" maxLength={24} aria-label="Wire insulation" placeholder="PVC"
          value={insulation} onChange={e => setInsulation(e.target.value)}
          onBlur={() => setSelectedWireMeta({insulation})} onKeyDown={key(() => setSelectedWireMeta({insulation}))}/>
      </label>
      <p className="wire-facts">{length} mm{amps === undefined ? "" : ` · ${amps} A`}</p>
    </div>
  );
}
