import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { click, fill, openProgram } from "../support/screen";
import { shop } from "../support/shop";

const submit = async (): Promise<void> => {
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

it("adds a field of the place's own and fills it on a customer's card", async () => {
  const place = shop();
  const { id } = place.customer("Demir Ailesi");
  await openProgram("Müşteriler", { venue: place });
  fireEvent.click(await screen.findByRole("tab", { name: "Ek alanlar" }));
  await click(/alan ekle|yeni alan/i);
  await fill(/^(Etiket|Ad|Alan adı)/, "Sevdiği masa");
  // No paper and no file carries these answers, so neither is offered.
  const editor = within(await screen.findByRole("dialog"));
  expect(editor.queryByText(/Çıktılarda|dışa aktarımına/)).toBeNull();
  await submit();
  await screen.findByText("Sevdiği masa");

  fireEvent.click(await screen.findByRole("tab", { name: /^Müşteriler/ }));
  fireEvent.click(await screen.findByText("Demir Ailesi"));
  await click("Düzenle: Ek bilgiler");
  await fill(/^Sevdiği masa/, "Pencere kenarı");
  await submit();
  await screen.findByText("Pencere kenarı");
  expect(
    place.call<{ values: object }>("party.fields.of", { contact: id }).values
  ).toEqual({ sevdigi_masa: "Pencere kenarı" });
});
