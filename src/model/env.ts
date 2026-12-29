/** What the running machine tells us about itself, so the checks can be exact rather than generic. */

import { RRF_BASELINE, platformOfBoard, type MachineMode } from "dwc-gcode-core";

export interface MachineEnv {
	firmwareVersion: string;
	/** False when the machine did not report a version and the newest supported one is assumed. */
	firmwareKnown: boolean;
	machineMode: MachineMode | undefined;
	platform: "duet" | "stm32" | undefined;
	/** CAN address to pin-table id, only for boards this package is sure of. */
	boards: Map<number, string>;
}

/** `boards[].shortName` as RepRapFirmware reports it (`BOARD_SHORT_NAME` in each `Config/Pins_*.h`). */
const DUET_BOARD_IDS: Readonly<Record<string, string>> = {
	MB6HC: "duet3-mb6hc",
	MB6XD: "duet3-mb6xd",
	Mini5plus: "duet3mini",
	"2WiFi": "duetng",
	"2Ethernet": "duetng",
	"2SBC": "duetng",
	PC001373: "pccb",
	INDX: "duet3-indx",
};

interface RawBoard { canAddress?: number | null; shortName?: string; firmwareVersion?: string; firmwareName?: string }

export function machineEnv(model: unknown): MachineEnv {
	const m = model as { boards?: Array<RawBoard | null>; state?: { machineMode?: string } } | null;
	const boards = (m?.boards ?? []).filter((b): b is RawBoard => !!b);
	const main = boards.find((b) => (b.canAddress ?? 0) === 0) ?? boards[0];
	const version = main?.firmwareVersion ?? "";
	const mode = m?.state?.machineMode?.toLowerCase();
	const env: MachineEnv = {
		firmwareVersion: version !== "" ? version : RRF_BASELINE,
		firmwareKnown: version !== "",
		machineMode: mode === "fff" || mode === "cnc" || mode === "laser" ? mode : undefined,
		platform: undefined,
		boards: new Map(),
	};
	if (main !== undefined) {
		if (/stm32|lpc/i.test(main.firmwareName ?? "")) {
			env.platform = "stm32";
		} else {
			const id = DUET_BOARD_IDS[main.shortName ?? ""];
			if (id !== undefined) {
				env.boards.set(0, id);
				env.platform = platformOfBoard(id) ?? undefined;
			}
		}
	}
	return env;
}
