import { exposeProgramBridge } from "@handijitcom/app-kit/preload";

/**
 * The engine's main-side channels a page reaches. The names are written here, so the program
 * bundles only app-kit's small preload (a test holds them equal to the main entry's).
 */
const RESTAURANT_PRELOAD_CHANNELS = Object.freeze({
  invoke: Object.freeze({
    "hardware:printers": true,
    "hardware:slips": true,
    "hardware:receipt": true,
    "hardware:drawer": true,
    "hardware:kitchen-window": true,
  } as const),
});

/** The preload of a program on the engine: `window.desktop` with the program's channels. */
const exposeRestaurantProgramBridge = (): void => {
  exposeProgramBridge(RESTAURANT_PRELOAD_CHANNELS);
};

export { exposeRestaurantProgramBridge, RESTAURANT_PRELOAD_CHANNELS };
