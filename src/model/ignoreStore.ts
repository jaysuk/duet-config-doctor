/** Reading and writing `ignore.json`, the one file this plugin puts on the card. */

import { IGNORE_FILE, PLUGIN_DIR } from "./constants";
import { emptyIgnoreList, parseIgnoreList, serialiseIgnoreList, type IgnoreList } from "./ignore";
import type { ListItem } from "./scan";

export interface StoreIO {
	list(directory: string): Promise<Array<ListItem>>;
	read(path: string): Promise<string>;
	write(path: string, content: string): Promise<void>;
	makeDirectory(directory: string): Promise<void>;
}

export interface Loaded {
	list: IgnoreList;
	/** The file exists but is not an ignore list. */
	corrupt: boolean;
}

/** A missing folder or file is an empty list. A file that exists and cannot be read is an error. */
export async function loadIgnoreList(io: StoreIO): Promise<Loaded> {
	let text: string;
	try {
		text = await io.read(IGNORE_FILE);
	} catch (e) {
		let items: Array<ListItem>;
		try {
			items = await io.list(PLUGIN_DIR);
		} catch {
			return { list: emptyIgnoreList(), corrupt: false };
		}
		if (!items.some((i) => i.name.toLowerCase() === "ignore.json")) return { list: emptyIgnoreList(), corrupt: false };
		throw e;
	}
	return parseIgnoreList(text);
}

export async function saveIgnoreList(io: StoreIO, list: IgnoreList): Promise<void> {
	try {
		await io.makeDirectory(PLUGIN_DIR);
	} catch {
		// It is normally already there; the upload below reports a real failure.
	}
	await io.write(IGNORE_FILE, serialiseIgnoreList(list));
}
