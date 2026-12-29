import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dwc, mountInDwc, notifications, resetDwc, sentCodes, setConnected, setModel } from "dwc-plugin-test-kit";

import ConfigDoctorPage from "../src/components/ConfigDoctorPage.vue";
import ConfigDoctorWidget from "../src/components/ConfigDoctorWidget.vue";
import { IGNORE_FILE } from "../src/model/constants";
import { resetSession } from "../src/model/session";
import { BROKEN, cardIO, corexyModel, type Card } from "../src/__tests__/fixtures";

const machine = vi.hoisted(() => ({
	card: {} as Record<string, string>,
	writes: [] as Array<string>,
	requests: 0,
	failList: false,
	clipboard: [] as Array<string>,
	downloads: [] as Array<string>,
}));

vi.mock("@/stores/machine", () => ({
	useMachineStore: () => ({
		get model() { return dwc.model; },
		get isConnected() { return dwc.connected; },
		async sendCode(code: string) { dwc.sentCodes.push(code); return ""; },
		async getFileList(directory: string) {
			machine.requests++;
			if (machine.failList) throw new Error("boom");
			return cardIO(machine.card).list(directory);
		},
		async download({ filename }: { filename: string }) {
			machine.requests++;
			return cardIO(machine.card).read(filename);
		},
		async upload({ filename, content }: { filename: string; content: string }) {
			machine.writes.push(filename);
			machine.card[filename] = content;
		},
		async makeDirectory() { /* exists */ },
	}),
}));
vi.mock("dwc-plugin-runtime/clipboard", () => ({ copyText: async (s: string) => { machine.clipboard.push(s); return true; } }));
vi.mock("dwc-plugin-runtime/download", () => ({ downloadBlob: (name: string) => { machine.downloads.push(name); } }));

let wrapper: VueWrapper;

async function settle(): Promise<void> {
	for (let i = 0; i < 5; i++) {
		await flushPromises();
		await new Promise((r) => setTimeout(r, 5));
	}
}

async function open(card: Card = {}): Promise<VueWrapper> {
	machine.card = { ...card };
	setModel(corexyModel());
	wrapper = mountInDwc(ConfigDoctorPage, { global: {} });
	await settle();
	return wrapper;
}

async function click(testid: string): Promise<void> {
	await wrapper.find(`[data-testid="${testid}"]`).trigger("click");
	await settle();
}

async function clickInDialog(testid: string): Promise<void> {
	document.querySelector<HTMLElement>(`[data-testid="${testid}"]`)!.click();
	await settle();
}

beforeEach(() => {
	resetDwc();
	resetSession();
	localStorage.clear();
	Object.assign(machine, { card: {}, writes: [], requests: 0, failList: false, clipboard: [], downloads: [] });
});
afterEach(() => {
	wrapper?.unmount();
	document.body.innerHTML = "";
});

describe("ConfigDoctorPage", () => {
	it("asks the machine for nothing when opened", async () => {
		await open(BROKEN);
		expect(wrapper.text()).toContain("plugins.configDoctor.scan.empty");
		expect(machine.requests).toBe(0);
		expect(machine.writes).toEqual([]);
		expect(sentCodes()).toEqual([]);
	});

	it("cannot scan while disconnected", async () => {
		setConnected(false);
		await open(BROKEN);
		expect(wrapper.text()).toContain("plugins.configDoctor.scan.disconnected");
		expect(wrapper.find("[data-testid=scan]").attributes("disabled")).toBeDefined();
	});

	it("scans without writing or sending anything, and masks secrets", async () => {
		await open(BROKEN);
		await click("scan");
		expect(wrapper.findAll("[data-testid=finding]").length).toBeGreaterThan(2);
		expect(wrapper.html()).not.toContain("s3cr3tPassw0rd");
		expect(machine.writes).toEqual([]);
		expect(sentCodes()).toEqual([]);
	});

	it("reports folders that cannot be listed", async () => {
		machine.failList = true;
		await open(BROKEN);
		await click("scan");
		expect(wrapper.text()).toContain("plugins.configDoctor.summary.partial");
		expect(wrapper.text()).toContain("plugins.configDoctor.skipped.reason.folderFailed");
	});

	it("says an empty card has no files", async () => {
		await open({});
		await click("scan");
		expect(wrapper.text()).toContain("plugins.configDoctor.summary.noFiles");
		expect(wrapper.find("[data-testid=clean]").exists()).toBe(true);
	});

	it("ignores a finding after asking, writes only its own file, and restores it", async () => {
		await open(BROKEN);
		await click("scan");
		const before = wrapper.findAll("[data-testid=finding]").length;
		await click("ignore");
		expect(machine.writes).toEqual([]);
		await clickInDialog("dialog-action-1");
		expect(machine.writes).toEqual([IGNORE_FILE]);
		expect(wrapper.findAll("[data-testid=finding]").length).toBeLessThan(before);

		const tab = wrapper.findAll(".v-tab").find((w) => w.text().includes("tabs.ignored"))!;
		await tab.trigger("click");
		await settle();
		await click("restore");
		await clickInDialog("dialog-action-0");
		expect(machine.writes).toEqual([IGNORE_FILE, IGNORE_FILE]);
		expect(JSON.parse(machine.card[IGNORE_FILE]).rules).toEqual([]);
		expect(sentCodes()).toEqual([]);
	});

	it("asks again before replacing a corrupt ignore list", async () => {
		await open({ ...BROKEN, [IGNORE_FILE]: "not json" });
		await click("scan");
		expect(wrapper.find("[data-testid=store-problem]").exists()).toBe(true);
		expect(machine.writes).toEqual([]);
		await click("ignore");
		expect(document.body.textContent).toContain("ignoreDialog.corrupt");
		await clickInDialog("dialog-cancel");
		expect(machine.card[IGNORE_FILE]).toBe("not json");
	});

	it("copies and downloads the report", async () => {
		await open(BROKEN);
		await click("scan");
		await click("copy");
		await click("download");
		expect(machine.clipboard[0]).toContain("plugins.configDoctor.report.title");
		expect(machine.clipboard[0]).not.toContain("s3cr3tPassw0rd");
		expect(machine.downloads[0]).toMatch(/^config-doctor-\d{4}-\d{2}-\d{2}\.md$/);
		expect(notifications()).toHaveLength(1);
		expect(machine.writes).toEqual([]);
	});

	it("shows the comparison", async () => {
		await open(BROKEN);
		await click("scan");
		await wrapper.findAll(".v-tab").find((w) => w.text().includes("tabs.comparison"))!.trigger("click");
		await settle();
		expect(wrapper.findAll("[data-testid=row]").length).toBeGreaterThan(0);
	});

	it("opens the About tab", async () => {
		await open({});
		await wrapper.findAll(".v-tab").find((w) => w.text().includes("tabs.about"))!.trigger("click");
		await settle();
		expect(wrapper.text()).toContain("plugins.configDoctor.about.description");
		expect(machine.requests).toBe(0);
	});
});

describe("ConfigDoctorWidget", () => {
	it("says there is no scan, then shows the last one", async () => {
		wrapper = mountInDwc(ConfigDoctorWidget);
		expect(wrapper.text()).toContain("plugins.configDoctor.widget.none");
		wrapper.unmount();
		await open(BROKEN);
		await click("scan");
		wrapper.unmount();
		const requests = machine.requests;
		wrapper = mountInDwc(ConfigDoctorWidget);
		expect(wrapper.text()).toContain("plugins.configDoctor.summary.counts");
		expect(machine.requests).toBe(requests);
		await wrapper.find("[data-testid=open]").trigger("click");
	});
});
