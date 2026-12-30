import { today } from "@handijitcom/date";
import type { GoodsRowView } from "@handijitcom/engine-restaurant";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { KG, larder } from "../support/larder";
import {
  choose,
  click,
  fill,
  openProgram,
  submit,
  tab,
  takeBack,
  type,
} from "../support/screen";
import { TL } from "../support/shop";

const chip = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("radio", { name }));
};

it("adds a material, takes a delivery of it, sends a part back and takes it all back", async () => {
  const place = larder();
  place.at(`${today()}T12:00`);
  place.save("party.contact", { name: "Mandıra", kind: "supplier" });
  await openProgram("Stok", { venue: place });
  await click("Yeni malzeme");
  await fill(/^Ad/, "Süt");
  await submit("Kaydet");
  await screen.findByRole("heading", { name: "Süt" });
  const [milk] = place.rows("inventory.material") as [{ id: string }];
  place.save(
    "inventory.material",
    { packs: [{ name: "Bidon", factor: 10 * KG }], critical: 5 * KG },
    milk as never
  );

  fireEvent.click(screen.getByRole("link", { name: "Stok" }));
  await tab(/^Mal kabul/);
  await click("Yeni mal kabul");
  await choose(/^Tedarikçi/, "Mandıra");
  await fill(/^Belge no/, "M-7");
  await choose(/^Malzeme/, "Süt");
  await fill(/^Gelen miktar/, "2");
  expect(
    (await screen.findByRole("button", { name: "Listeye ekle" })).ariaDisabled
  ).toBe("true");
  await fill(/^Birim fiyat/, "300");
  await click("Listeye ekle");
  await screen.findByText("2 Bidon");
  // The card's rate, and what the supplier's own paper says of its VAT.
  await screen.findByText("606,00 TL");
  await type(/^KDV.*6,00/, "6,05");
  await screen.findByText("606,05 TL");
  // Over a lira apart it is asked before it stands; a changed line takes the correction with it.
  await type(/^KDV.*6,05/, "60");
  await screen.findByTestId("vat-doubt");
  await click("Vazgeç");
  await type(/^Miktar.*2 Bidon/, "3");
  await screen.findByText("909,00 TL");
  await click("Çıkar: Süt");
  await screen.findByText("Henüz malzeme eklenmedi.");
  await choose(/^Malzeme/, "Süt");
  await choose(/^Birim(?! f)/, "kg");
  await fill(/^Gelen miktar/, "20");
  await fill(/^Birim fiyat/, "30");
  await click("Listeye ekle");
  await click("Kaydet");
  await screen.findByRole("heading", { name: "Mal kabul M-7" });
  await screen.findByText("Tedarikçinin hesabına yazıldı");
  expect(place.stock(milk as never)).toBe(20);

  await click("Tedarikçiye iade et");
  await fill("İade: Süt", "5");
  await submit("İade et");
  await screen.findByRole("heading", { name: /^Tedarikçiye iade/ });
  await click("Mal kabulü aç");
  await screen.findByText("Bu mal kabulden iadeler");
  await click("Geri al");
  await fill(/^Neden/, "Yanlış girildi");
  const ask = within(await screen.findByRole("dialog"));
  fireEvent.click(ask.getByRole("button", { name: "Geri al" }));
  await ask.findByText(/önce iadeyi geri alın/);
  const [back] = place.call<{ rows: GoodsRowView[] }>("inventory.goods", {})
    .rows as [GoodsRowView];
  expect(back.kind).toBe("return");
  place.call("inventory.goods.reverse", { goods: back.id, reason: "Yanlış" });
  await submit("Geri al");
  await screen.findByText("Bu kayıt geri alındı: Yanlış girildi");
  expect(place.stock(milk as never)).toBe(0);
});

it("throws away what is out of date, puts the stock right and takes that back", async () => {
  const place = larder();
  const milk = place.material("Süt", {
    unit: "lt",
    expires: true,
    critical: 9 * KG,
  });
  place.receive([
    { material: milk.id, qty: 2 * KG, expiresOn: "2026-12-20" },
    { material: milk.id, qty: 3 * KG, expiresOn: "2026-12-30" },
  ]);
  await openProgram("Stok", { venue: place });
  await screen.findByText("1 malzemenin son kullanma tarihi geçti.");
  await click("Süz");
  fireEvent.click(await screen.findByRole("button", { name: "Yeterli" }));
  await submit("Uygula");
  await click("Süzgeci temizle");
  fireEvent.click(await screen.findByText("Süt"));
  await screen.findByText("Tarihi geçti");
  await click("Fire yaz");
  await fill(/^Miktar/, "2");
  await chip("Bozuldu");
  await submit("Fireyi yaz");
  await waitFor(() => expect(place.stock(milk)).toBe(3));
  await click("Stok düzelt");
  await fill(/^Eldeki miktar/, "2,5");
  await submit("Düzelt");
  await waitFor(() => expect(place.stock(milk)).toBe(2.5));
  await tab("Hareketler");
  await screen.findByText("−0,5 lt");
  await click("Geri al: Stok düzeltme");
  await waitFor(() => expect(place.stock(milk)).toBe(3));
  await click("Sil");
  await submit("Malzemeyi sil");
});

it("counts what is on the shelf and says what is to be bought", async () => {
  const place = larder();
  const rice = place.material("Pirinç", {
    critical: 5 * KG,
    purchase_price: 60 * KG,
  });
  place.material("Bulgur");
  place.call("inventory.adjust", { material: rice.id, stock: 10 * KG });
  await openProgram("Stok", { venue: place });
  await tab(/^Sayım/);
  await click("Sayım başlat");
  await screen.findByText("0 / 2 malzeme sayıldı");
  fireEvent.change(
    await screen.findByRole("textbox", { name: "Malzeme ara" }),
    {
      target: { value: "pir" },
    }
  );
  await waitFor(() => expect(screen.queryByText("Bulgur")).toBeNull());
  const grid = screen.getByRole("grid", { name: "Sayılan malzemeler" });
  const [, row] = within(grid).getAllByRole("row") as [
    HTMLElement,
    HTMLElement,
  ];
  const cell = within(row).getAllByRole("gridcell")[1] as HTMLElement;
  fireEvent.mouseDown(cell);
  fireEvent.click(cell);
  fireEvent.doubleClick(cell);
  const editor = await within(grid).findByRole("textbox");
  fireEvent.change(editor, { target: { value: "4" } });
  fireEvent.keyDown(editor, { key: "Enter" });
  await screen.findByText("1 / 2 malzeme sayıldı");
  await within(grid).findByText(/360,00.*eksik/);
  // What cannot be read as a quantity holds the count until it is put right.
  const type = async (value: string): Promise<void> => {
    const at = within(
      within(grid).getAllByRole("row")[1] as HTMLElement
    ).getAllByRole("gridcell")[1] as HTMLElement;
    fireEvent.mouseDown(at);
    fireEvent.doubleClick(at);
    const box = await within(grid).findByRole("textbox");
    fireEvent.change(box, { target: { value } });
    fireEvent.keyDown(box, { key: "Enter" });
  };
  await type("dört");
  await click("Sayımı tamamla");
  await screen.findByText("Önce kırmızı görünen miktarı düzeltin.");
  expect(screen.queryByRole("dialog")).toBeNull();
  await type("4");
  await waitFor(() =>
    expect(grid.querySelector("[aria-invalid=true]")).toBeNull()
  );
  await click("Sayımı tamamla");
  // The money it changes is said before it is written.
  await within(await screen.findByRole("dialog")).findByText(
    /Stok değerinde.*360,00.*eksik yazılacak/
  );
  await submit("Sayımı tamamla");
  await screen.findByText("Tamamlandı");
  expect(place.stock(rice)).toBe(4);
  await click("Sayımlar");
  await tab(/^Alınacaklar/);
  await screen.findByText("Pirinç");
  await screen.findByText("5 kg");
  await tab(/^Sayım/);
  fireEvent.click(await screen.findByText("Tamamlandı"));
  await click("Sayımı geri al");
  await submit("Sayımı geri al");
  await screen.findByText("Geri alındı");
  expect(place.stock(rice)).toBe(10);
  await click("Sayımlar");
  await click("Sayım başlat");
  await click("Sayımdan vazgeç");
  await submit("Vazgeç ve kapat");
  await screen.findByText("Vazgeçildi");
});

it("asks which depot is counted, though they are still being read", async () => {
  const place = larder();
  place.material("Bulgur");
  place.save("inventory.warehouse", { name: "Soğuk oda" });
  let isHeld = true;
  let letGo = (): void => undefined;
  await openProgram("Stok", {
    venue: place,
    until: (channel) =>
      isHeld && channel === "inventory.warehouse:list"
        ? new Promise((resolve) => {
            letGo = resolve;
          })
        : undefined,
  });
  await tab(/^Sayım/);
  await click("Sayım başlat");
  const dialog = within(await screen.findByRole("dialog"));
  isHeld = false;
  letGo();
  await dialog.findByRole("combobox", { name: /^Sayılacak depo/ });
  await choose(/^Sayılacak depo/, "Soğuk oda");
  await submit("Sayımı başlat");
  await screen.findByRole("heading", { name: /^Soğuk oda/ });
});

it("starts a count with Ctrl+N, though the button is not called new", async () => {
  const place = larder();
  place.material("Bulgur");
  await openProgram("Stok", { venue: place });
  await tab(/^Sayım/);
  await screen.findByRole("button", { name: "Sayım başlat" });
  fireEvent.keyDown(document.body, { key: "n", code: "KeyN", ctrlKey: true });
  await screen.findByText("0 / 1 malzeme sayıldı");
});

it("writes a dish's recipe and its options' materials, and shows what it costs", async () => {
  const place = larder();
  const milk = place.material("Süt", {
    unit: "lt",
    purchase_price: 40 * KG,
  });
  place.material("Yulaf sütü", { unit: "lt" });
  const options = place.save("catalog.option-group", {
    name: "Süt seçimi",
    options: [
      { name: "Yulaf sütü", effect: "choose" },
      { name: "Sütsüz", effect: "remove" },
    ],
  });
  place.product("Su", 20 * TL);
  const latte = place.product("Latte", 0, {
    has_portions: true,
    portions: [
      { name: "Küçük", price: 100 * TL },
      { name: "Büyük", price: 130 * TL, factor: 15_000 },
    ],
    option_groups: [options.id],
  });
  await openProgram("Menü", { venue: place });
  await tab("Reçeteler");
  await chip("Reçetesi yok");
  fireEvent.click(await screen.findByText("Latte"));
  await click("Reçete yaz");
  await choose(/^Malzeme ekle/, "Süt");
  await fill("Miktar: Süt", "200");
  await fill("Fire oranı: Süt", "10");
  await submit("Kaydet");
  await screen.findByText("200 ml");
  await screen.findAllByText("8,80 TL");
  expect(place.dish(latte).recipes[0]?.lines).toMatchObject([
    { material: milk.id, qty: 2_000, waste: 1_000 },
  ]);
  await click("Porsiyona ayrı reçete yaz");
  await choose(/^Malzeme ekle/, "Süt");
  await fill("Miktar: Süt", "350");
  await submit("Kaydet");
  await click("Sil: Reçete · Küçük");
  await takeBack("Reçete silindi.");
  await screen.findByRole("button", { name: "Sil: Reçete · Küçük" });
  await click("Düzenle: Reçete");
  await fill("Miktar: Süt", "220");
  await submit("Kaydet");
  await screen.findByText("220 ml");

  fireEvent.click(screen.getByRole("link", { name: "Menü" }));
  await tab("Seçenekler");
  await click("Malzemeleri: Süt seçimi");
  await choose(/^Malzeme ekle/, "Yulaf sütü");
  await fill("Miktar: Yulaf sütü", "200");
  await choose(/^Malzeme ekle/, "Süt");
  await fill("Miktar: Süt", "-220");
  await submit("Kaydet");
  expect(place.call("recipes.options", { group: options.id })).toMatchObject([
    { lines: [{ qty: 2_000 }, { qty: -2_200 }] },
    {},
  ]);

  await tab("Reçeteler");
  await fill("Ürün ara", "su");
  fireEvent.click(await screen.findByText("Su"));
  await click("Olduğu gibi satılıyor, stoktan say");
  await screen.findByText("1 adet");
});

it("keeps a material in two depots, carries it over and counts one of them", async () => {
  const place = larder();
  place.at(`${today()}T12:00`);
  const flour = place.material("Un");
  await openProgram("Stok", { venue: place });
  await tab(/^Depolar/);
  await screen.findByText("Ana depo");
  await click("Yeni depo");
  await fill(/^Ad/, "Bodrum");
  await submit("Kaydet");
  await screen.findByText("Bodrum");

  await tab(/^Mal kabul/);
  await click("Yeni mal kabul");
  await choose(/^Malzeme/, "Un");
  await fill(/^Gelen miktar/, "10");
  await fill(/^Birim fiyat/, "20");
  await click("Listeye ekle");
  await choose(/^Konulacağı yer/, "Depo");
  await click("Kaydet");
  await screen.findByRole("heading", { name: "Mal kabul" });
  await click("Un");
  await screen.findByRole("heading", { name: "Un" });
  await click("Depolar arası aktar");
  await fill(/^Miktar/, "4");
  await submit("Aktar");
  const places = () =>
    place.detail(flour).places.map(({ name, qty }) => [name, qty / KG]);
  await waitFor(() =>
    expect(places()).toEqual([
      ["Depo", 6],
      ["Bodrum", 4],
    ])
  );
  await click("Stok düzelt");
  await choose(/^Hangi depoda/, /^Bodrum/);
  await fill(/^Eldeki miktar/, "3");
  await submit("Düzelt");
  await tab("Hareketler");
  await screen.findAllByText(/^Bodrum/);

  fireEvent.click(screen.getByRole("link", { name: "Stok" }));
  await tab(/^Sayım/);
  await click("Sayım başlat");
  await choose(/^Sayılacak depo/, "Bodrum");
  await submit("Sayımı başlat");
  await screen.findByRole("heading", { name: /^Bodrum, / });
  await screen.findByText("0 / 1 malzeme sayıldı");
});

it("offers no clearing once every filter was taken back by hand", async () => {
  const place = larder();
  await openProgram("Stok", { venue: place });
  await screen.findByText("Henüz malzeme yok.");
  await click("Süz");
  fireEvent.click(await screen.findByRole("button", { name: "Yeterli" }));
  await submit("Uygula");
  await screen.findByRole("button", { name: "Süzgeci temizle" });
  await click("Süz");
  fireEvent.click(await screen.findByRole("button", { name: "Yeterli" }));
  await submit("Uygula");
  await screen.findByText("Henüz malzeme yok.");
  expect(screen.queryByRole("button", { name: "Süzgeci temizle" })).toBeNull();

  fireEvent.click(screen.getByRole("link", { name: "Kasa" }));
  await tab(/^Kasa hareketleri/);
  await screen.findByText("Henüz kasa hareketi yok.");
  await choose("Dönem", "Geçen ay");
  await screen.findByRole("button", { name: "Süzgeci temizle" });
  await click("Tümünü göster");
  await screen.findByText("Henüz kasa hareketi yok.");
  expect(screen.queryByRole("button", { name: "Süzgeci temizle" })).toBeNull();
});
