/**
 * Compila os conjuntos de asfalto de `assets-src/ground` para `public/textures/ground`:
 *
 * - `<nome>_color.webp`: cor (sRGB);
 * - `<nome>_surface.webp`: normal (r, g; convenção OpenGL) e rugosidade (b), lineares.
 *
 * Uso: cd tools/assets && npm install && node build_ground.mjs
 */
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SETS = { asphalt_track: 2048, clean_asphalt: 1024 };

const output = path.join(ROOT, "public/textures/ground");
mkdirSync(output, { recursive: true });

await Promise.all(
	Object.entries(SETS).map(async ([name, size]) => {
		const source = (map) => sharp(path.join(ROOT, `assets-src/ground/${name}_${map}_2k.jpg`)).resize(size, size);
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
