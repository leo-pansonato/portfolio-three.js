/** Um trecho da via tem no máximo uma ladeira e, depois dela, uma ponte ou um túnel (linhas) */
export const SLOT_ROWS = 1024;
/** O que atravessa a via muda o relevo por inteiro até a primeira distância dela e acaba na segunda (m) */
export const ACROSS = [150, 600] as const;
