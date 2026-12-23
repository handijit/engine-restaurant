import {
  createOperationJobs,
  engineProgramOptions,
} from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { RestaurantProgramDefinition } from "@handijitcom/engine-restaurant";
import {
  OUTPUT_NAMES,
  RESTAURANT_CHANNELS,
} from "@handijitcom/engine-restaurant";

import { createRestaurantExtension } from "./printing";

type RestaurantProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "extension" | "jobs" | "outputs">>;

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
  jobs: (data) =>
    createOperationJobs(
      data,
      [
        {
          channel: "reservations.calls.scan",
          label: "Teyit için aranacak rezervasyonlar",
          schedule: { kind: "every", minutes: 15 },
          module: "reservations",
        },
      ],
      program.modules
    ),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { RestaurantProgramOptions };
export { restaurantProgramOptions };
