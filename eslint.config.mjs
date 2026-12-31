import js from "@eslint/js";
import tseslint from "typescript-eslint";

/** Só o adaptador (`src/physics`) fala com o motor de física */
const RAPIER = {
	group: ["@dimforge/*"],
	message: "Só src/physics importa o Rapier; use o contrato PhysicsWorld.",
};

/** Do Three, o núcleo só usa a matemática, que funciona sem tela: nada de cena, malha, material ou renderizador */
const THREE_OUTSIDE_CORE = "/^(?!(Vector[234]|Quaternion|Matrix[34]|Euler|MathUtils)$)/";

export default tseslint.config(
	{
		ignores: ["dist/", "node_modules/", ".agents/", ".claude/", "public/", "assets-src/", "test/baselines/"],
	},
	js.configs.recommended,
	{
		files: ["**/*.{ts,tsx}"],
		extends: [tseslint.configs.recommended],
		languageOptions: {
			parserOptions: {
				projectService: {
					allowDefaultProject: ["vite-env.d.ts", "vite.config.ts", "vitest.config.ts"],
				},
				tsconfigRootDir: import.meta.dirname,
			},
		},
		rules: {
			"@typescript-eslint/no-unused-vars": "off",
			"@typescript-eslint/no-explicit-any": "warn",
			"@typescript-eslint/no-floating-promises": "error",
			"@typescript-eslint/no-misused-promises": "error",
			"@typescript-eslint/await-thenable": "error",
		},
	},
	{
		files: ["src/**/*.{ts,tsx}"],
		ignores: ["src/physics/**"],
		rules: { "no-restricted-imports": ["error", { patterns: [RAPIER] }] },
	},
	{
		// núcleo: roda no navegador e em Node, com o mesmo resultado (docs/planejamento-jogo/02, "Limites")
		files: ["src/{core,data,game,vehicle,world}/**/*.ts", "src/physics/PhysicsWorld.ts"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						RAPIER,
						{
							regex: "/(app|audio|camera|components|diagnostics|loaders|managers|opening|persistence|render|settings|ui)/",
							message: "O núcleo da simulação não depende da apresentação.",
						},
						{
							// o contrato dos comandos do jogador é só um tipo
							regex: "/input/(?!InputFrame$)",
							message: "Do input, o núcleo só conhece o contrato InputFrame.",
						},
						{ group: ["three/*", "react", "react-dom", "react/*"], message: "O núcleo roda sem tela." },
					],
				},
			],
			"no-restricted-globals": [
				"error",
				...["document", "window", "navigator", "localStorage", "requestAnimationFrame", "performance", "Date"],
			],
			"no-restricted-properties": [
				"error",
				{ object: "Math", property: "random", message: "O núcleo precisa repetir o mesmo resultado." },
				...[
					"sin",
					"cos",
					"tan",
					"asin",
					"acos",
					"atan",
					"atan2",
					"sinh",
					"cosh",
					"tanh",
					"exp",
					"log",
					"log2",
					"log10",
				]
					.concat("pow", "hypot", "cbrt")
					.map((property) => ({
						object: "Math",
						property,
						message: "Varia entre navegadores; use src/core/math.",
					})),
			],
			"no-restricted-syntax": [
				"error",
				{
					selector: `:matches(MemberExpression[object.name="THREE"][property.name=${THREE_OUTSIDE_CORE}], TSQualifiedName[left.name="THREE"][right.name=${THREE_OUTSIDE_CORE}])`,
					message: "Do Three, o núcleo só usa a matemática.",
				},
				{
					selector: 'BinaryExpression[operator="**"]',
					message: "Varia entre navegadores; use pow de src/core/math.",
				},
			],
		},
	},
	{
		files: ["test/**/*.ts"],
		rules: {
			"@typescript-eslint/no-explicit-any": "off",
		},
	},
	{
		files: ["tools/**/*.mjs"],
		languageOptions: {
			globals: {
				console: "readonly",
				process: "readonly",
				URL: "readonly",
				SharedArrayBuffer: "readonly",
				Atomics: "readonly",
			},
		},
	},
	{
		rules: {
			"prefer-const": "error",
			eqeqeq: ["error", "always"],
		},
	},
);
