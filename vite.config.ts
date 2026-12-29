import { defineConfig, Plugin } from "vite";

/** O CSS do bundle vai para o fim do body: no head, ele (e as fontes que importa) segura o primeiro quadro */
function cssAfterFirstPaint(): Plugin {
	return {
		name: "css-after-first-paint",
		enforce: "post",
		transformIndexHtml: {
			order: "post",
			handler(html) {
				const links = html.match(/[ \t]*<link rel="stylesheet"[^>]*>\n?/g) ?? [];
				return links.reduce((page, link) => page.replace(link, "").replace("</body>", `${link}</body>`), html);
			},
		},
	};
}

export default defineConfig({
	base: "./",
	plugins: [cssAfterFirstPaint()],
});
