/**
 * Replays the start-up commands into "what should the machine be set to now", keeping only what can be
 * known for certain. Behaviour mirrored from RepRapFirmware 3.7 is noted where it matters:
 * `GCodes2.cpp` (M92, M201, M203, M350, M906), `GCodes3.cpp` DoDriveMapping (M584),
 * `Move2.cpp` SetDriveStepsPerMm / ConfigureAxisLimits, `EndstopsManager::HandleM574`,
 * `Heat::ConfigureHeater`, `GCodes::ManageTool`.
 */

import type { LexedCommand, LexedParam } from "dwc-gcode-core";

import type { BootRun } from "./boot";

export type Uncertainty = "expression" | "conditional" | "opaque" | "microstepping";

export type Value =
	| number
	| boolean
	| string
	| null
	| Array<number>
	| { [key: string]: number | string | boolean | Array<number> };

export type Field =
	| "steps" | "microstepping" | "current" | "speed" | "acceleration" | "min" | "max"
	| "heater" | "fan" | "sensor" | "tool" | "bedHeaters" | "chamberHeaters" | "probe" | "endstop";

export interface Entry {
	field: Field;
	/** Axis letter, `E0`, or a resource number. */
	target: string;
	value: Value | undefined;
	uncertain?: Uncertainty;
	file: string;
	/** 0-based line. */
	line: number;
	/** For `steps`: the value depends on the microstepping in force (M92 S, or an M350 for this drive). */
	microsteps?: number;
}

export interface ConfigState {
	entries: Map<string, Entry>;
	/** Axis letters that exist: X, Y and Z from start-up plus those M584 creates. */
	axes: Set<string>;
	axesSet: { file: string; line: number } | null;
	axesUncertain?: Uncertainty;
	extruders: { count: number; file: string; line: number } | null;
	extrudersUncertain?: Uncertainty;
	visible: { count: number; file: string; line: number; uncertain?: Uncertainty } | null;
	inches: boolean;
}

const DEFAULT_MICROSTEPPING = 16; // the smart drivers' power-on setting (RRF DefaultMicrosteppingShift = 4)

const find = (cmd: LexedCommand, letter: string): LexedParam | undefined => cmd.params.find((p) => !p.escapedAxis && p.letter === letter);

/** Undefined when the value is an expression or not a plain number list. */
function numbers(p: LexedParam | undefined): Array<number> | undefined {
	if (p === undefined || p.kind === "expression") return undefined;
	const pieces = p.value.trim().split(":");
	const out = pieces.map((x) => (x.trim() === "" ? NaN : Number(x)));
	return out.every(Number.isFinite) ? out : undefined;
}

function one(p: LexedParam | undefined): number | undefined {
	const list = numbers(p);
	return list?.length === 1 ? list[0] : undefined;
}

function text(p: LexedParam | undefined): string | undefined {
	if (p === undefined || p.kind === "expression") return undefined;
	return p.value.trim().replace(/^"|"$/g, "");
}

/** RRF treats port names case-insensitively, ignoring invert/pull-up marks and a board address. */
function isNil(pin: string): boolean {
	return /^[!^*]*(?:\d+\.)?[!^*]*(?:nil|nopin)$/i.test(pin);
}

/** Letters that are axis names on this command, i.e. not one of its own parameters. */
export function axisParams(cmd: LexedCommand, own: string): Array<{ letter: string; param: LexedParam }> {
	return cmd.params
		.filter((p) => p.escapedAxis || (p.letter !== "E" && !own.includes(p.letter)))
		.map((p) => ({ letter: p.escapedAxis ? p.letter.toLowerCase() : p.letter.toUpperCase(), param: p }))
		.filter((a) => /^[XYZUVWABCDa-l]$/.test(a.letter));
}

const same = (a: Value | undefined, b: Value | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

export function replay(run: BootRun): ConfigState {
	const state: ConfigState = {
		entries: new Map(), axes: new Set(["X", "Y", "Z"]), axesSet: null,
		extruders: null, visible: null, inches: false,
	};
	const micro = new Map<string, { value: number; uncertain?: Uncertainty }>();

	for (const step of run.steps) {
		if (step.kind === "opaque") {
			for (const e of state.entries.values()) e.uncertain = "opaque";
			for (const m of micro.values()) m.uncertain = "opaque";
			if (state.axesSet) state.axesUncertain = "opaque";
			if (state.extruders) state.extrudersUncertain = "opaque";
			if (state.visible) state.visible.uncertain = "opaque";
			continue;
		}
		apply(state, micro, step.cmd, step.certain, step.file, step.line);
	}
	return state;
}

function apply(
	state: ConfigState, micro: Map<string, { value: number; uncertain?: Uncertainty }>,
	cmd: LexedCommand, certain: boolean, file: string, line: number,
): void {
	/** Record a setting. `value` undefined means "not a literal". */
	function set(field: Field, target: string, value: Value | undefined): Entry {
		const key = `${field}:${target}`;
		const existing = state.entries.get(key);
		if (certain && value !== undefined) {
			const entry: Entry = { field, target, value, file, line };
			state.entries.set(key, entry);
			return entry;
		}
		const entry = existing ?? { field, target, value: undefined, file, line };
		if (certain) {
			entry.uncertain = "expression";
			entry.file = file;
			entry.line = line;
		} else if (value === undefined || !same(entry.value, value)) {
			entry.uncertain ??= "conditional";
		}
		state.entries.set(key, entry);
		return entry;
	}

	/** Axis letters and E values of a per-drive setting. */
	function drives(own: string, each: (drive: string, raw: Array<number> | undefined) => void): void {
		for (const a of axisParams(cmd, own)) each(a.letter, numbers(a.param));
		const e = find(cmd, "E");
		// E values apply to the extruders that exist when the command runs; none before M584 E.
		if (e === undefined || state.extruders === null) return;
		const count = state.extruders.count;
		const list = numbers(e);
		if (list === undefined) {
			for (let i = 0; i < count; i++) each(`E${i}`, undefined);
		} else if (list.length === 1) {
			for (let i = 0; i < count; i++) each(`E${i}`, list);
		} else if (list.length <= count) {
			list.forEach((v, i) => each(`E${i}`, [v]));
		}
	}

	const single = (raw: Array<number> | undefined): number | undefined => (raw?.length === 1 ? raw[0] : undefined);

	switch (cmd.code) {
		case "G20":
			state.inches = true;
			break;

		case "M584": {
			const axes = axisParams(cmd, "RSP");
			for (const a of axes) {
				if (certain) state.axes.add(a.letter);
				else if (!state.axes.has(a.letter)) state.axesUncertain = "conditional";
			}
			if (axes.length > 0) state.axesSet = { file, line };
			const e = find(cmd, "E");
			if (e !== undefined) {
				const count = e.kind === "expression" ? undefined : e.value.split(":").length;
				if (certain && count !== undefined) {
					state.extruders = { count, file, line };
					delete state.extrudersUncertain;
				} else if (count === undefined || state.extruders?.count !== count) {
					state.extruders ??= { count: 0, file, line };
					state.extrudersUncertain = certain ? "expression" : "conditional";
				}
			}
			const p = find(cmd, "P");
			if (p !== undefined) {
				const count = one(p);
				if (certain && count !== undefined) state.visible = { count, file, line };
				else state.visible = { ...(state.visible ?? { count: 0, file, line }), uncertain: certain ? "expression" : "conditional" };
			}
			break;
		}

		case "M350":
			drives("I", (drive, raw) => {
				const value = single(raw);
				const before = micro.get(drive);
				const steps = state.entries.get(`steps:${drive}`);
				set("microstepping", drive, value);
				if (certain && value !== undefined && value > 0) {
					micro.set(drive, { value });
					// Changing microstepping rescales the steps/mm already set (GCodes::ChangeMicrostepping).
					if (steps && typeof steps.value === "number") {
						if (before?.uncertain) steps.uncertain = before.uncertain;
						steps.value = steps.value * value / (before?.value ?? DEFAULT_MICROSTEPPING);
						steps.microsteps = value;
					}
				} else {
					const why: Uncertainty = certain ? "expression" : "conditional";
					if (before?.value === value && value !== undefined) return;
					micro.set(drive, { value: before?.value ?? DEFAULT_MICROSTEPPING, uncertain: why });
					if (steps) steps.uncertain ??= why;
				}
			});
			break;

		case "M92": {
			const s = find(cmd, "S");
			const requested = s === undefined ? undefined : one(s);
			drives("S", (drive, raw) => {
				let value = single(raw);
				const ms = micro.get(drive);
				const current = ms?.value ?? DEFAULT_MICROSTEPPING;
				if (s !== undefined && value !== undefined) value = requested !== undefined && requested > 0 ? value * current / requested : undefined;
				const entry = set("steps", drive, value);
				if (certain && value !== undefined) {
					if (ms !== undefined || s !== undefined) entry.microsteps = current;
					if (s !== undefined && ms?.uncertain) entry.uncertain = ms.uncertain;
				}
			});
			break;
		}

		case "M906":
			drives("IT", (drive, raw) => set("current", drive, single(raw)));
			break;

		case "M203": {
			const s = find(cmd, "S");
			const factor = s === undefined ? 1 : one(s) === 1 ? 60 : one(s) === undefined ? undefined : 1;
			drives("SI", (drive, raw) => {
				const v = single(raw);
				set("speed", drive, v === undefined || factor === undefined ? undefined : v * factor);
			});
			break;
		}

		case "M201":
			drives("T", (drive, raw) => set("acceleration", drive, single(raw)));
			break;

		case "M208": {
			const s = find(cmd, "S");
			const flag = s === undefined ? 0 : one(s);
			for (const a of axisParams(cmd, "S")) {
				const raw = numbers(a.param);
				if (raw?.length === 2) {
					if (raw[1] > raw[0]) {
						set("min", a.letter, raw[0]);
						set("max", a.letter, raw[1]);
					}
				} else if (raw?.length === 1 && flag !== undefined) {
					set(flag === 1 ? "min" : "max", a.letter, raw[0]);
				} else {
					set("min", a.letter, undefined);
					set("max", a.letter, undefined);
				}
			}
			break;
		}

		case "M574": {
			if (find(cmd, "E") !== undefined) break;
			const axes = axisParams(cmd, "SKP");
			const s = find(cmd, "S");
			const type = s === undefined ? 1 : one(s);
			const hasPort = find(cmd, "P") !== undefined;
			// These forms are refused by the firmware and change nothing.
			if (hasPort && (axes.length > 1 || (type !== undefined && type !== 1))) break;
			for (const a of axes) {
				const position = one(a.param);
				if (position === 0) {
					set("endstop", a.letter, null);
				} else if (position === undefined || type === undefined) {
					set("endstop", a.letter, undefined);
				} else {
					const names = [undefined, "inputPin", "zProbeAsEndstop", "motorStallAny", "motorStallIndividual", "motorStallEncoder"];
					const name = names[type];
					if (name === undefined || position > 2) continue;
					const previous = state.entries.get(`endstop:${a.letter}`)?.value;
					const isSwitch = typeof previous === "object" && previous !== null && !Array.isArray(previous) && previous.type === "inputPin";
					// Without a port name, a switch endstop can only be changed, not created.
					if (name === "inputPin" && !hasPort && !isSwitch) continue;
					set("endstop", a.letter, { type: name, highEnd: position === 2 });
				}
			}
			break;
		}

		case "M950": {
			const c = find(cmd, "C");
			if (c === undefined) break;
			const pin = text(c);
			const h = one(find(cmd, "H"));
			const f = one(find(cmd, "F"));
			if (h !== undefined) {
				const t = one(find(cmd, "T"));
				set("heater", String(h), pin === undefined ? undefined : isNil(pin) ? null : t === undefined ? undefined : { sensor: t });
			}
			if (f !== undefined) set("fan", String(f), pin === undefined ? undefined : !isNil(pin));
			break;
		}

		case "M308": {
			const n = one(find(cmd, "S"));
			if (n === undefined) break;
			const port = find(cmd, "P");
			const y = find(cmd, "Y");
			if (port !== undefined && port.kind !== "expression" && isNil(text(port)!)) set("sensor", String(n), null);
			else if (y !== undefined) set("sensor", String(n), text(y));
			break;
		}

		case "M563": {
			const n = one(find(cmd, "P"));
			if (n === undefined || !["S", "D", "H", "X", "Y", "Z", "F", "R"].some((l) => find(cmd, l) !== undefined)) break;
			const d = find(cmd, "D");
			const h = find(cmd, "H");
			const extruders = d === undefined ? [] : numbers(d);
			const heaters = h === undefined ? [] : numbers(h);
			const r = one(find(cmd, "R"));
			if (extruders === undefined || heaters === undefined) set("tool", String(n), undefined);
			else if (d !== undefined && h !== undefined && extruders.join() === "-1" && heaters.join() === "-1" && (find(cmd, "R") === undefined || r === -1)) set("tool", String(n), null);
			else set("tool", String(n), { extruders: extruders.filter((x) => x >= 0), heaters: heaters.filter((x) => x >= 0) });
			break;
		}

		case "M140":
		case "M141": {
			const h = find(cmd, "H");
			if (h === undefined) break;
			const p = find(cmd, "P");
			const slot = p === undefined ? 0 : one(p);
			if (slot === undefined) break;
			set(cmd.code === "M140" ? "bedHeaters" : "chamberHeaters", String(slot), numbers(h)?.filter((x) => x >= 0));
			break;
		}

		case "M558": {
			const p = find(cmd, "P");
			if (p === undefined) break;
			const k = find(cmd, "K");
			const probe = k === undefined ? 0 : one(k);
			if (probe !== undefined) set("probe", String(probe), one(p));
			break;
		}

		default:
			break;
	}
}
