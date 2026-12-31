/**
 * Funções transcendentes com o mesmo resultado em qualquer navegador e em Node. O padrão da linguagem deixa `Math.sin`,
 * `Math.exp` e parentes a critério de cada motor; aqui só há `+ − × ÷`, `Math.sqrt` e comparações, que são exatos ou
 * arredondados do mesmo jeito em todos. Coeficientes e reduções da fdlibm (Sun Microsystems, uso livre). Erro medido em
 * `test/core/math.test.ts`. Ângulos em rad.
 */

const HALF_PI = Math.PI / 2;
/** π/2 em três partes: os produtos por inteiros de até 20 bits são exatos nas duas primeiras */
const HALF_PI_1 = 1.57079632673412561417;
const HALF_PI_2 = 6.0771005063039659766e-11;
const HALF_PI_3 = 2.02226624879595063154e-21;
/** Acima disto (rad) a redução perderia precisão: antes, tira voltas inteiras */
const REDUCTION_LIMIT = 1e6;

/** Resto da divisão por π/2, em duas partes: `rest` + `restLow`, no primeiro octante */
let rest = 0;
let restLow = 0;

/** Reduz `x` ao primeiro octante e devolve o quadrante (0–3) */
function reduce(x: number): number {
	if (Math.abs(x) > REDUCTION_LIMIT) x %= 2 * Math.PI;
	const turns = Math.floor(x / HALF_PI + 0.5);
	const first = x - turns * HALF_PI_1;
	const second = first - turns * HALF_PI_2;
	const correction = turns * HALF_PI_3 - (first - second - turns * HALF_PI_2);
	rest = second - correction;
	restLow = second - rest - correction;
	return turns & 3;
}

/** Seno de `x + low` para |x| ≤ π/4 */
function sinKernel(x: number, low: number): number {
	const z = x * x;
	const v = z * x;
	const r =
		8.33333333332248946124e-3 +
		z *
			(-1.98412698298579493134e-4 +
				z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)));
	return x - (z * (0.5 * low - v * r) - low - v * -1.66666666666666324348e-1);
}

/** Cosseno de `x + low` para |x| ≤ π/4 */
function cosKernel(x: number, low: number): number {
	const z = x * x;
	const r =
		z *
		(4.16666666666666019037e-2 +
			z *
				(-1.38888888888741095749e-3 +
					z *
						(2.48015872894767294178e-5 +
							z *
								(-2.75573143513906633035e-7 +
									z * (2.0875723212981748279e-9 + z * -1.13596475577881948265e-11)))));
	const half = 0.5 * z;
	const w = 1 - half;
	return w + (1 - w - half + (z * r - x * low));
}

export function sin(x: number): number {
	const quadrant = reduce(x);
	const value = quadrant & 1 ? cosKernel(rest, restLow) : sinKernel(rest, restLow);
	return quadrant & 2 ? -value : value;
}

export function cos(x: number): number {
	const quadrant = reduce(x);
	const value = quadrant & 1 ? sinKernel(rest, restLow) : cosKernel(rest, restLow);
	return quadrant === 1 || quadrant === 2 ? -value : value;
}

export function tan(x: number): number {
	const quadrant = reduce(x);
	const s = sinKernel(rest, restLow);
	const c = cosKernel(rest, restLow);
	return quadrant & 1 ? -c / s : s / c;
}

export function atan(x: number): number {
	const size = Math.abs(x);
	if (size >= 1e17) return x < 0 ? -HALF_PI : HALF_PI;
	// aproxima do zero pela diferença a um ângulo conhecido, em duas partes: alta e baixa
	let t = size;
	let high = 0;
	let low = 0;
	if (size >= 2.4375) {
		t = -1 / size;
		high = 1.570796326794896558;
		low = 6.12323399573676603587e-17;
	} else if (size >= 1.1875) {
		t = (size - 1.5) / (1 + 1.5 * size);
		high = 9.82793723247329054082e-1;
		low = 1.39033110312309984516e-17;
	} else if (size >= 0.6875) {
		t = (size - 1) / (size + 1);
		high = 7.85398163397448278999e-1;
		low = 3.06161699786838301793e-17;
	} else if (size >= 0.4375) {
		t = (2 * size - 1) / (2 + size);
		high = 4.63647609000806093515e-1;
		low = 2.26987774529616870924e-17;
	}
	const z = t * t;
	const w = z * z;
	const odd =
		z *
		(3.33333333333329318027e-1 +
			w *
				(1.42857142725034663711e-1 +
					w *
						(9.09088713343650656196e-2 +
							w *
								(6.66107313738753120669e-2 +
									w * (4.97687799461593236017e-2 + w * 1.62858201153657823623e-2)))));
	const even =
		w *
		(-1.99999999998764832476e-1 +
			w *
				(-1.1111110405462355788e-1 +
					w *
						(-7.69187620504482999495e-2 +
							w * (-5.83357013379057348645e-2 + w * -3.6531572744216915527e-2))));
	const angle = high - (t * (odd + even) - low - t);
	return x < 0 ? -angle : angle;
}

/** Ângulo do vetor (x, y), em (−π, π] */
export function atan2(y: number, x: number): number {
	if (x > 0) return atan(y / x);
	if (x < 0) return y < 0 ? atan(y / x) - Math.PI : atan(y / x) + Math.PI;
	return y > 0 ? HALF_PI : y < 0 ? -HALF_PI : 0;
}

export function exp(x: number): number {
	if (x > 709.782712893384) return Infinity;
	if (x < -745.1332191019411) return 0;
	const k = Math.floor(x * 1.442695040888963387 + 0.5);
	const high = x - k * 6.9314718036912381649e-1;
	const low = k * 1.90821492927058770002e-10;
	const r = high - low;
	const z = r * r;
	const c =
		r -
		z *
			(1.66666666666666019037e-1 +
				z *
					(-2.77777777770155933842e-3 +
						z *
							(6.61375632143793436117e-5 +
								z * (-1.6533902205465251539e-6 + z * 4.13813679705723846039e-8))));
	let value = 1 - (low - (r * c) / (2 - c) - high);
	// potência de dois por passos exatos; na simulação k fica perto de zero
	for (let i = k; i > 0; i--) value *= 2;
	for (let i = k; i < 0; i++) value *= 0.5;
	return value;
}

/** Logaritmo natural */
export function log(x: number): number {
	if (!(x > 0)) return x === 0 ? -Infinity : NaN;
	if (x === Infinity) return x;
	// x = m · 2^k, com m entre √2/2 e √2
	let m = x;
	let k = 0;
	for (; m > Math.SQRT2; k++) m *= 0.5;
	for (; m < Math.SQRT1_2; k--) m *= 2;
	const f = m - 1;
	const s = f / (2 + f);
	const z = s * s;
	const w = z * z;
	const even = w * (3.999999999940941908e-1 + w * (2.222219843214978396e-1 + w * 1.531383769920937332e-1));
	const odd =
		z *
		(6.66666666666673513e-1 +
			w * (2.857142874366239149e-1 + w * (1.818357216161805012e-1 + w * 1.479819860511658591e-1)));
	const half = 0.5 * f * f;
	return k * 6.9314718036912381649e-1 - (half - (s * (half + even + odd) + k * 1.90821492927058770002e-10) - f);
}

/** `base` elevado a `exponent`, para base positiva */
export function pow(base: number, exponent: number): number {
	return base === 0 ? (exponent === 0 ? 1 : 0) : exp(exponent * log(base));
}

/** Comprimento de um vetor, para grandezas físicas (sem proteção contra estouro) */
export function hypot(x: number, y: number, z = 0): number {
	return Math.sqrt(x * x + y * y + z * z);
}
