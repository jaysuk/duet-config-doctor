import { describe, expect, it } from "vitest";

import { collectSecrets, isSensitiveLine, redactLine, safeLine, scrub } from "../model/redact";

const SECRET = "Sup3rS3cret";

describe("redactLine", () => {
	it.each([
		["quoted WiFi details", `M587 S"Home Net" P"${SECRET}"`],
		["no spaces", `M587 S"HomeNet"P"${SECRET}"`],
		["lower case", `m587 s"HomeNet" p"${SECRET}"`],
		["leading zero", `M0587 S"HomeNet" P"${SECRET}"`],
		["access point", `M589 S"Printer AP" P"${SECRET}" I192.168.1.1`],
		["machine password", `M551 P"${SECRET}"`],
		["bare password", `M551 P${SECRET}`],
		["escaped quotes", `M587 S"My ""Net""" P"a""${SECRET}"`],
		["expression", `M551 P{"x" ^ "${SECRET}"}`],
		["MQTT login", `M586.4 C"printer" U"bob" K"${SECRET}"`],
		["after another command", `M552 S0 M551 P"${SECRET}"`],
		["before another command", `M551 P"${SECRET}" M552 S1`],
		["commented out", `; M587 S"HomeNet" P"${SECRET}"`],
		["trailing comment", `M587 S"HomeNet" P"x" ; old one was ${SECRET}`],
		["unterminated quote", `M587 S"HomeNet" P"${SECRET}`],
		["inside if", `	M587 S"HomeNet" P"${SECRET}"`],
		["variable", `var wifiPassword = "${SECRET}"`],
		["global", `global mqttToken = "${SECRET}"`],
		["set", `set global.apiKey = "${SECRET}"`],
		["comment label", `; wifi password: ${SECRET}`],
		["comment mention", `; the password ${SECRET} is for the shop`],
		["joining a network by name", `M552 S1 P"${SECRET}"`],
		["network macro", `M98 P"wifi-setup.g" S"${SECRET}"`],
	])("hides %s", (_name, line) => {
		expect(isSensitiveLine(line)).toBe(true);
		expect(redactLine(line)).not.toContain(SECRET);
		expect(redactLine(line)).toContain("***");
	});

	it.each([
		"M92 X80 Y80",
		"M5510 P1",
		"M552 S1 P192.168.1.20",
		"M98 P\"homex.g\"",
		"M308 S0 P\"temp0\" Y\"thermistor\"",
		"; the bed passes at 60C",
	])("leaves %s alone", (line) => {
		expect(redactLine(line)).toBe(line);
	});

	it("leaves a command with nothing after it", () => {
		expect(redactLine("M587")).toBe("M587");
	});
});

describe("secrets elsewhere", () => {
	const secrets = collectSecrets([`M587 S"HomeNet" P"${SECRET}" ; this is the upstairs network\nM551 Phunter22`]);

	it("collects the values and not the prose", () => {
		expect(secrets).toContain(SECRET);
		expect(secrets).toContain("HomeNet");
		expect(secrets).toContain("hunter22");
		expect(secrets).not.toContain("upstairs");
	});

	it("scrubs them wherever they appear", () => {
		expect(scrub(`bad value ${SECRET}`, secrets)).toBe("bad value ***");
		expect(safeLine(`echo "${SECRET}"`, secrets)).toBe("echo \"***\"");
	});

	it("does not treat the words of a comment that mentions a password as secrets", () => {
		expect(collectSecrets(["; set your password in the other file"])).toEqual([]);
	});
});
