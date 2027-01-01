/**
 * Compila os pisos fotografados para `public/textures/ground`: os asfaltos de `assets-src/ground` e, com a pasta dos itens
 * baixados, os solos das paisagens:
 *
 * - `<nome>_color.webp`: cor (sRGB);
 * - `<nome>_surface.webp`: normal (r, g; convenção OpenGL) e rugosidade (b), lineares.
 *
 * Uso: cd tools/assets && npm install && node build_ground.mjs [pasta com os itens baixados]
 */
import { existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SETS = { asphalt_track: 2048, clean_asphalt: 1024 };
const SOILS = { leafy_grass: 2048, sandy_gravel_02: 2048, forrest_ground_01: 2048, concrete_wall_008: 1024 };
const downloads = process.argv[2];
const sets = [
	...Object.entries(SETS).map(([name, size]) => [name, size, path.join(ROOT, "assets-src/ground")]),
	...Object.entries(downloads ? SOILS : {}).map(([name, size]) => [name, size, path.join(downloads, name)]),
];

/** Os itens baixados trazem as imagens soltas ou em `textures` */
function findImage(folder, file) {
	const direct = path.join(folder, file);
	return existsSync(direct) ? direct : path.join(folder, "textures", file);
}

const output = path.join(ROOT, "public/textures/ground");
mkdirSync(output, { recursive: true });

await Promise.all(
	sets.map(async ([name, size, folder]) => {
		const source = (map) => sharp(findImage(folder, `${name}_${map}_2k.jpg`)).resize(size, size);
		const raw = (map) => source(map).removeAlpha().raw().toBuffer();
		const [normal, arm] = await Promise.all([raw("nor_gl"), raw("arm")]);
		for (let i = 0; i < normal.length; i += 3) normal[i + 2] = arm[i + 1];

		const color = path.join(output, `${name}_color.webp`);
		const surface = path.join(output, `${name}_surface.webp`);
		const options = { effort: 6, smartSubsample: true };
		await source("diff")
			.webp({ ...options, quality: 82 })
			.toFile(color);
		await sharp(normal, { raw: { width: size, height: size, channels: 3 } })
			.webp({ ...options, quality: 86 })
			.toFile(surface);
		console.log(
			`${name}: ${size} px, ${(statSync(color).size / 1e6).toFixed(2)} + ${(statSync(surface).size / 1e6).toFixed(2)} MB`,
		);
	}),
);
