/**
 * Read the configuration files off the machine: one request at a time, never more than one in flight
 * (a standalone Duet has few sockets), with limits, cancellation and a record of everything not read.
 */

export interface ListItem { name: string; isDirectory: boolean; size?: number | bigint; lastModified?: Date | null }

/** The only machine calls a scan makes. */
export interface ScanIO {
	list(directory: string): Promise<Array<ListItem>>;
	read(path: string): Promise<string>;
}

export type Root = "sys" | "macros" | "filaments" | "menu";

export interface Directories { system: string; macros: string; filaments: string; menu: string }

export const DEFAULT_DIRECTORIES: Directories = { system: "0:/sys", macros: "0:/macros", filaments: "0:/filaments", menu: "0:/menu" };

export const LIMITS = {
	/** Larger files are not configuration; they are reported as skipped. */
	maxFileBytes: 256 * 1024,
	maxFiles: 600,
	maxFolders: 150,
	/** Folder levels below a root. */
	maxDepth: 5,
};
export type Limits = typeof LIMITS;

export interface ScannedFile {
	/** Path on the machine. */
	path: string;
	/** The same file as RepRapFirmware's default layout would name it (`0:/sys/...`), which is what the checks use. */
	virtual: string;
	text: string;
	modified: Date | null;
}

export type SkipReason = "tooLarge" | "failed" | "folderFailed" | "depth" | "fileLimit" | "folderLimit" | "cancelled";

export interface Skipped { path: string; reason: SkipReason; detail?: string }

export interface ScanResult {
	files: Array<ScannedFile>;
	/** Virtual paths of every file (and folder, with a trailing slash) the listings showed, read or not. Lowercase. */
	listed: Set<string>;
	skipped: Array<Skipped>;
	/** Files that are not configuration (firmware images, backups, data) and so were not read. */
	ignored: Array<string>;
	cancelled: boolean;
}

export interface ScanProgress { done: number; current: string }

export interface ScanOptions {
	onProgress?: (progress: ScanProgress) => void;
	isCancelled?: () => boolean;
	limits?: Partial<Limits>;
}

/** Strip trailing slashes; fall back to the default when the object model has nothing. */
export function directoriesFrom(model: unknown): Directories {
	const d = (model as { directories?: Partial<Record<keyof Directories, unknown>> } | null)?.directories;
	const pick = (key: keyof Directories): string => {
		const value = d?.[key];
		return typeof value === "string" && value.replace(/\/+$/, "") !== "" ? value.replace(/\/+$/, "") : DEFAULT_DIRECTORIES[key];
	};
	return { system: pick("system"), macros: pick("macros"), filaments: pick("filaments"), menu: pick("menu") };
}

const MENU_IMAGE = /\.(img|xbm|bmp|bin)$/i;
const NOT_GCODE = /\.(png|jpe?g|gif|bmp|bin|uf2|zip|gz|json|csv|txt|md|bak|log|pdf|html?|js|css|map|img)$/i;

type Disposition = "read" | "listOnly" | "ignore";

/** Which files are configuration, by the folder they are in. */
export function dispositionOf(root: Root, relative: string): Disposition {
	const name = relative.slice(relative.lastIndexOf("/") + 1);
	if (name.startsWith(".")) return "ignore";
	if (root === "menu") return MENU_IMAGE.test(name) ? "listOnly" : (/\.(bak|md)$/i.test(name) ? "ignore" : "read");
	if (root === "sys") {
		const lower = relative.toLowerCase();
		if (lower === "heightmap.csv" || lower === "board.txt") return "read";
		return /\.g$/i.test(name) ? "read" : "ignore";
	}
	// Macros and filament files are G-code whether or not they have an extension.
	return NOT_GCODE.test(name) ? "ignore" : "read";
}

export async function scanMachine(io: ScanIO, directories: Directories, options: ScanOptions = {}): Promise<ScanResult> {
	const limits = { ...LIMITS, ...options.limits };
	const result: ScanResult = { files: [], listed: new Set(), skipped: [], ignored: [], cancelled: false };
	let folders = 0;

	const cancelled = (): boolean => {
		if (options.isCancelled?.() === true) result.cancelled = true;
		return result.cancelled;
	};

	/** A root folder that will not list is "nothing there yet" if its parent does not contain it either. */
	async function isMissing(directory: string): Promise<boolean> {
		const cut = directory.lastIndexOf("/");
		const parent = cut === -1 ? "0:/" : directory.slice(0, cut + 1);
		const name = directory.slice(cut + 1).toLowerCase();
		try {
			const items = await io.list(parent);
			return !items.some((i) => i.isDirectory && i.name.toLowerCase() === name);
		} catch {
			return false;
		}
	}

	const order: Array<[Root, string]> = [["sys", directories.system], ["macros", directories.macros], ["filaments", directories.filaments], ["menu", directories.menu]];

	for (const [root, base] of order) {
		const queue: Array<{ path: string; relative: string; depth: number }> = [{ path: base, relative: "", depth: 0 }];
		while (queue.length > 0) {
			const folder = queue.shift()!;
			if (cancelled()) { result.skipped.push({ path: folder.path, reason: "cancelled" }); continue; }
			if (folders >= limits.maxFolders) { result.skipped.push({ path: folder.path, reason: "folderLimit" }); continue; }
			folders++;
			options.onProgress?.({ done: result.files.length, current: folder.path });

			let items: Array<ListItem>;
			try {
				items = await io.list(folder.path);
			} catch (e) {
				if (folder.depth === 0 && await isMissing(folder.path)) continue;
				result.skipped.push({ path: folder.path, reason: "folderFailed", detail: errorText(e) });
				continue;
			}

			const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
			for (const item of sorted) {
				const path = `${folder.path}/${item.name}`;
				const relative = folder.relative === "" ? item.name : `${folder.relative}/${item.name}`;
				if (item.isDirectory) {
					if (root === "sys" && relative.toLowerCase() === "configdoctor") continue;
					result.listed.add(`0:/${root}/${relative}/`.toLowerCase());
					if (folder.depth + 1 > limits.maxDepth) result.skipped.push({ path, reason: "depth" });
					else queue.push({ path, relative, depth: folder.depth + 1 });
					continue;
				}
				const virtual = `0:/${root}/${relative}`;
				result.listed.add(virtual.toLowerCase());
				const disposition = dispositionOf(root, relative);
				if (disposition === "ignore") { result.ignored.push(path); continue; }
				const modified = item.lastModified ?? null;
				if (disposition === "listOnly") { result.files.push({ path, virtual, text: "", modified }); continue; }
				if (cancelled()) { result.skipped.push({ path, reason: "cancelled" }); continue; }
				if (Number(item.size ?? 0) > limits.maxFileBytes) { result.skipped.push({ path, reason: "tooLarge" }); continue; }
				if (result.files.length >= limits.maxFiles) { result.skipped.push({ path, reason: "fileLimit" }); continue; }
				options.onProgress?.({ done: result.files.length, current: path });
				try {
					const text = await io.read(path);
					if (text.length > limits.maxFileBytes) result.skipped.push({ path, reason: "tooLarge" });
					else result.files.push({ path, virtual, text, modified });
				} catch (e) {
					result.skipped.push({ path, reason: "failed", detail: errorText(e) });
				}
			}
		}
	}
	return result;
}

export function errorText(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}
