// A form left for another tab keeps what was typed, whatever is written there meanwhile; one that
// nothing was typed in closes without a question.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { click, fill, openProgram, submit, tab } from "../support/screen";
import { larder } from "../support/larder";
import type { Larder } from "../support/larder";

const tabNamed = (name: string): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>(".hd-tab-strip__name")].find(
    (each) => each.textContent === name
  ) as HTMLElement;
/** Goes to Müşteriler, writes a customer there and comes back to the form's tab. */
const leaveAndReturn = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole("link", { name: "Müşteriler" }));
  await screen.findByRole("heading", { name: "Müşteriler" });
  fireEvent.keyDown(document.body, { key: "n", ctrlKey: true });
  await screen.findByRole("dialog");
  await fill(/^Ad(?!r)/, "Yeni Müşteri");
  await submit("Kaydet");
  await screen.findByRole("heading", { name: "Yeni Müşteri" });
  fireEvent.click(tabNamed(name));
  // What the form's page reads again has come.
  await new Promise((resolve) => setTimeout(resolve, 100));
};

type Form = {
  readonly menu: string;
  readonly open: (place: Larder) => Promise<void>;
  readonly tab: string;
  readonly field: RegExp;
};
const FORMS: Readonly<Record<string, Form>> = {
  "goods that came": {
    menu: "Stok",
    open: async () => {
      await tab(/^Mal kabul/);
      await click("Yeni mal kabul");
    },
    tab: "Yeni mal kabul",
    field: /^Belge no/,
  },
  "an order to a supplier": {
    menu: "Stok",
    open: async () => {
      await tab(/^Siparişler/);
      await click("Yeni sipariş");
    },
    tab: "Yeni sipariş",
    field: /^Not/,
  },
  "a packet": {
    menu: "Paket servis",
    open: () => click("Yeni paket sipariş"),
    tab: "Yeni paket sipariş",
    field: /^Not/,
  },
  "the firm": {
    menu: "Ayarlar",
    open: () => Promise.resolve(),
    tab: "Ayarlar",
    field: /^Ünvan/,
  },
};
const opened = async ({ menu, open, field }: Form): Promise<void> => {
  const place = larder();
  place.product("Pide", 25_000);
  place.material("Un");
  await openProgram(menu, { venue: place });
  await open(place);
  await screen.findByRole("textbox", { name: field });
};

it.each(Object.entries(FORMS))(
  "keeps what was typed of %s while another tab is written in",
  async (_, form) => {
    await opened(form);
    await fill(form.field, "Yarım kalan");
    await leaveAndReturn(form.tab);
    expect(screen.getByRole("textbox", { name: form.field })).toHaveProperty(
      "value",
      "Yarım kalan"
    );
  }
);

it.each(Object.entries(FORMS))(
  "closes %s without a question when nothing was typed",
  async (_, form) => {
    await opened(form);
    await leaveAndReturn(form.tab);
    const strip = tabNamed(form.tab).closest(
      ".hd-tab-strip__tab, li, [role=presentation]"
    );
    fireEvent.click(
      within(strip as HTMLElement).getByRole("button", { name: /kapat/ })
    );
    await waitFor(() => expect(tabNamed(form.tab)).toBeUndefined());
    expect(screen.queryByRole("dialog")).toBeNull();
  }
);
