import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

const { menu } = tourTargets;

/**
 * The guided tours (TASARIM section 11): the general one first, which the first start offers, then
 * one for each main task of the engine (program-docs `ux/`); a program's own tasks are its own. A
 * new menu item gets its step here, a new main task its tour.
 */
const TOURS: readonly GuidedTour<Route>[] = [
  {
    id: "general",
    title: "Programı tanıyın",
    summary: "Bölümler ve günlük işin sırası.",
    steps: [
      {
        id: "today",
        target: menu("Bugün"),
        title: "Bugün",
        content: "Günün işi burada: ne bekliyor, sırada ne var.",
        placement: "right",
        route: { view: "today" },
      },
      {
        id: "sale",
        target: menu("Satış"),
        title: "Satış",
        content:
          "Masasız sipariş buradan alınır. Masanın siparişi Masalar’da masaya tıklayınca açılır.",
        placement: "right",
        route: { view: "sale" },
      },
      {
        id: "delivery",
        target: menu("Paket servis"),
        title: "Paket servis",
        content:
          "Adrese giden ve müşterinin gelip aldığı siparişler, kuryeler ve hesapları.",
        placement: "right",
        route: { view: "delivery" },
      },
      {
        id: "reservations",
        target: menu("Rezervasyonlar"),
        title: "Rezervasyonlar",
        content:
          "Ayırttığınız masalar. Saati yaklaşınca masanın üstünde “Rezerve” yazar.",
        placement: "right",
        route: { view: "reservations" },
      },
      {
        id: "menu",
        target: menu("Menü"),
        title: "Menü",
        content:
          "Yemekler, içecekler, fiyatlar ve seçenekler. İlk iş ürünlerinizi yazmaktır.",
        placement: "right",
        route: { view: "menu" },
      },
      {
        id: "stock",
        target: menu("Stok"),
        title: "Stok",
        content:
          "Malzemeler, mal kabul, alınacaklar ve sayım. Reçetesi yazılan ürün satıldıkça malzemesi buradan düşer.",
        placement: "right",
        route: { view: "stock" },
      },
      {
        id: "campaigns",
        target: menu("Kampanyalar"),
        title: "Kampanyalar",
        content: "Gününe ve saatine göre kendiliğinden uygulanan indirimler.",
        placement: "right",
        route: { view: "campaigns" },
      },
      {
        id: "people",
        target: menu("Müşteriler"),
        title: "Müşteriler",
        content: "Veresiye verdikleriniz, borçları ve tahsilat.",
        placement: "right",
        route: { view: "people" },
      },
      {
        id: "cash",
        target: menu("Kasa"),
        title: "Kasa",
        content:
          "Alınan ödemeler, kasa hareketleri, bahşiş, faturalar ve gün sonu. İade de siparişin buradaki sayfasından yapılır.",
        placement: "right",
        route: { view: "cash" },
      },
      {
        id: "staff",
        target: menu("Personel"),
        title: "Personel",
        content: "Garson, kasiyer ve kuryeler. Adisyonda listeden seçilirler.",
        placement: "right",
        route: { view: "staff" },
      },
      {
        id: "reports",
        target: menu("Raporlar"),
        title: "Raporlar",
        content: "Raporları istediğiniz tarihlerle görür, yazdırırsınız.",
        placement: "right",
        route: { view: "reports" },
      },
      {
        id: "help",
        target: menu("Yardım"),
        title: "Yardım",
        content: "Konular ve bu turlar Yardım’dadır. F1 tuşu da açar.",
        placement: "right",
        route: { view: "today" },
      },
    ],
  },
];

export { TOURS };
