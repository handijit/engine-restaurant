import {
  defineRestaurantProgram,
  OUTPUT_NAMES,
  RESTAURANT_CHANNELS,
} from "@handijitcom/engine-restaurant";
import { restaurantProgramOptions } from "@handijitcom/engine-restaurant/main";
import { exposeRestaurantProgramBridge } from "@handijitcom/engine-restaurant/preload";
import { contextBridge } from "electron";
import { expect, it } from "vitest";

const program = defineRestaurantProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

it("gives startProgram the page's channels, the guarded writes and the outputs' names", () => {
  const options = restaurantProgramOptions(program);
  expect(options.channels).toEqual(RESTAURANT_CHANNELS.all);
  expect(options.writeChannels).toEqual(
    expect.arrayContaining([...RESTAURANT_CHANNELS.writes])
  );
  expect(
    options.extension.handlers({ data: undefined, window: undefined } as never)
  ).toHaveProperty("hardware:receipt");
  expect(
    options.jobs({ request: undefined } as never).map(({ label }) => label)
  ).toEqual(["Teyit için aranacak rezervasyonlar"]);
  const { titleOf } = options.outputs(undefined as never);
  for (const [output, name] of Object.entries(OUTPUT_NAMES))
    expect(titleOf?.(output)).toBe(name);
  expect(titleOf?.("unknown")).toBeUndefined();
});

it("exposes one bridge, window.desktop", () => {
  exposeRestaurantProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
