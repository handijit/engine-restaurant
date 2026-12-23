import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { RestaurantProgramDefinition } from "@handijitcom/engine-restaurant";
import {
  OUTPUT_NAMES,
  RESTAURANT_CHANNELS,
} from "@handijitcom/engine-restaurant";

import { createRestaurantExtension } from "./printing";

type RestaurantProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "extension" | "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the printing and the outputs' names.
 */
const restaurantProgramOptions = (
  program: RestaurantProgramDefinition
): RestaurantProgramOptions => ({
  ...engineProgramOptions({
    channels: RESTAURANT_CHANNELS,
    modules: program.modules,
  }),
  extension: createRestaurantExtension(),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { RestaurantProgramOptions };
export { restaurantProgramOptions };
