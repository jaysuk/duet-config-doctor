/**
 * "Config vs running machine": what the start-up files set, against what the object model reports.
 * Pure. A difference is not necessarily a fault - a macro, a print file or the console may have changed
 * the value since start-up - so anything that cannot be judged is reported as not comparable.
 */

import { parseDocument, type MachineMode } from "dwc-gcode-core";

import type { BootRun } from "./boot";
import { axisParams, replay, type ConfigState, type Entry, type Field, type Uncertainty, type Value } from "./configState";

export type Status = "match" | "differs" | "skipped";

export type SkipWhy = Uncertainty | "noAxis" | "noExtruder" | "notReported" | "kinematics" | "inches";

export type RowField = Field | "axes" | "extruderCount" | "visibleAxes";

export interface Row {
	field: RowField;
	target: string;
	status: Status;
	configured: string;
	reported: string;
	why?: SkipWhy;
	/** Where the configured value comes from (0-based line). */
	file: string;
	line: number;
	/** Other files that set the same thing, which may explain a difference. */
	alsoIn: Array<string>;
}

/** Kinematics whose M208 limits are used as written (RRF Kinematics names as reported). */
const PLAIN_LIMIT_KINEMATICS = new Set(["cartesian", "coreXY", "coreXZ", "coreXYU", "coreXYUV", "markForged"]);

/** Allowed difference per field: the object model rounds (Move.cpp object model table decimals). */
const TOLERANCE: Partial<Record<Field, number>> = {
	steps: 0.011, current: 0.999, speed: 0.15, acceleration: 0.15, min: 0.011, max: 0.011, microstepping: 0,
};

interface RawAxis {
	letter?: string; stepsPerMm?: number; microstepping?: { value?: number }; current?: number;
	speed?: number; acceleration?: number; min?: number; max?: number; visible?: boolean;
}
interface RawModel {
	move?: { axes?: Array<RawAxis>; extruders?: Array<RawAxis>; kinematics?: { name?: string } };
	heat?: {
		heaters?: Array<{ sensor?: number } | null>; bedHeaters?: Array<number>; chamberHeaters?: Array<number>;
		bedHeaterMapping?: Array<Array<number>>; chamberHeaterMapping?: Array<Array<number>>;
	};
	fans?: Array<unknown>;
	tools?: Array<{ number?: number; heaters?: Array<number>; extruders?: Array<number> } | null>;
	sensors?: {
		analog?: Array<{ type?: string } | null>; probes?: Array<{ type?: number } | null>;
		endstops?: Array<{ type?: string; highEnd?: boolean } | null>;
	};
}

const reduced = (s: string): string => s.toLowerCase().replace(/[-_]/g, "");
const round = (n: number): string => String(Math.round(n * 1000) / 1000);

function show(field: Field, v: Value): string {
	if (v === null) return "none";
	if (typeof v === "number") return round(v);
	if (typeof v === "boolean") return v ? "exists" : "none";
	if (typeof v === "string") return v;
	if (Array.isArray(v)) return v.length === 0 ? "none" : v.join(":");
	if (field === "heater") return `sensor ${v.sensor}`;
	if (field === "endstop") return `${v.type}, ${v.highEnd ? "high end" : "low end"}`;
	return `heaters ${(v.heaters as Array<number>).join(":") || "none"}, extruders ${(v.extruders as Array<number>).join(":") || "none"}`;
}

/** What the model reports for one entry: a value, or why there is none to compare with. */
function reportedFor(entry: Entry, model: RawModel): { value: Value } | { why: SkipWhy } {
	const none: { why: SkipWhy } = { why: "notReported" };
	const n = Number(entry.target);
	switch (entry.field) {
		case "steps":
		case "microstepping":
		case "current":
		case "speed":
		case "acceleration":
		case "min":
		case "max": {
			const extruder = /^E(\d+)$/.exec(entry.target);
			const list = extruder ? model.move?.extruders : model.move?.axes;
			if (list === undefined) return none;
			const drive = extruder ? list[Number(extruder[1])] : list.find((a) => a.letter === entry.target);
			if (drive === undefined) return { why: extruder ? "noExtruder" : "noAxis" };
			const value = entry.field === "steps" ? drive.stepsPerMm
				: entry.field === "microstepping" ? drive.microstepping?.value
					: drive[entry.field];
			return typeof value === "number" ? { value } : none;
		}
		case "heater": {
			if (model.heat?.heaters === undefined) return none;
			const h = model.heat.heaters[n];
			return { value: h ? { sensor: h.sensor ?? -1 } : null };
		}
		case "fan":
			return model.fans === undefined ? none : { value: !!model.fans[n] };
		case "sensor": {
			if (model.sensors?.analog === undefined) return none;
			return { value: model.sensors.analog[n]?.type ?? null };
		}
		case "probe": {
			if (model.sensors?.probes === undefined) return none;
			return { value: model.sensors.probes[n]?.type ?? null };
		}
		case "endstop": {
			const index = model.move?.axes?.findIndex((a) => a.letter === entry.target);
			if (index === undefined || model.sensors?.endstops === undefined) return none;
			if (index < 0) return { why: "noAxis" };
			const e = model.sensors.endstops[index];
			return { value: e ? { type: e.type ?? "unknown", highEnd: !!e.highEnd } : null };
		}
		case "tool": {
			if (model.tools === undefined) return none;
			const t = model.tools.find((x) => !!x && x.number === n);
			return { value: t ? { extruders: t.extruders ?? [], heaters: t.heaters ?? [] } : null };
		}
		case "bedHeaters":
		case "chamberHeaters": {
			const bed = entry.field === "bedHeaters";
			const mapping = bed ? model.heat?.bedHeaterMapping : model.heat?.chamberHeaterMapping;
			if (mapping !== undefined) return { value: (mapping[n] ?? []).filter((x) => x >= 0) };
			const firsts = bed ? model.heat?.bedHeaters : model.heat?.chamberHeaters;
			if (firsts === undefined) return none;
			return { value: firsts[n] !== undefined && firsts[n] >= 0 ? [firsts[n]] : [] };
		}
		default:
			return none;
	}
}

function matches(field: Field, configured: Value, reported: Value): boolean {
	if (typeof configured === "number" && typeof reported === "number") {
		return Math.abs(configured - reported) <= (TOLERANCE[field] ?? 0) + (field === "steps" ? Math.abs(configured) * 1e-5 : 0);
	}
	if (field === "sensor" && typeof configured === "string" && typeof reported === "string") return reduced(configured) === reduced(reported);
	// Older firmware reports only the first heater of a bed or chamber slot.
	return JSON.stringify(configured) === JSON.stringify(reported);
}

/** `M906:X`, `M950:H1`, `M563:0`: what a command sets, to find other files that set the same thing. */
function targetsOf(cmd: Parameters<typeof axisParams>[0]): Array<string> {
	const value = (letter: string) => cmd.params.find((p) => p.letter === letter && !p.escapedAxis)?.value.trim();
	switch (cmd.code) {
		case "M92": case "M906": case "M203": case "M201": case "M208": case "M350": case "M574": {
			const own: Record<string, string> = { M92: "S", M906: "IT", M203: "SI", M201: "T", M208: "S", M350: "I", M574: "SKP" };
			const list = axisParams(cmd, own[cmd.code]).map((a) => a.letter);
			if (value("E") !== undefined && cmd.code !== "M574") list.push("E");
			return list;
		}
		case "M950": return ["H", "F"].filter((l) => value(l) !== undefined).map((l) => `${l}${value(l)}`);
		case "M308": return [`${value("S")}`];
		case "M563": return [`${value("P")}`];
		case "M558": return [`${value("K") ?? "0"}`];
		case "M140": case "M141": return value("H") === undefined ? [] : [`${value("P") ?? "0"}`];
		case "M584": return ["axes"];
		default: return [];
	}
}

const FIELD_CODE: Record<RowField, string> = {
	steps: "M92", microstepping: "M350", current: "M906", speed: "M203", acceleration: "M201", min: "M208", max: "M208",
	heater: "M950", fan: "M950", sensor: "M308", tool: "M563", bedHeaters: "M140", chamberHeaters: "M141", probe: "M558",
	endstop: "M574", axes: "M584", extruderCount: "M584", visibleAxes: "M584",
};

function alsoKey(field: RowField, target: string): string {
	const drive = /^E\d+$/.test(target) ? "E" : target;
	const t = field === "heater" ? `H${target}` : field === "fan" ? `F${target}` : ["axes", "extruderCount", "visibleAxes"].includes(field) ? "axes" : drive;
	return `${FIELD_CODE[field]}:${t}`;
}

/** Commands in files outside the certain start-up sequence, keyed by what they set. */
export function otherSetters(files: ReadonlyArray<{ path: string; text: string }>, certain: ReadonlySet<string>, machineMode?: MachineMode): Map<string, Array<string>> {
	const out = new Map<string, Array<string>>();
	for (const file of files) {
		if (certain.has(file.path)) continue;
		for (const line of parseDocument(file.text, { machineMode }).lines) {
			for (const cmd of line.commands) {
				for (const target of targetsOf(cmd)) {
					const key = `${cmd.code}:${target}`;
					const list = out.get(key) ?? [];
					if (!list.includes(file.path)) list.push(file.path);
					out.set(key, list);
				}
			}
		}
	}
	return out;
}

const FIELD_ORDER: Array<RowField> = [
	"axes", "extruderCount", "visibleAxes", "steps", "microstepping", "current", "speed", "acceleration", "min", "max",
	"endstop", "probe", "sensor", "heater", "bedHeaters", "chamberHeaters", "fan", "tool",
];

export function compareConfig(run: BootRun, modelInput: unknown, others: ReadonlyMap<string, Array<string>> = new Map()): Array<Row> {
	const state: ConfigState = replay(run);
	const model = (modelInput ?? {}) as RawModel;
	const rows: Array<Row> = [];
	const add = (row: Omit<Row, "alsoIn">): void => {
		rows.push({ ...row, alsoIn: others.get(alsoKey(row.field, row.target)) ?? [] });
	};

	const axes = model.move?.axes;
	if (state.axesSet !== null) {
		const configured = [...state.axes].sort();
		const reported = (axes ?? []).map((a) => a.letter ?? "?").sort();
		const why: SkipWhy | undefined = state.axesUncertain ?? (axes === undefined ? "notReported" : undefined);
		add({
			field: "axes", target: "", ...state.axesSet, configured: configured.join(" "), reported: reported.join(" "),
			status: why ? "skipped" : configured.join() === reported.join() ? "match" : "differs", ...(why ? { why } : {}),
		});
	}
	if (state.extruders !== null) {
		const list = model.move?.extruders;
		const why: SkipWhy | undefined = state.extrudersUncertain ?? (list === undefined ? "notReported" : undefined);
		add({
			field: "extruderCount", target: "", file: state.extruders.file, line: state.extruders.line,
			configured: String(state.extruders.count), reported: String(list?.length ?? ""),
			status: why ? "skipped" : list!.length === state.extruders.count ? "match" : "differs", ...(why ? { why } : {}),
		});
	}
	if (state.visible !== null) {
		const count = axes?.filter((a) => a.visible !== false).length;
		const why: SkipWhy | undefined = state.visible.uncertain ?? (count === undefined ? "notReported" : undefined);
		add({
			field: "visibleAxes", target: "", file: state.visible.file, line: state.visible.line,
			configured: String(state.visible.count), reported: String(count ?? ""),
			status: why ? "skipped" : count === state.visible.count ? "match" : "differs", ...(why ? { why } : {}),
		});
	}

	const kinematics = model.move?.kinematics?.name;
	for (const entry of state.entries.values()) {
		const found = reportedFor(entry, model);
		let why: SkipWhy | undefined = entry.uncertain;
		const distance = ["steps", "speed", "acceleration", "min", "max"].includes(entry.field);
		if (why === undefined && state.inches && distance) why = "inches";
		if (why === undefined && (entry.field === "min" || entry.field === "max") && !PLAIN_LIMIT_KINEMATICS.has(kinematics ?? "")) why = "kinematics";
		if (why === undefined && "why" in found) why = found.why;
		// Steps that depend on microstepping can only be judged if the machine uses the microstepping we expect.
		if (why === undefined && entry.field === "steps" && entry.microsteps !== undefined) {
			const actual = reportedFor({ ...entry, field: "microstepping" }, model);
			if (!("value" in actual) || actual.value !== entry.microsteps) why = "microstepping";
		}
		const configured = entry.value === undefined ? "" : show(entry.field, entry.value);
		const reported = "value" in found ? show(entry.field, found.value) : "";
		let status: Status = "skipped";
		if (why === undefined && entry.value !== undefined && "value" in found) {
			status = matches(entry.field, entry.value, found.value) ? "match" : "differs";
		}
		add({ field: entry.field, target: entry.target, status, configured, reported, ...(why ? { why } : {}), file: entry.file, line: entry.line });
	}

	return rows.sort((a, b) => FIELD_ORDER.indexOf(a.field) - FIELD_ORDER.indexOf(b.field) || a.target.localeCompare(b.target, undefined, { numeric: true }));
}
