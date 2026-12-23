// Alınacaklar to the last box: an order prepared, written by hand, given and received in parts.
import { today } from "@handijitcom/date";
import type { PurchaseOrderDetail } from "@handijitcom/engine-restaurant";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import {
  choose,
  click,
  fill,
  openProgram,
  submit,
  tab,
} from "../support/screen";

const LIRA4 = 10_000;

const detail = (
  place: ReturnType<typeof larder>,
  order: string
): PurchaseOrderDetail => place.call("inventory.order.detail", { order });
const heading = (name: RegExp | string) =>
  screen.findByRole("heading", { name });
/** An action of the page, beside its title or under "Diğer işlemler". */
const act = async (name: string): Promise<void> => {
  const more = screen.queryByRole("button", { name: "Diğer işlemler" });
  if (more !== null) fireEvent.click(more);
  const role = screen.queryByRole("button", { name }) ? "button" : "menuitem";
  fireEvent.click(await screen.findByRole(role, { name }));
};

it("prepares an order from what ran low and receives it in two parts", async () => {
  const place = larder();
  place.at(`${today()}T12:00`);
  const supplier = place.save("party.contact", {
    kind: "supplier",
    name: "Hal Toptan",
  });
  const cola = place.material("Kutu kola", {
    unit: "adet",
    critical: 30 * KG,
    packs: [{ name: "Koli", factor: 24 * KG }],
  });
  place.receive(
    [{ material: cola.id, qty: KG, pack: "Koli", unitPrice: 480 * LIRA4 }],
    { supplier: supplier.id }
  );
  place.material("Süt", { unit: "lt", critical: 2 * KG, expires: true });
  await openProgram("Stok", { venue: place });
  await tab(/^Alınacaklar/);
  await click("Sipariş hazırla");
  await choose(/^Daha önce alınmayanların/, "Hal Toptan");
  await submit("Taslakları hazırla");
  await heading("Sipariş taslağı");
  const { id } = place.call<{ rows: { id: string }[] }>("inventory.orders", {})
    .rows[0] as { id: string };

  await act("Düzenle");
  await heading("Siparişi düzenle");
  await click("Düzenle: Kutu kola");
  await fill("Miktar", "3");
  await click("Satırı değiştir");
  await fill("Not", "Sabah gelsin");
  await click("Kaydet");
  await heading("Sipariş taslağı");
  expect(detail(place, id)).toMatchObject({
    note: "Sabah gelsin",
    lines: [{ qty: 3 * KG, unit: "Koli" }, { name: "Süt" }],
  });
  await click("Sipariş ver");
  await submit("Sipariş ver");
  await heading(/^Sipariş SIP/);

  await click("Mal geldi");
  await screen.findByText("Son kullanma tarihini yazın");
  await click("Düzenle: Kutu kola");
  await fill("Gelen miktar", "1");
  await click("Satırı değiştir");
  await click("Çıkar: Süt");
  await click("Kaydet");
  await heading("Mal kabul");
  fireEvent.click(await screen.findByText(/^SIP/));
  await screen.findByText("Bir kısmı geldi");
  await screen.findByText("Bu siparişten gelenler");
  await act("Kalanı bekleme");
  await submit("Kalanı bekleme");
  await screen.findByText("Kalanı beklenmiyor");
  await act("Kalanı yeniden bekle");
  await waitFor(() => expect(detail(place, id).status).toBe("partial"));
});

it("writes an order by hand, deletes a draft and cancels what was given", async () => {
  const place = larder();
  place.at(`${today()}T12:00`);
  place.save("party.contact", { kind: "supplier", name: "Kasap Rıza" });
  place.material("Kıyma");
  await openProgram("Stok", { venue: place });
  await tab(/^Siparişler/);
  const write = async (): Promise<void> => {
    fireEvent.click(
      (
        await screen.findAllByRole("button", { name: "Yeni sipariş" })
      )[0] as HTMLElement
    );
    await choose(/^Tedarikçi/, "Kasap Rıza");
    await choose(/^Malzeme/, "Kıyma");
    await fill("Miktar", "5");
    await fill(/^Birim fiyat/, "500");
    await click("Listeye ekle");
    await click("Kaydet");
    await heading("Sipariş taslağı");
  };
  await write();
  await act("Sil");
  await submit("Taslağı sil");
  await screen.findByText("Henüz sipariş yok.");
  await write();
  await click("Sipariş ver");
  await submit("Sipariş ver");
  await heading(/^Sipariş SIP/);
  await act("İptal et");
  await fill(/^Neden/, "Pahalı");
  await submit("Siparişi iptal et");
  await screen.findByText("Bu sipariş iptal edildi: Pahalı");
});
