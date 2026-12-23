import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const HELP: readonly HelpArticle<Route>[] = [
  {
    id: "menu",
    title: "Menüyü yazmak",
    summary: "Ürün, porsiyon, seçenek ve menü eklemek.",
    body: (
      <>
        <p>
          Önce Gruplar sekmesinde satış ekranının sekmelerini açın: Çorbalar,
          Kebaplar, İçecekler. Sonra Ürünler sekmesinde ürünleri ekleyin; fiyat
          KDV dahil yazılır. Yarım, bir buçuk ya da küçük, büyük satıyorsanız
          “Birden çok porsiyonu var” deyin.
        </p>
        <p>
          Pişme derecesi, çıkarılacak ya da eklenecek malzeme Seçenekler
          sekmesindedir; ürünün kartında hangilerinin sorulacağını seçersiniz.
          Birkaç ürünü tek fiyata satmak için Menüler sekmesini kullanın.
        </p>
        <p>
          O gün biten ürünü kartındaki “Tükendi” düğmesiyle kapatın; ertesi gün
          kendiliğinden yeniden satışa açılır.
        </p>
      </>
    ),
    keywords: ["ürün", "fiyat", "porsiyon", "seçenek", "tükendi", "kdv"],
    screens: ["menu", "product"],
    route: { view: "menu" },
  },
  {
    id: "tables",
    title: "Salon ve masaları düzenlemek",
    summary: "Salon açmak, masa eklemek ve yerini değiştirmek.",
    body: (
      <p>
        Masalar &gt; Salon düzeni sekmesinde salon açar, masaları tek tek ya da
        topluca eklersiniz. Bir masayı taşımak için önce masayı, sonra boş bir
        yeri seçin.
      </p>
    ),
    keywords: ["masa", "salon", "bahçe", "plan"],
    screens: ["tables"],
    route: { view: "tables", tab: "layout" },
  },
  {
    id: "backup",
    title: "Yedek almak ve geri yüklemek",
    summary: "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
    body: (
      <p>
        Program her gün bir kez ve kapanırken yedek alır. Ayarlar &gt;
        Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci klasör
        seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
      </p>
    ),
    keywords: ["yedek", "geri yükle", "usb"],
    screens: ["settings"],
    route: { view: "settings", section: "backup" },
  },
];

export { HELP };
