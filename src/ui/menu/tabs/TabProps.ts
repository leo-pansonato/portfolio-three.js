import type { GameSettings } from "../../../settings/settings";
import type SettingsStore from "../../../settings/SettingsStore";

export interface TabProps {
	settings: SettingsStore;
	/** Escolhas em vigor */
	state: GameSettings;
}
