/** Símbolos da ISO 2575 centrados na origem, com cerca de 14 unidades de altura e o mesmo traço */
export const STABILITY_SYMBOL = (
	<path d="M-7.2 0v-3l1.2-.9 1.5-3.1q.4-.8 1.3-.8h6.4q.9 0 1.3.8l1.5 3.1 1.2.9v3H5V-1H-5V0zM-5-4H5M-3 2.2c-3.2 1.7 3.2 3.3 0 5M3 2.2c-3.2 1.7 3.2 3.3 0 5" />
);

export const ABS_SYMBOL = (
	<>
		<circle r="5.8" />
		<path d="M-7-5.400a9 9 0 0 0 0 10.800M7-5.400a9 9 0 0 1 0 10.8" />
		<text y="2.1" fontSize="6" fontWeight="700">
			ABS
		</text>
	</>
);

export const TRACTION_SYMBOL = (
	<text y="3.5" fontSize="10">
		TC
	</text>
);
