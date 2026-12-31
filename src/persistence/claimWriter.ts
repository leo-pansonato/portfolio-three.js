/** Vez de gravar, uma aba por vez; dura até a aba fechar */
export type ClaimWriter = (onGranted: () => void) => Promise<boolean>;

const LOCK = "progresso";

/**
 * Pede a vez de gravar. Se outra aba já a tem, responde false e chama `onGranted` quando ela fechar.
 * Sem Web Locks (página sem HTTPS), considera que só há esta aba.
 */
export const claimWriter: ClaimWriter = (onGranted) => {
	const locks = navigator.locks as LockManager | undefined;
	if (!locks) return Promise.resolve(true);
	const hold = new Promise<never>(() => {});
	return new Promise((resolve) => {
		void locks.request(LOCK, { ifAvailable: true }, (lock) => {
			resolve(lock !== null);
			if (lock) return hold;
			void locks.request(LOCK, () => {
				onGranted();
				return hold;
			});
			return undefined;
		});
	});
};
