import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["test/**/*.test.ts"],
		environment: "node",
		// as simulações longas passam dos 5 s de fábrica com a máquina ocupada
		testTimeout: 20_000,
	},
});
