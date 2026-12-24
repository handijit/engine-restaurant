import { tourTargets } from "@handijitcom/app-kit/react";
import type {
  GuidedTour,
  GuidedTourStep,
  TourTarget,
} from "@handijitcom/app-kit/react";
import type { MenuItemId, ProgramFace } from "@handijitcom/engine-restaurant";
import { TourMotion } from "@handijitcom/ui";

import { MENU, SETTINGS_ITEM } from "./menu";
import type { Route } from "./routes";

type Tour = GuidedTour<Route>;
type Step = GuidedTourStep<Route>;

const { action, listRow, menu, tab } = tourTargets;
const CLICK = <TourMotion variant="click" />;
const TYPE = <TourMotion variant="type" />;
const PRINT = <TourMotion variant="print" />;

const first =
  (selector: string): TourTarget =>
  () =>
    document.querySelector(selector);
/** The first table of the plan, the first dish of the sale screen and the order beside it. */
const firstTable = first(".restaurant-table");
const firstDish = first(".restaurant-product");
const orderPanel = first(".restaurant-order");

type Face = Pick<ProgramFace, "isModuleOn" | "menu" | "term">;

/** What each menu item is for, as the general tour tells it to the kind of business. */
const aboutOf = ({
  isModuleOn,
  term,
}: Face): Readonly<Record<MenuItemId, string>> => ({
  today:
    "Açık siparişler, bekleyen işler ve günün satışı burada. Bir kutuya basınca listesi açılır.",
  tables:
    "Salonunuzun planı. Masaya basınca siparişi açılır; rengi ürünlerin hazır olduğunu ya da ödeme istendiğini gösterir.",
  sale: `${isModuleOn("floor") ? "Masasız sipariş" : "Sipariş"} buradan alınır. Mutfak ekranı da buradadır.`,
  delivery:
    "Adrese giden ve müşterinin gelip aldığı siparişler, kuryeler ve kuryedeki para.",
  reservations:
    "Ayırttığınız masalar. Saati yaklaşınca masanın üstünde “Rezerve” yazar.",
  menu: "Sattığınız ürünler, fiyatları ve seçenekleri. İlk iş ürünlerinizi yazmaktır.",
  stock:
    "Malzemeler, mal kabul, alınacaklar ve sayım. Reçetesi yazılan ürün satıldıkça malzemesi buradan düşer.",
  campaigns: `Gününe ve saatine göre kendiliğinden uygulanan indirimler.${isModuleOn("loyalty") ? " Damga kartları da buradadır." : ""}`,
  people: "Veresiye verdikleriniz, borçları ve tahsilat.",
  cash: "Alınan ödemeler, kasa hareketleri, bahşiş, faturalar ve gün sonu. İade de siparişin buradaki sayfasından yapılır.",
  staff: `${term("waiter")}, kasiyer ve kuryeler. Siparişte listeden seçilirler.`,
  reports: "Satışı, ödemeleri ve maliyeti istediğiniz tarihlerle görürsünüz.",
});

/**
 * The guided tours (TASARIM section 11): the general one first, which the first start offers, then
 * one for each main task of the kind of business (program-docs `ux/restaurant.md` section 4).
 */
const toursOf = (face: Face): readonly Tour[] => {
  const { isModuleOn, menu: items, term } = face;
  const about = aboutOf(face);
  const hasTables = isModuleOn("floor");
  const taking: Step = hasTables
    ? {
        id: "table",
        target: firstTable,
        title: "Masayı seçin",
        content:
          "Masaya basın; siparişi açılır. Boş masanın siparişi ilk ürünle birlikte başlar.",
        route: { view: "tables" },
        animation: CLICK,
      }
    : {
        id: "sale",
        target: menu(MENU.sale.label),
        title: "Satış",
        content: "Sipariş bu ekranda alınır; ilk ürünle birlikte açılır.",
        placement: "right",
        route: { view: "sale" },
        animation: CLICK,
      };
  const sendTo = term("sendTo");
  const general: Tour = {
    id: "general",
    title: "Programı tanıyın",
    summary: "Bölümler ve günlük işin sırası; iki dakika.",
    steps: [
      ...items.map((id): Step => ({
        id,
        target: menu(MENU[id].label),
        title: MENU[id].label,
        content: about[id],
        placement: "right",
        route: MENU[id].route,
      })),
      {
        id: "settings",
        target: menu("Ayarlar"),
        title: "Ayarlar",
        content:
          "Firma bilgileriniz, belge numaraları, yazıcılar, dosyadan aktarma, yedekleme ve lisans buradadır.",
        placement: "right",
        route: SETTINGS_ITEM.route,
      },
      {
        id: "help",
        target: menu("Yardım"),
        title: "Yardım",
        content:
          "Konular ve bu turlar Yardım’dadır. F1 tuşu da açar; önce bulunduğunuz ekranın konusunu gösterir.",
        placement: "right",
        route: { view: "today" },
      },
    ],
  };
  const daily: readonly Tour[] = [
    {
      id: "order",
      title: "Sipariş alın",
      summary: `Ürünleri ekleyin, ${sendTo.toLocaleLowerCase("tr")} gönderin.`,
      steps: [
        taking,
        {
          id: "dish",
          target: firstDish,
          title: "Ürünleri ekleyin",
          content:
            "Her basış bir adet ekler. Porsiyonu ya da seçeneği olan ürün önce onu sorar.",
          route: { view: "sale" },
          animation: CLICK,
        },
        {
          id: "send",
          target: orderPanel,
          title: `${sendTo} gönderin`,
          content: `Sipariş burada birikir. Altındaki ${sendTo} gönder düğmesi ya da F5, fişleri hazırlık noktalarının yazıcılarından çıkarır.`,
          route: { view: "sale" },
          animation: PRINT,
        },
      ],
    },
    {
      id: "pay",
      title: "Ödeme alın ve bölün",
      summary: "Nakit, kredi kartı, veresiye ve bahşiş.",
      steps: [
        {
          id: "pay",
          target: orderPanel,
          title: "Ödeme al",
          content:
            "Ürün eklenince altta Ödeme al çıkar; F4 de açar. Verilen parayı yazarsanız para üstünü program söyler.",
          route: { view: "sale" },
          animation: CLICK,
        },
        {
          id: "split",
          target: orderPanel,
          title: "Ödemeyi bölün",
          content:
            "Ödeme penceresinde Kişiye göre tutarı eşit böler, Ürüne göre yalnız seçtiklerinizi alır. Kalan varsa sipariş açık kalır. Bahşişi kendi kutusuna yazın.",
          route: { view: "sale" },
          animation: TYPE,
        },
        {
          id: "paid",
          target: tab(term("order.plural")),
          title: "Yanlışı düzeltin",
          content:
            "Ödenen siparişler buradadır. Sipariş sayfasında ödeme türünü düzeltir ya da iade edersiniz.",
          route: { view: "cash" },
        },
      ],
    },
    {
      id: "change",
      title: hasTables ? "Taşıyın ve iptal edin" : "Ürün iptal edin",
      summary: hasTables
        ? "Masa değiştirmek, birleştirmek, ürün iptal etmek."
        : "Gönderilmiş ürünü nedeniyle iptal etmek.",
      steps: [
        ...(hasTables
          ? [
              {
                id: "move",
                target: firstTable,
                title: "Masa değiştir",
                content:
                  "Dolu masayı açın. Üstteki üç noktada Masa değiştir, Ürün taşı ve birleştirme durur.",
                route: { view: "tables" },
                animation: CLICK,
              } satisfies Step,
            ]
          : []),
        {
          id: "void",
          target: orderPanel,
          title: "Ürünü iptal et",
          content:
            "Ürünün yanındaki üç noktaya basıp İptal et deyin ve nedenini seçin. İkram, indirim ve fiyat değişikliği de oradadır.",
          route: { view: "sale" },
          animation: CLICK,
        },
      ],
    },
  ];
  const loyalty: readonly Tour[] = [
    {
      id: "stamps",
      title: "Damga kartı kullanın",
      summary: "Damga biriktirmek ve ödülü vermek.",
      steps: [
        {
          id: "rule",
          target: tab("Damga kartları"),
          title: "Damgayı tanımlayın",
          content:
            "Kaç damgada hangi ürünün hediye olduğunu buraya yazın: 9 alana 1 hediye gibi.",
          route: { view: "campaigns", tab: "stamps" },
          animation: TYPE,
        },
        {
          id: "order",
          target: orderPanel,
          title: "Müşteriyi seçin",
          content:
            "Siparişin üstündeki üç noktadan müşteriyi seçin; ödeme alınınca damgası işlenir. Damgalar tamamlanınca Ödülü ekle düğmesi çıkar.",
          route: { view: "sale" },
          animation: CLICK,
        },
      ],
    },
  ];
  const delivery: readonly Tour[] = [
    {
      id: "delivery",
      title: "Paket sipariş alın ve gönderin",
      summary: "Adres, kurye, teslim ve kuryedeki para.",
      steps: [
        {
          id: "new",
          target: action("Yeni paket sipariş"),
          title: "Yeni paket sipariş",
          content:
            "Arayanı telefonuyla bulun, adresini seçin ve ürünleri ekleyip gönderin. Müşteri kendisi alacaksa Gel al’ı seçin.",
          route: { view: "delivery" },
          animation: TYPE,
        },
        {
          id: "courier",
          target: tab("Hazırlanıyor"),
          title: "Kuryeye ver",
          content:
            "Hazır olan siparişi Kuryeye ver ile kuryeye yazın. Bir kurye birkaç siparişi birlikte götürebilir.",
          route: { view: "delivery", tab: "preparing" },
          animation: CLICK,
        },
        {
          id: "delivered",
          target: tab("Yolda"),
          title: "Teslim edildi",
          content:
            "Müşteriye ulaşınca Teslim edildi deyin; ödenmemişse ödemesi sorulur.",
          route: { view: "delivery", tab: "on_the_way" },
          animation: CLICK,
        },
        {
          id: "account",
          target: tab("Kuryedeki para"),
          title: "Kuryedeki para",
          content:
            "Kapıda alınan nakit kuryede durur. Dönünce Parayı teslim al deyip saydığınız parayı yazın.",
          route: { view: "delivery", tab: "couriers" },
          animation: TYPE,
        },
      ],
    },
  ];
  const reservations: readonly Tour[] = [
    {
      id: "reservation",
      title: "Rezervasyon alın",
      summary: "Masa ayırmak ve gelenleri oturtmak.",
      steps: [
        {
          id: "new",
          target: action("Yeni rezervasyon"),
          title: "Yeni rezervasyon",
          content:
            "Müşteriyi, saati ve kişi sayısını yazın, isterseniz masayı seçin. Aynı masa aynı saatte ikinci kez ayrılmaz.",
          route: { view: "reservations" },
          animation: TYPE,
        },
        {
          id: "seat",
          target: tab("Gün"),
          title: "Geldiler, masayı aç",
          content:
            "Geldiklerinde satırın İşlemler düğmesinden ya da masanın ekranından siparişi açarsınız.",
          route: { view: "reservations" },
          animation: CLICK,
        },
      ],
    },
  ];
  const stock: readonly Tour[] = [
    {
      id: "goods",
      title: "Mal kabul yapın",
      summary: "Gelen malı stoğa, borcunu tedarikçiye yazmak.",
      steps: [
        {
          id: "buy",
          target: tab("Alınacaklar"),
          title: "Alınacaklar",
          content:
            "Azalan malzemeler burada sıralanır; “Sipariş hazırla” her tedarikçi için bir taslak yapar.",
          route: { view: "stock", tab: "buy" },
          animation: PRINT,
        },
        {
          id: "receive",
          target: action("Yeni mal kabul"),
          title: "Yeni mal kabul",
          content:
            "Tedarikçiyi, malzemeleri, miktarı ve fiyatı faturadaki gibi yazın. Stok artar, borç tedarikçinin hesabına girer; hemen ödediyseniz ödeme türünü seçin.",
          route: { view: "stock", tab: "goods" },
          animation: TYPE,
        },
        {
          id: "count",
          target: action("Sayım başlat"),
          title: "Sayım",
          content:
            "Raftakini sayıp yazın; saydıklarınızın stoğu düzeltilir, eksik çıkan görünür.",
          route: { view: "stock", tab: "counts" },
          animation: TYPE,
        },
      ],
    },
  ];
  const money: readonly Tour[] = [
    {
      id: "collect",
      title: "Veresiye yazın, borcu tahsil edin",
      summary: "Borçlular listesi ve Tahsil et.",
      steps: [
        {
          id: "credit",
          target: orderPanel,
          title: "Veresiye",
          content:
            "Ödeme al penceresinde ödeme türünü Veresiye yapıp müşteriyi seçin. Borç müşterinin hesabına yazılır.",
          route: { view: "sale" },
        },
        {
          id: "debtors",
          target: tab("Borçlular"),
          title: "Borçlular",
          content:
            "Borcu olanlar ödeme tarihiyle burada durur. Kişiyi açıp Tahsil et’e basın; alınan para önce en eski borcu kapatır.",
          route: { view: "people", tab: "debtors" },
          animation: CLICK,
        },
      ],
    },
    {
      id: "invoice",
      title: "Fatura kesin",
      summary: "Ödenmiş siparişten fatura ve e-Fatura dosyası.",
      steps: [
        {
          id: "order",
          target: listRow,
          title: "Siparişi açın",
          content:
            "Ödenmiş siparişe basın, Fatura hazırla deyin ve müşteriyi seçin. Taslağı kontrol edip Faturayı kes’e basın.",
          route: { view: "cash" },
          animation: CLICK,
        },
        {
          id: "invoices",
          target: tab("Faturalar"),
          title: "e-Fatura dosyası",
          content:
            "Kesilen faturayı açıp e-Fatura XML olarak kaydeder ya da yazdırırsınız.",
          route: { view: "cash", tab: "invoices" },
          animation: PRINT,
        },
      ],
    },
    {
      id: "day-end",
      title: "Gün sonu yapın",
      summary: "Kasayı sayın, farkı yazın, günü kapatın.",
      steps: [
        {
          id: "count",
          target: action("Gün sonu yap"),
          title: "Gün sonu",
          content:
            "Açık sipariş ve teslim edilmemiş paket kalmışken gün kapanmaz; önce onları gösterir. Sonra kasadaki parayı sayıp yazın.",
          route: { view: "cash", tab: "day-end" },
          animation: TYPE,
        },
        {
          id: "claims",
          target: tab("Kart alacakları"),
          title: "Kartla alınanlar",
          content:
            "Kartla alınan para bankaya yatınca burada Bankaya yattı deyin ve kesilen komisyonu yazın.",
          route: { view: "cash", tab: "claims" },
          animation: CLICK,
        },
      ],
    },
  ];
  const of = (module: string, tours: readonly Tour[]): readonly Tour[] =>
    isModuleOn(module) ? tours : [];
  return [
    general,
    ...daily,
    ...of("loyalty", loyalty),
    ...of("delivery", delivery),
    ...of("reservations", reservations),
    ...of("inventory", stock),
    ...money,
  ];
};

export { toursOf };
