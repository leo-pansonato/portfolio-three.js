import js from "@eslint/js";
import tseslint from "typescript-eslint";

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
