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
    id: "order",
    title: "Sipariş almak",
    summary: "Masaya ya da tezgâha ürün eklemek ve mutfağa göndermek.",
    body: (
      <>
        <p>
          Masalar bölümünde masaya tıklayın ya da masasız satış için Satış
          bölümünü açın. Soldan ürüne her tıklamanız bir adet ekler; porsiyonu
          ya da seçeneği olan ürün önce onu sorar. “Mutfağa gönder” deyince
          fişler hazırlık noktalarının yazıcılarından çıkar.
        </p>
        <p>
          Gönderilmemiş satır “−” ile azalır ve silinir. Gönderilmiş satır
          silinmez: satırın “İşlemler” düğmesinden neden seçerek iptal edilir.
          İkram, indirim ve fiyat değişikliği de oradadır ve nedeniyle birlikte
          saklanır.
        </p>
        <p>
          Yemeğin sonra gelmesi istenirse satırın “Not ve servis sırası”
          penceresinde “Beklet”i işaretleyin; zamanı gelince altta çıkan “sırası
          geldi” düğmesine basın.
        </p>
      </>
    ),
    keywords: [
      "sipariş",
      "adisyon",
      "mutfağa gönder",
      "iptal",
      "ikram",
      "indirim",
      "beklet",
      "paket",
    ],
    screens: ["sale", "table"],
    route: { view: "sale" },
  },
  {
    id: "pay",
    title: "Ödeme almak ve hesabı bölmek",
    summary: "Nakit, kart, veresiye, para üstü, bahşiş ve bölünmüş hesap.",
    body: (
      <>
        <p>
          Siparişin altındaki “Ödeme al” kalan tutarın tamamını ilk ödeme
          türüyle önerir. Müşteri 200 TL verdiyse 200 yazın; para üstünü program
          söyler. “Kişiye göre” tutarı eşit böler, “Ürüne göre” yalnız
          seçtiğiniz ürünleri alır. Kalan varsa hesap açık kalır.
        </p>
        <p>
          Bahşişi ödemenin altındaki kutuya yazın. Bahşiş ciroya girmez; Kasa
          &gt; Bahşiş dağıtımı’nda dağıtılana kadar çalışanların parası olarak
          bekler.
        </p>
        <p>
          Veresiye için ödeme türünü “Veresiye” yapıp müşteriyi seçin. Borç
          müşterinin sayfasında durur, “Tahsil et” ile kapanır.
        </p>
        <p>
          Programın bastığı hesap dökümü ve ödeme fişi mali belge değildir;
          satışın fişini yazar kasanızdan verin.
        </p>
      </>
    ),
    keywords: [
      "ödeme",
      "hesap böl",
      "para üstü",
      "bahşiş",
      "veresiye",
      "yazar kasa",
      "fiş",
    ],
    screens: ["sale", "table"],
    route: { view: "sale" },
  },
  {
    id: "refund",
    title: "Yanlış ödemeyi düzeltmek, iade etmek",
    summary: "Ödeme türünü değiştirmek, ürünü geri almak, fatura kesmek.",
    body: (
      <>
        <p>
          Kasa’da siparişe tıklayın. Kart yerine nakit yazıldıysa Ödemeler
          sekmesinde “Türünü düzelt” deyin; bu, günün sonu alınana kadar
          yapılabilir.
        </p>
        <p>
          “Diğer işlemler &gt; İade et” geri verilen ürünü ve parayı bugüne
          yazar. Satışın yapıldığı gün ve basılmış belgesi değişmez. Müşterinin
          borcu varsa iade önce borçtan düşer.
        </p>
        <p>
          Fatura da aynı yerden hazırlanır: müşteriyi seçin, taslağı kontrol
          edin, “Faturayı kes” deyin.
        </p>
      </>
    ),
    keywords: ["iade", "düzelt", "yanlış", "fatura", "ödeme türü"],
    screens: ["cash", "order", "invoice"],
    route: { view: "cash" },
  },
  {
    id: "till",
    title: "Kasaya para koymak, gider yazmak",
    summary: "Gider, gelir, tedarikçi ödemesi ve kasadan alınan para.",
    body: (
      <p>
        Kasa &gt; Kasa hareketleri’nde “Kasa giriş ve çıkış” deyin. Üstteki
        satır kasada ne kadar para olması gerektiğini gösterir. Yanlış yazılan
        hareket “Geri al” ile karşı kaydıyla düzeltilir. Ödeme türlerini ve
        banka komisyonlarını Ödeme türleri sekmesinde değiştirirsiniz.
      </p>
    ),
    keywords: ["gider", "kasa", "avans", "tedarikçi", "çekmece"],
    screens: ["cash"],
    route: { view: "cash", tab: "movements" },
  },
  {
    id: "people",
    title: "Müşteri borçlarını izlemek",
    summary: "Borçlular, hesap dökümü, tahsilat ve ödeme tarihi.",
    body: (
      <p>
        Müşteriler &gt; Borçlular borcu olanları gösterir. Kişiye tıklayınca
        açık borçları, bütün hareketleri ve siparişleri görünür; dökümü
        yazdırabilirsiniz. Aynı kişi iki kez yazıldıysa “Diğer işlemler &gt;
        Birleştir” ikisini tek karta toplar.
      </p>
    ),
    keywords: ["veresiye", "borç", "tahsilat", "müşteri", "birleştir"],
    screens: ["people", "person"],
    route: { view: "people" },
  },
  {
    id: "move",
    title: "Masa değiştirmek, hesap birleştirmek",
    summary: "Siparişi başka masaya almak, ürün taşımak, iki hesabı bir etmek.",
    body: (
      <p>
        Siparişin üstündeki “İşlemler” düğmesinde “Masa değiştir”, “Ürün taşı”
        ve “Başka hesapla birleştir” vardır. Mutfakta bekleyen ürün varsa
        hazırlık noktasına “Masa değişti” fişi gider.
      </p>
    ),
    keywords: ["taşı", "birleştir", "masa değiştir", "ayır"],
    screens: ["table", "sale"],
    route: { view: "tables" },
  },
  {
    id: "kitchen",
    title: "Mutfak ekranı ve yazıcılar",
    summary: "Bekleyen ürünler, basılamayan fişler, yazıcı seçimi.",
    body: (
      <>
        <p>
          Satış ekranındaki “Mutfak ekranı” düğmesi bekleyen ürünleri en
          eskisinden başlayarak gösterir; hazır olanı işaretleyince masa yeşil
          olur. Hedef süreyi geçen sipariş kırmızı görünür.
        </p>
        <p>
          Yazıcıları Ayarlar &gt; Cihazlar bölümünde her hazırlık noktası için
          seçersiniz. Yazıcı yanıt vermezse fiş yedek yazıcıdan çıkar; o da
          basmazsa mutfak ekranında “Yeniden bas” düğmesi görünür.
        </p>
      </>
    ),
    keywords: ["mutfak", "fiş", "yazıcı", "hazır", "yedek yazıcı"],
    screens: ["kitchen"],
    route: { view: "kitchen" },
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
