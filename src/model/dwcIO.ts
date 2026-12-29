/** The DWC machine store, narrowed to the calls this plugin makes. Every call is silent: we show errors ourselves. */

import { useMachineStore } from "@/stores/machine";

import type { StoreIO } from "./ignoreStore";

interface Store {
	getFileList(directory: string): Promise<Array<{ name: string; isDirectory: boolean; size?: number | bigint; lastModified?: Date | null }>>;
	download(file: { filename: string; type: string }, showProgress: boolean, showSuccess: boolean, showError: boolean): Promise<unknown>;
	upload(file: { filename: string; content: string }, showProgress: boolean, showSuccess: boolean, showError: boolean): Promise<unknown>;
	makeDirectory(directory: string): Promise<unknown>;
}

export function dwcIO(): StoreIO {
	const store = useMachineStore() as unknown as Store;
	return {
		list: (directory) => store.getFileList(directory),
		async read(path) {
			const content = await store.download({ filename: path, type: "text" }, false, false, false);
			return typeof content === "string" ? content : String(content ?? "");
		},
		async write(path, content) {
			await store.upload({ filename: path, content }, false, false, false);
		},
		async makeDirectory(directory) {
			await store.makeDirectory(directory);
		},
	};
}
