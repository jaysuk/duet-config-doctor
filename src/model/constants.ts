/** Shared plugin identifiers. Leaf module so any file can import them without pulling in index.ts. */
export const PLUGIN_MANIFEST_ID = "ConfigDoctor";
export const PLUGIN_ID = "configDoctor";
export const ROUTE_PATH = "/Plugins/ConfigDoctor";
export const EMBEDDABLE_ID = "ConfigDoctor.Widget";
export const DOCS_URL = "https://github.com/jaysuk/duet-config-doctor";
export const LS_LAST_SCAN = "configDoctor.lastScan";

/** The only folder this plugin writes to, and the only file it writes there. */
export const PLUGIN_DIR = "0:/sys/ConfigDoctor";
export const IGNORE_FILE = `${PLUGIN_DIR}/ignore.json`;
