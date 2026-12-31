// Roda o mesmo roteiro no Node e em cada navegador e compara a trajetória bit a bit.
// node compare.mjs [chromium firefox webkit]   (padrão: os três, que o Playwright precisa ter instalado)
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as playwright from "playwright";

const engines = process.argv.length > 2 ? process.argv.slice(2) : ["chromium", "firefox", "webkit"];
const entryPoints = [join(import.meta.dirname, "scenario.ts")];
const folder = await mkdtemp(join(tmpdir(), "determinismo-"));

async function runInNode() {
	const outfile = join(folder, "scenario.mjs");
	await build({ entryPoints, bundle: true, platform: "node", format: "esm", outfile });
	return (await import(pathToFileURL(outfile))).run();
}

async function runInBrowser(engine, script) {
	const browser = await playwright[engine].launch();
	try {
		const page = await browser.newPage();
		await page.addScriptTag({ content: script });
		return { version: browser.version(), results: await page.evaluate("scenario.run()") };
	} finally {
		await browser.close();
	}
}

try {
	const reference = await runInNode();
	console.log(`Node ${process.version}: ${Object.keys(reference).length} cenários`);
	const bundle = await build({ entryPoints, bundle: true, format: "iife", globalName: "scenario", write: false });
	let failed = false;
	for (const engine of engines) {
		const { version, results } = await runInBrowser(engine, bundle.outputFiles[0].text);
		const different = Object.entries(reference).filter(([name, marks]) => String(marks) !== String(results[name]));
		console.log(`${engine} ${version}: ${different.length === 0 ? "idêntico" : "DIFERENTE"}`);
		for (const [name, marks] of different) {
			console.log(`  ${name}: diverge no segundo ${marks.findIndex((mark, i) => mark !== results[name][i]) + 1}`);
		}
		failed ||= different.length > 0;
	}
	process.exitCode = failed ? 1 : 0;
} finally {
	await rm(folder, { recursive: true, force: true });
}
