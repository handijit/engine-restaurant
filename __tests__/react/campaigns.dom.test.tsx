import type { StampCard } from "@handijitcom/engine-restaurant";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import { click, fill, openProgram } from "../support/screen";
import { TL } from "../support/shop";

const inDialog = async () => within(await screen.findByRole("dialog"));
const submit = async (name: string): Promise<void> => {
  fireEvent.click(await (await inDialog()).findByRole("button", { name }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
const choose = async (box: string | RegExp, option: string | RegExp) => {
  fireEvent.click(await screen.findByRole("combobox", { name: box }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const tab = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("tab", { name }));
};

it("makes a campaign, sells with it and closes it", async () => {
  const place = larder();
  place.product("Pide", 200 * TL);
  await openProgram("Kampanyalar", { venue: place });
  expect(screen.queryByRole("tab")).toBeNull();
  await click("Yeni kampanya");
  await fill(/^Ad/, "Öğle indirimi");
  await fill(/^İndirim oranı/, "10");
  await submit("Kaydet");
  await screen.findByRole("heading", { name: "Öğle indirimi" });
  await screen.findByText("Alkollü içecek dışında hepsi");
  // It gives nothing before its days and hours are looked at.
  await screen.findByText("Kampanya kapalı");
  await click("Kampanyayı aç");
  await screen.findByRole("button", { name: "Kampanyayı kapat" });
  fireEvent.click(screen.getByRole("link", { name: "Satış" }));
  await click(/^Pide/);
  await screen.findByText("Öğle indirimi");
  await click("İşlemler: Pide");
  // The campaign is not taken off by hand.
  await screen.findByRole("menuitem", { name: "İndirim yap" });
  const [order] = place.call<{ total: number }[]>("orders.active");
  expect(order?.total).toBe(180 * TL);
  fireEvent.click(screen.getByRole("link", { name: "Kampanyalar" }));
  fireEvent.click(await screen.findByText("Öğle indirimi"));
  await click("Düzenle: Ne zaman");
  await choose(/^Günler/, "Hafta içi");
  await submit("Kaydet");
  await screen.findByText("Hafta içi");
  await click("Kampanyayı kapat");
  await screen.findByRole("button", { name: "Kampanyayı aç" });
  await click("Sil");
  await submit("Kampanyayı sil");
  await screen.findByText("Henüz kampanya yok.");
});

it("fills a guest's card, and gives the gift of a full one (A3)", async () => {
  const place = larder({ kind: "cafe" });
  const coffee = place.product("Filtre kahve", 0, {
    has_portions: true,
    portions: [
      { name: "Küçük", price: 90 * TL },
      { name: "Büyük", price: 120 * TL },
    ],
  });
  const cake = place.product("Kek", 70 * TL);
  const guest = place.customer("Ece Kaya");
  await openProgram("Kampanyalar", { venue: place });
  await tab("Damga kartları");
  await screen.findByRole("button", { name: "Yeni damga kartı" });
  const rule = place.save("loyalty.rule", {
    name: "Kahve kartı",
    groups: [place.group()],
    stamps: 9,
    reward: coffee.id,
  });
  const open = { kind: "counter", contactId: guest.id };
  place.pay(place.order({ product: coffee.id, qty: 9 * KG }, null, open));
  const { id } = place.order({ product: cake.id });
  const card = () =>
    place.call<{ cards: StampCard[] }>("loyalty.cards", { contact: guest.id })
      .cards[0];
  expect(card()).toMatchObject({ rule: rule.id, stamps: 9 });

  fireEvent.click(screen.getByRole("link", { name: "Satış" }));
  fireEvent.click(await screen.findByRole("radio", { name: /70,00/ }));
  fireEvent.click(
    await screen.findByRole("combobox", { name: "Damga kartı için müşteri" })
  );
  fireEvent.click(await screen.findByRole("option", { name: "Ece Kaya" }));
  await screen.findByText("Kahve kartı: 9 / 9 damga");
  await click("Ödülü ekle: Filtre kahve");
  expect((await inDialog()).queryByLabelText("Adet")).toBeNull();
  await submit("Ekle");
  await screen.findByText("Kahve kartı: 0 / 9 damga");
  expect(place.call("orders.get", { order: id })).toMatchObject({
    due: 70 * TL,
  });
  place.pay(place.call("orders.get", { order: id }));

  fireEvent.click(screen.getByRole("link", { name: "Kampanyalar" }));
  await tab("Damgası olanlar");
  fireEvent.click(await screen.findByText("Ece Kaya"));
  await screen.findByText("Ödül kullanıldı");
  await screen.findByText("1 / 9 damga");
});
