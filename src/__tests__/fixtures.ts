/** Realistic card contents and matching object models, shared by the unit and mount tests. */
import type { ScanIO, ListItem, ScanResult } from "../model/scan";
import { DEFAULT_DIRECTORIES, scanMachine } from "../model/scan";

export type Card = Record<string, string>;

/** A CoreXY on a 6HC with a toolboard at CAN address 121. Written to be clean. */
export const COREXY: Card = {
	"0:/sys/config.g": `; CoreXY with a 1LC toolboard
G90
M83
M550 P"Printer"
M669 K1
M569 P0.0 S1
M569 P0.1 S1
M569 P0.2 S1
M569 P121.0 S1
M584 X0.0 Y0.1 Z0.2 E121.0
M350 X16 Y16 Z16 E16 I1
M92 X80 Y80 Z400 E690
M566 X600 Y600 Z18 E300
M203 X18000 Y18000 Z1200 E3600
M201 X3000 Y3000 Z100 E3000
M906 X1600 Y1600 Z1200 E800 I30
M84 S30
M208 X0 Y0 Z-1 S1
M208 X300 Y300 Z280 S0
M574 X1 S1 P"io0.in"
M574 Y1 S1 P"io1.in"
M574 Z1 S2
M308 S0 P"temp0" Y"thermistor" T100000 B4138
M950 H0 C"out0" T0
M140 H0
M143 H0 S120
M308 S1 P"121.temp0" Y"thermistor" T100000 B4092
M950 H1 C"121.out0" T1
M950 F0 C"121.out1" Q500
M950 F1 C"121.out2" Q500
M106 P0 S0
M106 P1 S1 H1 T45
M558 P8 C"121.io0.in" H5 F120 T6000
G31 P500 X25 Y0 Z1.5
M557 X30:270 Y30:270 S40
M563 P0 D0 H1 F0
G10 P0 X0 Y0 Z0
G10 P0 R0 S0
M98 P"network.g"
M501
T0
`,
	"0:/sys/network.g": `M552 S1
M587 S"MyWorkshopWifi" P"correct-horse-battery"
M551 P"hunter22222"
M586 P0 S1
`,
	"0:/sys/config-override.g": `M307 H0 R0.5 C300 D2 S1.0
M307 H1 R2.5 C180 D5.5 S1.0
G31 P500 X25 Y0 Z1.62
`,
	"0:/sys/homeall.g": `G91
G1 H2 Z5 F6000
G1 H1 X-305 Y-305 F6000
G1 X5 Y5 F6000
G90
G30
`,
	"0:/sys/homex.g": `G91
G1 H1 X-305 F3000
G90
`,
	"0:/sys/homey.g": `G91
G1 H1 Y-305 F3000
G90
`,
	"0:/sys/homez.g": `G30
`,
	"0:/sys/pause.g": `G91
G1 Z5 F600
G90
`,
	"0:/sys/resume.g": `G1 R1 X0 Y0 Z2 F6000
M83
`,
	"0:/macros/Lights On": `M42 P0 S1
`,
};

export const TOOLCHANGER: Card = {
	"0:/sys/config.g": `; two-tool changer
M669 K1
M584 X0.0 Y0.1 Z0.2 C0.3 E121.0:122.0
M350 X16 Y16 Z16 C16 E16:16 I1
M92 X80 Y80 Z400 C91.022 E690:690
M203 X24000 Y24000 Z1200 C10000 E7200:7200
M201 X5000 Y5000 Z200 C500 E3000:3000
M906 X1800 Y1800 Z1400 C500 E600:600 I30
M208 X0 Y-45 Z-1 C0 S1
M208 X350 Y300 Z300 C360 S0
M574 X1 S1 P"io0.in"
M574 Y1 S1 P"io1.in"
M308 S0 P"temp0" Y"thermistor" T100000 B4138
M950 H0 C"out0" T0
M140 H0
M308 S1 P"121.temp0" Y"pt1000"
M950 H1 C"121.out0" T1
M308 S2 P"122.temp0" Y"pt1000"
M950 H2 C"122.out0" T2
M950 F0 C"121.out1"
M950 F1 C"122.out1"
M558 P8 C"io4.in" H3 F300
G31 K0 P500 Z-0.5
M563 P0 S"T0" D0 H1 F0
M563 P1 S"T1" D1 H2 F1
G10 P0 X0 Y0 S0 R0
G10 P1 X0 Y0 S0 R0
`,
	"0:/sys/homeall.g": "G91\nG1 H1 X-360 Y-360 F3000\nG90\nM98 P\"homec.g\"\n",
	"0:/sys/homec.g": "M906 C300\nG92 C0\nM906 C500\n",
	"0:/sys/homex.g": "M574 X1 S1 P\"io0.in\"\nG91\nG1 H1 X-360 F3000\nG90\n",
	"0:/sys/tpre0.g": "G1 X10 F6000\n",
	"0:/sys/tpost0.g": "M116 P0\nM906 E700\n",
	"0:/sys/tfree0.g": "G1 X10 F6000\n",
	"0:/sys/tpre1.g": "G1 X10 F6000\n",
	"0:/sys/tpost1.g": "M116 P1\n",
	"0:/sys/tfree1.g": "G1 X10 F6000\n",
	"0:/macros/Tool 1": "T1\n",
};

export const CNC: Card = {
	"0:/sys/config.g": `; CNC router
M453
G21
M669 K0
M584 X0 Y1:2 Z3
M350 X16 Y16 Z16
M92 X160 Y160 Z400
M203 X6000 Y6000 Z1500
M201 X500 Y500 Z200
M906 X2000 Y2000 Z2000
M208 X0 Y0 Z-80 S1
M208 X600 Y900 Z0 S0
M574 X1 S1 P"io0.in"
M574 Y1 S1 P"io1.in+io2.in"
M574 Z2 S1 P"io3.in"
M950 R0 C"!out7+out8" L24000 Q100
M563 P0 S"Spindle" R0
G10 L2 P1 X0 Y0 Z0
M581 T0 P"io4.in" S0
T0
`,
	"0:/sys/homeall.g": "G91\nG1 H1 Z85 F600\nG1 H1 X-605 Y-905 F3000\nG90\n",
	"0:/sys/trigger0.g": "M112\n",
};

/** Settings built from variables and conditions. */
export const EXPRESSIONS: Card = {
	"0:/sys/config.g": `global stealth = false
var runCurrent = 1200
var toolboard = 121
M584 X0.0 Y0.1 Z0.2 E0.3
M350 X16 Y16 Z16 E16
M92 X80 Y80 Z400 E{420.5 * 2}
M906 X{var.runCurrent} Y{var.runCurrent} Z900 E800
M203 X12000 Y12000 Z600 E3600
if global.stealth
  M906 Z700
  M569 P0.0 D3
else
  M569 P0.0 D2
M201 X1500 Y1500 Z100 E1000
while iterations < 2
  M42 P0 S{iterations}
if fileexists("0:/sys/extra.g")
  M98 P"extra.g"
M308 S0 P"temp0" Y"thermistor" T100000 B4138
M950 H0 C"out0" T0
M140 H0
echo "password=notreallyset"
`,
};

/** A config with deliberate mistakes. */
export const BROKEN: Card = {
	"0:/sys/config.g": `M584 X0 Y1 Z2 E3
M950 H0 C"out0" T0
M950 F0 C"out4"
M950 J1 C"out4"
M98 P"missing.g"
M906 X800 Y800 Z800 E800 Q5
M563 P0 D0 H3 F2
if x
	M106 P0 S1
M587 S"HomeNet" P"s3cr3tPassw0rd" Q"x
`,
};

export function cardIO(card: Card, opts: { fail?: Array<string>; reads?: Array<string>; lists?: Array<string> } = {}): ScanIO {
	const paths = Object.keys(card);
	return {
		async list(directory) {
			opts.lists?.push(directory);
			const prefix = `${directory.replace(/\/+$/, "")}/`;
			const items = new Map<string, ListItem>();
			for (const path of paths) {
				if (!path.startsWith(prefix)) continue;
				const rest = path.slice(prefix.length);
				const slash = rest.indexOf("/");
				const name = slash === -1 ? rest : rest.slice(0, slash);
				items.set(name, { name, isDirectory: slash !== -1, size: slash === -1 ? card[path].length : 0, lastModified: new Date(2026, 0, 1) });
			}
			if (items.size === 0 && directory !== "0:/") throw new Error("Directory not found");
			return [...items.values()];
		},
		async read(path) {
			opts.reads?.push(path);
			if (opts.fail?.includes(path) || !(path in card)) throw new Error(`cannot read ${path}`);
			return card[path];
		},
	};
}

export const scanCard = (card: Card, opts: Parameters<typeof cardIO>[1] = {}): Promise<ScanResult> =>
	scanMachine(cardIO(card, opts), DEFAULT_DIRECTORIES);

/** An axis as the object model reports it. */
export const axis = (letter: string, over: Record<string, unknown> = {}) => ({ letter, visible: true, microstepping: { value: 16, interpolated: true }, ...over });

export function corexyModel(): Record<string, unknown> {
	return {
		boards: [{ canAddress: 0, shortName: "MB6HC", firmwareVersion: "3.7.0" }, { canAddress: 121, shortName: "EXP1LC" }],
		state: { machineMode: "FFF" },
		move: {
			kinematics: { name: "coreXY" },
			axes: [
				axis("X", { stepsPerMm: 80, current: 1600, speed: 18000, acceleration: 3000, min: 0, max: 300 }),
				axis("Y", { stepsPerMm: 80, current: 1600, speed: 18000, acceleration: 3000, min: 0, max: 300 }),
				axis("Z", { stepsPerMm: 400, current: 1200, speed: 1200, acceleration: 100, min: -1, max: 280 }),
			],
			extruders: [{ stepsPerMm: 690, current: 800, speed: 3600, acceleration: 3000, microstepping: { value: 16 } }],
		},
		heat: { heaters: [{ sensor: 0 }, { sensor: 1 }], bedHeaterMapping: [[0]] },
		fans: [{}, {}],
		tools: [{ number: 0, heaters: [1], extruders: [0] }],
		sensors: {
			analog: [{ type: "thermistor" }, { type: "thermistor" }],
			probes: [{ type: 8 }],
			endstops: [{ type: "inputPin", highEnd: false }, { type: "inputPin", highEnd: false }, { type: "zProbeAsEndstop", highEnd: false }],
		},
	};
}
