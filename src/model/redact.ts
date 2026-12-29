/**
 * Hide passwords and network secrets in anything this plugin shows, stores or exports.
 *
 * The approach is deliberately blunt: from the first network/password command on a line, everything after
 * the command word is replaced. That loses a little context and cannot miss a parameter form (quoted,
 * bare, expression, escaped quotes, commented-out, several commands on one line).
 */

export const MASK = "***";

/** M551 (password), M586 (protocols, MQTT user/password), M587/M588/M589 (WiFi SSIDs and passwords). */
const SENSITIVE_COMMAND = /M0*(?:551|586|587|588|589)(?:\.\d+)?(?![0-9])/i;

const SECRET_WORD = "pass(?:word|wd|phrase)?|pwd|psk|secret|token|ssid|api[_-]?key|auth";

/** `var wifiPassword = ...`, `global apiToken = ...`, `set global.pwd = ...`. */
const SECRET_VARIABLE = new RegExp(`\\b(?:global|var|set)\\s+(?:(?:global|var)\\.)?\\w*(?:${SECRET_WORD})\\w*(?:\\s*\\[[^\\]]*\\])*\\s*=`, "i");

/** Free text such as `; wifi password: hunter2`, or a `password=...` macro parameter. */
const SECRET_LABEL = /(?:password|passwd|passphrase|\bpwd\b|\bpsk\b|\bssid\b|\btoken\b|\bsecret\b|api[_ -]?key)(?:\s+is\b|\s*[:=])/i;

/** A comment that merely mentions a password: what follows the word is dropped. */
const SECRET_IN_COMMENT = /;.*?(?:password|passwd|passphrase|\bpwd\b|\bpsk\b)/i;

/** A call to a macro whose name says it deals with the network: its parameters are hidden. */
const SECRET_MACRO = /M0*98\b[^;]*?P\s*"[^"]*(?:wifi|network|password|mqtt)[^"]*"/i;

/** M552 with a quoted P names the WiFi network to join. */
const SECRET_SSID = /M0*552(?![0-9])[^;]*?P(?=\s*")/i;

/** Where the hidden part of the line starts, or null when the line has nothing to hide. */
function cutOf(line: string, patterns = [SENSITIVE_COMMAND, SECRET_SSID, SECRET_VARIABLE, SECRET_LABEL, SECRET_IN_COMMENT, SECRET_MACRO]): number | null {
	const cuts: Array<number> = [];
	for (const pattern of patterns) {
		const match = pattern.exec(line);
		if (match !== null) cuts.push(match.index + match[0].length);
	}
	return cuts.length > 0 ? Math.min(...cuts) : null;
}

export function isSensitiveLine(line: string): boolean {
	return cutOf(line) !== null;
}

export function redactLine(line: string): string {
	const cut = cutOf(line);
	if (cut === null || line.slice(cut).trim() === "") return line;
	return `${line.slice(0, cut)} ${MASK}`;
}

/** The literal values on the hidden part of a line, so they can also be removed wherever else they appear. */
function secretsOfLine(line: string): Array<string> {
	// A comment that only mentions a password is masked, but its words are not treated as secrets.
	const cut = cutOf(line, [SENSITIVE_COMMAND, SECRET_SSID, SECRET_VARIABLE, SECRET_LABEL, SECRET_MACRO]);
	if (cut === null) return [];
	const tail = line.slice(cut);
	const out: Array<string> = [];
	// Quoted strings ("" is an escaped quote in G-code).
	const bare = tail.replace(/"((?:[^"]|"")*)"?/g, (_all, inner: string) => {
		out.push(inner, inner.replace(/""/g, "\""));
		return " ";
	});
	// Unquoted values: `Pabc123`, `= abc123`, `password: abc123`.
	// Bare words after a `;` are prose.
	for (const token of bare.split(";")[0].split(/[\s;{}()=:,]+/)) {
		if (token === "") continue;
		out.push(token);
		if (/^[A-Za-z]/.test(token)) out.push(token.slice(1));
	}
	return out;
}

/** Words that are never worth scrubbing everywhere, even if they follow a sensitive command. */
const HARMLESS = new Set([
	"true", "false", "null", "password", "passwd", "ssid", "http", "https", "mqtt", "telnet", "network", "wifi",
	"var", "global", "param", "with", "this", "that", "from", "your", "here",
]);
const MIN_SECRET_LENGTH = 4;

/** Every secret value written in any of the files. */
export function collectSecrets(texts: Iterable<string>): Array<string> {
	const found = new Set<string>();
	for (const text of texts) {
		for (const line of text.split(/\r\n|\r|\n/)) {
			for (const s of secretsOfLine(line)) {
				const value = s.trim();
				if (value.length >= MIN_SECRET_LENGTH && !HARMLESS.has(value.toLowerCase()) && !/^-?\d{1,3}$/.test(value)) found.add(value);
			}
		}
	}
	// Longest first, so a secret containing another is removed whole.
	return [...found].sort((a, b) => b.length - a.length);
}

/** Remove any known secret from a piece of text (a message, for instance). */
export function scrub(text: string, secrets: ReadonlyArray<string>): string {
	let out = text;
	for (const s of secrets) {
		if (out.includes(s)) out = out.split(s).join(MASK);
	}
	return out;
}

/** A line made safe to show: masked from the command onwards, then scrubbed of known secrets. */
export function safeLine(line: string, secrets: ReadonlyArray<string>): string {
	const redacted = redactLine(line);
	if (redacted === line) return scrub(line, secrets);
	const head = redacted.slice(0, redacted.length - MASK.length);
	return `${scrub(head, secrets)}${MASK}`;
}
