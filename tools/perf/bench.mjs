/* global window, performance, setTimeout, localStorage, requestAnimationFrame */
/**
 * Teste de desempenho padrão: os mesmos lugares, o mesmo piloto e a mesma estrada, no jogo compilado.
 *
 * - `imagem`: o carro parado num ponto fixo; custo da placa de vídeo por quadro, chamadas e triângulos;
 * - `correndo`: a imagem do mesmo ponto com o carro a 145 km/h;
 * - `dirigindo`: um piloto automático segue a via; intervalo entre quadros e tempo do processador.
 *
 * Uso: npm run build && npx vite preview --port 4173   (em outro terminal)
 *      cd tools/perf && npm install && node bench.mjs <saida.json> [--contra antes.json] [--qualidade media] [--so nome,nome]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const [output] = args;
const quality = option("qualidade", "media");
const only = option("so", "");
const url = option("url", "http://localhost:4173/");
const SECONDS = 7;

/** Lugares medidos; `at` é a distância percorrida na estrada (m), ou 20 m antes da primeira ponte ou do primeiro túnel */
const SCENARIOS = [
	{ name: "garagem", place: { trackId: "garagem" } },
	{ name: "campo", place: { trackId: "estrada", landscape: "campo" }, at: 300, drive: true },
	{ name: "deserto", place: { trackId: "estrada", landscape: "deserto" }, at: 300 },
	{ name: "floresta", place: { trackId: "estrada", landscape: "floresta" }, at: 300, drive: true },
	{ name: "rodovia", place: { trackId: "rodovia", landscape: "campo", traffic: "intenso" }, at: 300, drive: true },
	{ name: "ponte", place: { trackId: "estrada", landscape: "campo" }, at: "bridge" },
	{
		name: "tunel",
		place: { trackId: "rodovia", landscape: "floresta", traffic: "intenso" },
		at: "tunnel",
		drive: true,
	},
].filter(({ name }) => only.split(",").some((part) => name.includes(part)));

const browser = await chromium.launch({
	channel: "chrome",
	headless: true,
	args: ["--use-angle=d3d11", "--enable-gpu", "--force_high_performance_gpu"],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.addInitScript((quality) => {
	const graphics = { quality, adaptiveResolution: false };
	const game = { vehicleId: "bmw_f82", trackId: "rodovia", roadSeed: 1, scoring: "off" };
	localStorage.setItem("configuracoes", JSON.stringify({ version: 1, settings: { graphics, game } }));
}, quality);
await page.goto(`${url}?dev`);
await page.waitForFunction(() => performance.getEntriesByName("carro-pronto").length > 0, null, { timeout: 40000 });
await page.keyboard.down("w");
await page.waitForTimeout(600);
await page.keyboard.up("w");

const results = {};
for (const { name, place, at, drive } of SCENARIOS) {
	const { trackId } = place;
	await page.evaluate(
		async ({ place, at }) => {
			const game = window.jogo;
			const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
			const { trackId, ...road } = place;
			game.setPaused(true);
			game.settings.set("game", road);
			game.setPaused(false, trackId);
			await wait(1000);
			while (game.dawn.active) await wait(50);
			await wait(3000);
			if (at === undefined) return;
			const { surface } = game.environment.track;
			let row;
			if (typeof at === "string") {
				row = surface.structures.next(at, 0).from - 10;
				// longe da largada: monta o lugar antes de pôr o carro nele
				const [x, z] = surface.path.axis.subarray(4 * row);
				game.environment.follow({ x: x - surface.origin.x, z: z - surface.origin.z });
			} else {
				surface.path.extendTo(at + 900);
				row = surface.path.rowAt(at);
			}
			const [x, z, rightX, rightZ] = surface.path.axis.subarray(4 * row, 4 * row + 4);
			const { origin } = surface;
			game.player.physics.placeOnSurface(
				{ x: x + 1.9 * rightX - origin.x, y: surface.path.height(row) + 1, z: z + 1.9 * rightZ - origin.z },
				{ x: rightZ, z: -rightX },
			);
			await wait(200);
			game.cameraController.snap();
			while (surface.pending > 0) await wait(50);
			await wait(1500);
		},
		{ place, at },
	);
	const image = await page.evaluate(async () => {
		const game = window.jogo;
		const { gpu } = await game.measureImage();
		return {
			gpu,
			chamadas: game.renderer.info.render.calls,
			mil_triangulos: Math.round(game.renderer.info.render.triangles / 1000),
		};
	});
	// `measureImage` desenha 3 vezes por quadro sem zerar a contagem: um quadro comum zera
	Object.assign(
		image,
		await page.evaluate(async () => {
			const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
			await frame();
			await frame();
			const { render, memory, programs } = window.jogo.renderer.info;
			return {
				chamadas: render.calls,
				mil_triangulos: Math.round(render.triangles / 1000),
				texturas: memory.textures,
				shaders: programs.length,
			};
		}),
	);
	results[name] = { imagem: image };
	if (at !== undefined) {
		// a mesma vista a 145 km/h, congelada: o que só trabalha em movimento
		results[name].correndo = await page.evaluate(async () => {
			const game = window.jogo;
			const { physics } = game.player;
			const { x, z } = physics.forwardDirection();
			physics.chassisBody.setLinearVelocity({ x: 40 * x, y: 0, z: 40 * z });
			await new Promise((resolve) => setTimeout(resolve, 600));
			game.setPaused(true);
			const { gpu } = await game.measureImage();
			game.setPaused(false);
			physics.chassisBody.setLinearVelocity({ x: 0, y: 0, z: 0 });
			return { gpu };
		});
	}
	if (!drive) continue;
	results[name].dirigindo = await page.evaluate(
		async ({ seconds, highway }) => {
			const game = window.jogo;
			const { inputManager: input, player, environment, trafficLayer, performanceManager: meter } = game;
			const original = input.update;
			const position = { x: 0, y: 0, z: 0 };
			const velocity = { x: 0, y: 0, z: 0 };
			const offset = highway ? 5.625 : 1.9;
			input.update = function (...values) {
				original.apply(this, values);
				const { path, origin } = environment.track.surface;
				player.physics.chassisBody.getPosition(position);
				player.physics.chassisBody.getLinearVelocity(velocity);
				const x = position.x + origin.x;
				const z = position.z + origin.z;
				const speed = Math.hypot(velocity.x, velocity.z);
				const row = path.rowAt(x);
				const aim = 4 * (row + Math.round((8 + speed * 0.55) / 2));
				const toX = path.axis[aim] + offset * path.axis[aim + 2] - x;
				const toZ = path.axis[aim + 1] + offset * path.axis[aim + 3] - z;
				const forward = player.physics.forwardDirection();
				const angle = Math.atan2(forward.x * toZ - forward.z * toX, forward.x * toX + forward.z * toZ);
				let bend = 0;
				for (let i = 0; i < 70; i += 5) {
					const [a, b] = [4 * (row + i), 4 * (row + i + 5)];
					bend = Math.max(
						bend,
						Math.abs(path.axis[a + 2] * path.axis[b + 3] - path.axis[a + 3] * path.axis[b + 2]) / 10,
					);
				}
				let gap = 300;
				const { traffic } = trafficLayer;
				for (const car of traffic?.flow.cars ?? []) {
					const ahead = car.along - traffic.driver.along;
					if (car.active && Math.abs(car.offset - offset) < 2.3 && ahead > 0) gap = Math.min(gap, ahead - 8);
				}
				const target = Math.min(42, Math.max(0, 12 + gap * 0.5), Math.sqrt(6 / Math.max(bend, 1e-5)));
				input.frame.steer = Math.max(-1, Math.min(1, angle * 2.2));
				input.frame.throttle = speed < target ? 1 : 0;
				input.frame.brake = speed > target * 1.08 ? 0.6 : 0;
			};
			await new Promise((resolve) => setTimeout(resolve, 2500));
			meter.setEnabled(true);
			await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
			const { summary, samples } = meter.report();
			meter.setEnabled(false);
			input.update = original;
			const slow = samples.frame.filter((time) => time > 25).length;
			const pick = ({ median, p95, p99 }) => [median, p95, p99].map((value) => Math.round(value * 100) / 100);
			return {
				quadro: pick(summary.frame),
				processador: pick(summary.cpu),
				desenho: pick(summary.desenho),
				cena: pick(summary.cena),
				fisica: pick(summary["física"]),
				pior: Math.round(Math.max(...samples.frame)),
				lentos: slow,
				km_h: Math.round(player.getCurrentSpeed()),
			};
		},
		{ seconds: SECONDS, highway: trackId === "rodovia" },
	);
}
await browser.close();

const report = { data: new Date().toISOString().slice(0, 10), quality, results, errors };
if (output && !output.startsWith("--")) writeFileSync(output, JSON.stringify(report, null, "\t"));
const before = option("contra", null) && JSON.parse(readFileSync(option("contra"), "utf8")).results;
for (const [name, result] of Object.entries(results)) {
	for (const [kind, values] of Object.entries(result)) {
		const old = before?.[name]?.[kind];
		const show = ([key, value]) => {
			const text = Array.isArray(value) ? value.join("/") : typeof value === "number" ? +value.toFixed(2) : value;
			const past = old?.[key];
			if (past === undefined) return `${key} ${text}`;
			return `${key} ${Array.isArray(past) ? past.join("/") : +past.toFixed(2)} → ${text}`;
		};
		console.log(`${name} (${kind}): ${Object.entries(values).map(show).join(" | ")}`);
	}
}
if (errors.length > 0) console.log("erros:", errors);
