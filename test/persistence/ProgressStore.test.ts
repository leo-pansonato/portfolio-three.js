import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CLASS_PRIZE } from "../../src/game/scoring/rules";
import {
	carRecord,
	classPrize,
	earn,
	EMPTY_PROGRESS,
	finishRun,
	NEW_CAR,
	parseProgress,
	Progress,
	runsOfClass,
} from "../../src/game/progress/progress";
import { ClaimWriter } from "../../src/persistence/claimWriter";
import MemoryStorage from "../../src/persistence/MemoryStorage";
import { createRecord, openRecord } from "../../src/persistence/progressRecord";
import ProgressStore from "../../src/persistence/ProgressStore";

const alone: ClaimWriter = () => Promise.resolve(true);
const { runs } = EMPTY_PROGRESS;
const RICH: Progress = { credits: 500, garage: ["bmw_f82"], cars: { bmw_f82: { ...NEW_CAR, distance: 1000 } }, runs };

async function open(disk = new MemoryStorage(), claim = alone) {
	const store = new ProgressStore(disk, claim);
	await store.settled();
	return store;
}

describe("formato do progresso", () => {
	it("o arquivo da versão 1 abre na versão atual", () => {
		const text = readFileSync(new URL("./progresso-v1.json", import.meta.url), "utf8");
		expect(openRecord(JSON.parse(text))).toEqual({
			state: "bom",
			progress: {
				credits: 4200,
				garage: ["bmw_f82", "mercedes_g63"],
				cars: { bmw_f82: { ...NEW_CAR, distance: 15300.5 }, mercedes_g63: { ...NEW_CAR, distance: 820 } },
				runs,
			},
		});
	});

	it("as conversões se encadeiam a partir da versão do arquivo", () => {
		const conversions = [
			(old: any) => ({ dinheiro: old.moedas * 10 }),
			(old: any) => ({ credits: old.dinheiro, garage: [], cars: {}, runs: {} }),
		];
		const from = (version: number, progress: unknown) => openRecord({ version, progress }, conversions, 3);
		expect(from(1, { moedas: 7 })).toEqual({ state: "bom", progress: { credits: 70, garage: [], cars: {}, runs } });
		expect(from(2, { dinheiro: 7 })).toEqual({
			state: "bom",
			progress: { credits: 7, garage: [], cars: {}, runs },
		});
		expect(from(1, null).state).toBe("danificado");
		expect(from(4, {}).state).toBe("versao-nova");
	});

	it("valor impossível é dano, não zero", () => {
		for (const credits of [-1, 1.5, NaN, "9", undefined])
			expect(parseProgress({ credits, garage: [], cars: {}, runs: {} })).toBeNull();
		for (const distance of [-1, Infinity, null])
			expect(
				parseProgress({ credits: 0, garage: [], cars: { a: { ...NEW_CAR, distance } }, runs: {} }),
			).toBeNull();
		for (const points of [0, -5, 1.5, null])
			expect(
				parseProgress({ credits: 0, garage: [], cars: {}, runs: { livre: [{ points, vehicleId: "a" }] } }),
			).toBeNull();
		for (const garage of [undefined, "bmw_f82", [1], ["bmw_f82", "bmw_f82"]])
			expect(parseProgress({ credits: 0, garage, cars: {}, runs: {} })).toBeNull();
		expect(openRecord([]).state).toBe("danificado");
	});
});

describe("corrida terminada", () => {
	it("paga os créditos e guarda só as três melhores do modo", () => {
		let progress = EMPTY_PROGRESS;
		for (const points of [5_000, 90_400, 1_200, 30_000])
			progress = finishRun(progress, "sprint", { points, vehicleId: "bmw_f82", index: 560 });
		// a estreia na classe paga uma vez só
		expect(progress.credits).toBe(CLASS_PRIZE + 5 + 90 + 1 + 30);
		expect(progress.runs.sprint.map(({ points }) => points)).toEqual([90_400, 30_000, 5_000]);
		expect(progress.runs.livre).toEqual([]);
		// outra classe tem a própria lista, mesmo com menos pontos
		for (const points of [900, 800, 700, 600])
			progress = finishRun(progress, "sprint", { points, vehicleId: "mercedes_g63", index: 394 });
		expect(progress.credits).toBe(2 * CLASS_PRIZE + 5 + 90 + 1 + 30);
		expect(classPrize(progress, 700)).toBe(CLASS_PRIZE);
		expect(classPrize(progress, null)).toBe(0);
		const points = (name: "B" | "D") => runsOfClass(progress.runs.sprint, name).map((run) => run.points);
		expect([points("B"), points("D")]).toEqual([
			[90_400, 30_000, 5_000],
			[900, 800, 700],
		]);
		expect(parseProgress(JSON.parse(JSON.stringify(progress)))).toEqual(progress);
	});
});

describe("ProgressStore", () => {
	it("o recorde de cada carro fica guardado, mesmo fora das melhores da classe", () => {
		let progress = EMPTY_PROGRESS;
		const run = (vehicleId: string, points: number) =>
			(progress = finishRun(progress, "livre", { points, vehicleId, index: 560 }));
		for (const points of [900, 800, 700]) run("bmw_f82", points);
		for (const points of [100, 300, 200]) run("mercedes_g63", points);
		const { livre } = progress.runs;
		expect(livre.map(({ points }) => points)).toEqual([900, 800, 700, 300]);
		expect(["bmw_f82", "mercedes_g63", "outro"].map((id) => carRecord(livre, id))).toEqual([900, 300, 0]);
	});

	it("corridas de antes das classes continuam guardadas, à parte", () => {
		const old = { credits: 5, garage: [], cars: {}, runs: { livre: [{ points: 9000, vehicleId: "bmw_f82" }] } };
		const opened = openRecord({ version: 4, savedAt: "", progress: old });
		if (opened.state !== "bom") throw new Error(opened.state);
		expect(runsOfClass(opened.progress.runs.livre, null).map(({ points }) => points)).toEqual([9000]);
		const run = { points: 50, vehicleId: "bmw_f82", index: 560 };
		expect(finishRun(opened.progress, "livre", run).runs.livre).toHaveLength(2);
	});

	it("quem tinha uma peça que foi dividida fica com todas as que saíram dela, sem pagar de novo", () => {
		const old = {
			...EMPTY_PROGRESS,
			garage: ["bmw_f82"],
			cars: {
				bmw_f82: {
					distance: 10,
					owned: { engine: [1, 3], aerodynamics: [2] },
					installed: {
						tires: 0,
						engine: 3,
						transmission: 0,
						brakes: 0,
						suspension: 0,
						weight: 0,
						aerodynamics: 2,
					},
					setups: [{ rideHeight: -10, frontBar: 20 }, null, null],
					setup: 0,
				},
			},
		};
		const opened = openRecord({ version: 6, savedAt: "", progress: old });
		const car = opened.state === "bom" ? opened.progress.cars.bmw_f82 : null;
		expect(car?.owned).toEqual({
			engine: [1, 3],
			exhaust: [1, 3],
			turbo: [1, 3],
			frontAero: [2],
			rearAero: [2],
		});
		expect(car?.installed).toMatchObject({ exhaust: 3, turbo: 3, engine: 3, rearAero: 2, frontBar: 0 });
		expect(car?.setups[0]).toMatchObject({ frontHeight: -10, rearHeight: -10, frontBar: 20 });
	});

	it("repetir a mesma transação dez vezes, junto ou depois de reabrir, não altera o saldo", async () => {
		const disk = new MemoryStorage();
		const store = await open(disk);
		const gain = () => store.commit("corrida:1", (progress) => earn(progress, 300));
		const results = await Promise.all(Array.from({ length: 10 }, gain));
		expect(results.filter(Boolean)).toHaveLength(1);
		const again = await open(disk);
		expect(await again.commit("corrida:1", (progress) => earn(progress, 300))).toBe(false);
		expect(again.getState()).toEqual({ status: "salvo", progress: { credits: 300, garage: [], cars: {}, runs } });
	});

	it("a distância entra por carro, a cada 30 s, e não se perde durante uma gravação", async () => {
		const disk = new MemoryStorage();
		const write = vi.spyOn(disk, "write");
		const store = await open(disk);
		for (let i = 0; i < 29; i++) store.drive("bmw_f82", 20, 1);
		await store.settled();
		expect(write).not.toHaveBeenCalled();
		store.drive("bmw_f82", 20, 1);
		const gain = store.commit("corrida:1", (progress) => earn(progress, 5));
		store.drive("mercedes_g63", 7, 0.1);
		await gain;
		store.drive("bmw_f82", 1, 0.1);
		store.save();
		await store.settled();
		const { progress } = (await open(disk)).getState();
		expect(progress).toEqual({
			credits: 5,
			garage: [],
			cars: { bmw_f82: { ...NEW_CAR, distance: 601 }, mercedes_g63: { ...NEW_CAR, distance: 7 } },
			runs,
		});
	});

	it("mudança recusada não grava, e a mesma compra pode ser tentada depois", async () => {
		const disk = new MemoryStorage(createRecord(RICH));
		const write = vi.spyOn(disk, "write");
		const store = await open(disk);
		expect(await store.commit("compra:1", (progress) => progress)).toBe(false);
		expect(write).not.toHaveBeenCalled();
		expect(await store.commit("compra:1", (progress) => earn(progress, -500))).toBe(true);
	});

	it("parado, salvar não grava nada", async () => {
		const disk = new MemoryStorage(createRecord(RICH));
		const write = vi.spyOn(disk, "write");
		const store = await open(disk);
		store.drive("bmw_f82", 0, 60);
		store.save();
		await store.settled();
		expect(write).not.toHaveBeenCalled();
	});

	it("registro danificado volta à cópia; sem cópia, nada é sobrescrito até o jogador desistir dele", async () => {
		const recovered = await open(new MemoryStorage({ version: 1, progress: 3 }, createRecord(RICH)));
		expect(recovered.getState()).toEqual({ status: "recuperado", progress: RICH });

		const disk = new MemoryStorage({ version: 1, progress: 3 });
		const store = await open(disk);
		expect(store.getState().status).toBe("danificado");
		await store.commit("corrida:1", (progress) => earn(progress, 9));
		expect((await disk.read()).current).toEqual({ version: 1, progress: 3 });
		store.drive("bmw_f82", 20, 1);
		expect(await store.replaceDamaged()).toBe(true);
		expect(store.getState().status).toBe("salvo");
		const { progress } = (await open(disk)).getState();
		expect(progress).toMatchObject({ credits: 9, cars: { bmw_f82: { distance: 20 } } });
		expect(await store.replaceDamaged()).toBe(false);
	});

	it("o que um jogo mais novo gravou não é tocado", async () => {
		const newer = { version: 99, progress: { algo: 1 } };
		const disk = new MemoryStorage(newer, createRecord(RICH));
		const store = await open(disk);
		await store.commit("corrida:1", (progress) => earn(progress, 9));
		expect(store.getState().status).toBe("versao-nova");
		expect(await store.replaceDamaged()).toBe(false);
		expect((await disk.read()).current).toBe(newer);
	});

	it("gravação que falha não credita, e a distância entra na próxima", async () => {
		const disk = new MemoryStorage(createRecord(RICH));
		const store = await open(disk);
		vi.spyOn(disk, "write").mockRejectedValueOnce(new Error("cheio"));
		store.drive("bmw_f82", 50, 1);
		expect(await store.commit("corrida:1", (progress) => earn(progress, 9))).toBe(false);
		expect(store.getState().status).toBe("falhou");
		expect(store.getState().progress.credits).toBe(500);
		store.save();
		await store.settled();
		expect(store.getState().status).toBe("salvo");
		expect((await open(disk)).getState().progress).toEqual({
			credits: 500,
			garage: ["bmw_f82"],
			cars: { bmw_f82: { ...NEW_CAR, distance: 1050 } },
			runs,
		});
	});

	it("o passeio soma ao saldo e, se a gravação falhar, entra na próxima sem contar duas vezes", async () => {
		const disk = new MemoryStorage(createRecord(RICH));
		const store = await open(disk);
		expect(await store.earnDriving(200)).toBe(700);
		vi.spyOn(disk, "write").mockRejectedValueOnce(new Error("cheio"));
		expect(await store.earnDriving(200)).toBe(900);
		expect(store.getState().status).toBe("falhou");
		expect((await open(disk)).getState().progress.credits).toBe(700);
		store.save();
		await store.settled();
		expect((await open(disk)).getState().progress.credits).toBe(900);
	});

	it("com outra aba gravando, não grava; quando ela fecha, relê e assume", async () => {
		const disk = new MemoryStorage(createRecord(EMPTY_PROGRESS));
		let grant = () => {};
		const second = await open(disk, (onGranted) => {
			grant = onGranted;
			return Promise.resolve(false);
		});
		await second.commit("b", (progress) => earn(progress, 1));
		expect(second.getState().status).toBe("outra-aba");
		expect(await second.replaceDamaged()).toBe(false);
		await disk.write(createRecord(RICH));
		grant();
		await second.settled();
		expect(second.getState()).toEqual({ status: "salvo", progress: RICH });
	});

	it("sem armazenamento, funciona até a página fechar", async () => {
		const disk = new MemoryStorage();
		vi.spyOn(disk, "read").mockRejectedValue(new Error("bloqueado"));
		const store = await open(disk);
		expect(await store.commit("a", (progress) => earn(progress, 40))).toBe(true);
		expect(store.getState()).toEqual({
			status: "sem-armazenamento",
			progress: { credits: 40, garage: [], cars: {}, runs },
		});
	});
});
