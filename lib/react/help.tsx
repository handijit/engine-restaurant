import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { ProgramFace } from "@handijitcom/engine-restaurant";

import type { Route } from "./routes";

type Face = Pick<ProgramFace, "isModuleOn" | "term">;

/** The articles only a business with the module has a use for. */
const NEEDS: Readonly<Record<string, string>> = {
  delivery: "delivery",
  couriers: "delivery",
  zones: "delivery",
  reservations: "reservations",
  move: "floor",
  tables: "floor",
  stamps: "loyalty",
};

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const articlesOf = ({
  isModuleOn,
  term,
}: Face): readonly HelpArticle<Route>[] => {
  const hasTables = isModuleOn("floor");
  const hasReservations = isModuleOn("reservations");
  return [
    {
      id: "menu",
      title: "Menüyü yazmak",
      summary: "Ürün, porsiyon, seçenek ve menü eklemek.",
      body: (
        <>
          <p>
            Önce Gruplar sekmesinde satış ekranının sekmelerini açın:
            Yiyecekler, Tatlılar, İçecekler. Sonra Ürünler sekmesinde ürünleri
            ekleyin; fiyat KDV dahil yazılır. Yarım, bir buçuk ya da küçük,
            büyük satıyorsanız “Birden çok porsiyonu var” deyin.
          </p>
          <p>
            KDV oranını ürün ürün yazmazsınız: oran Ayarlar › Firma’da hazır
            gelir, hesap kendiliğinden yapılır. Alkollü içeceğin ve malzeme
            alışının oranı Kurallar sekmesindedir.
          </p>
          <p>
            Boy, çıkarılacak ya da eklenecek malzeme gibi seçimler Seçenekler
            sekmesindedir; ürünün kartında hangilerinin sorulacağını seçersiniz.
            Birkaç ürünü tek fiyata satmak için Menüler sekmesini kullanın.
            Hazır gelen seçeneklerin fiyat farkı sıfırdır; ekstra için ücret
            alıyorsanız farkını yazın.
          </p>
          {hasTables && (
            <p>
              Gruba servis sırası (Başlangıç, Ana yemek, Tatlı) verirseniz fişte
              ürünün yanında yazar; mutfak neyin önce çıkacağını görür.
            </p>
          )}
          <p>
            O gün biten ürünü kartındaki “Tükendi” düğmesiyle kapatın; ertesi
            gün kendiliğinden yeniden satışa açılır.
          </p>
          <p>
            Yanlışlıkla sildiğiniz ürünü Menü’de “Diğer işlemler &gt; Silinen
            ürünler”den geri getirin.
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
      summary: hasTables
        ? "Masaya ya da tezgâha ürün eklemek ve siparişi göndermek."
        : "Ürün eklemek ve siparişi göndermek.",
      body: (
        <>
          <p>
            {hasTables
              ? "Masalar bölümünde masaya tıklayın ya da masasız satış için Satış bölümünü açın."
              : "Satış bölümünü açın."}{" "}
            Soldan ürüne her tıklamanız bir adet ekler; porsiyonu ya da seçeneği
            olan ürün önce onu sorar; barkodlu ürün okuyucuyla da eklenir.
            Birden çok istenirse önce sayıyı yazın, sonra ürüne tıklayın: 3 ve
            Ayran, üç ayran ekler. “{term("sendTo")} gönder” deyince fişler
            hazırlık noktalarının yazıcılarından çıkar.
          </p>
          <p>
            Klavyeden: F2 satış, {isModuleOn("delivery") && "F3 paket servis, "}
            {hasTables && "F6 masalar, "}F9 kasa. Açık siparişin ekranında F5
            siparişi gönderir, F8 hesabı yazdırır, F4 ödeme alır; o an
            yapılamıyorsa nedenini söyler. Ctrl+K müşteriyi, ürünü,{" "}
            {hasTables && "masayı, "}
            sipariş numarasını bulur.
          </p>
          <p>
            Gönderilmemiş satır “−” ile azalır ve silinir. Gönderilmiş satır
            silinmez: satırın “İşlemler” düğmesinden neden seçerek iptal edilir.
            İkram, indirim ve fiyat değişikliği de oradadır ve nedeniyle
            birlikte saklanır.
          </p>
          <p>
            Hesabın tamamından düşmek için siparişin menüsünden “İskonto yap”
            deyin; “250” tutar, “%10” yüzdedir. Yüzde, ürün ekledikçe yeniden
            hesaplanır. Ödenmemiş siparişte Kasa’daki listenin İskonto kolonuna
            da yazabilirsiniz.
          </p>
          <p>
            Siparişin tamamı “{term("order")} iptali” ile iptal edilir. Para
            alındıysa program sorar: geri verdiniz mi, müşterinin hesabında mı
            kalsın? Malzemesi stoktan düşen yemekte hazırlanıp hazırlanmadığını
            da sorar: hazırlanmadıysa malzeme stoğa döner. Yanlışlıkla iptal
            ettiyseniz bildirimdeki “Geri al”a basın; bildirim kapandıysa
            Kasa’da siparişi açıp “Diğer işlemler &gt; İptali geri al” deyin.
            Bu, gün sonu alınana kadar yapılabilir.
          </p>
          <p>
            Ürünün sonra gelmesi istenirse satırın “Not ve servis sırası”
            penceresinde “Beklet”i işaretleyin; zamanı gelince siparişin altında
            çıkan kendi “{term("sendTo")} gönder” düğmesine basın.
          </p>
        </>
      ),
      keywords: [
        "sipariş",
        "adisyon",
        "mutfağa gönder",
        "hazırlığa gönder",
        "iptal",
        "ikram",
        "indirim",
        "beklet",
        "paket",
        "kısayol",
        "klavye",
      ],
      screens: ["sale", "table"],
      route: { view: "sale" },
    },
    {
      id: "pay",
      title: "Ödeme almak ve bölmek",
      summary:
        "Nakit, kredi kartı, veresiye, para üstü, bahşiş ve bölünen ödeme.",
      body: (
        <>
          <p>
            Siparişin altındaki “Ödeme al” kalan tutarın tamamını ilk ödeme
            türüyle önerir. Müşteri 200 TL verdiyse 200 yazın; para üstünü
            program söyler. “Kişiye göre” tutarı eşit böler, “Ürüne göre” yalnız
            seçtiğiniz ürünleri alır; ödenen ürünün yanında “Ödendi” yazar.
            Kalan varsa sipariş açık kalır. Yanlış alınan ödemeyi siparişin
            işlemlerindeki “Alınan ödemeler”den geri alın.
          </p>
          <p>
            Bahşişi ödemenin altındaki kutuya yazın. Bahşiş ciroya girmez; Kasa
            &gt; Bahşiş dağıtımı’nda dağıtılana kadar çalışanların parası olarak
            bekler.
          </p>
          <p>
            Veresiye için ödeme türünü “Veresiye” yapıp müşteriyi seçin. Borç
            müşterinin sayfasında durur, “Tahsil et” ile kapanır. Yanlış yazılan
            tahsilat aynı sayfadaki Ödemeler listesinden geri alınır.
          </p>
          <p>
            Programın bastığı “Hesap dökümü” ve “Ödeme dökümü” mali belge
            değildir; satışın fişini yazar kasanızdan verin.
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
            Kasa’da siparişe tıklayın. Ödeme türü yanlış yazıldıysa Ödemeler
            sekmesinde “Türünü düzelt” deyin; bu, günün sonu alınana kadar
            yapılabilir.
          </p>
          <p>
            “Diğer işlemler &gt; İade et” geri verilen ürünü ve parayı bugüne
            yazar. Satışın yapıldığı gün ve basılmış belgesi değişmez.
            Müşterinin borcu varsa iade önce borçtan düşer. Yanlış iadeyi açıp
            “Diğer işlemler &gt; İadeyi geri al” deyin.
          </p>
          <p>
            Fatura da aynı yerden hazırlanır: müşteriyi seçin, taslağı kontrol
            edin, “Faturayı kes” deyin. Yanlış kişiye kesilen faturayı açıp
            “Faturayı iptal et” deyin; listede “İptal” yazısıyla kalır, ödeme
            değişmez; müşteri siparişe bu faturayla yazıldıysa siparişten de
            kalkar. Sonra siparişten doğru kişiye yeniden kesin. İade faturası
            yalnız ürün geri alınınca kesilir.
          </p>
        </>
      ),
      keywords: ["iade", "düzelt", "yanlış", "fatura", "iptal", "ödeme türü"],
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
          banka komisyonlarını Kurallar sekmesinde değiştirirsiniz.
        </p>
      ),
      keywords: ["gider", "kasa", "avans", "tedarikçi", "çekmece"],
      screens: ["cash"],
      route: { view: "cash", tab: "movements" },
    },
    {
      id: "day-end",
      title: "Gün sonu yapmak",
      summary: "Kasayı saymak, farkı yazmak ve günü kapatmak.",
      body: (
        <>
          <p>
            Kasa &gt; Gün sonu’nda “Gün sonu yap” deyin. Açık sipariş, teslim
            edilmemiş paket ya da teslim alınmamış kurye parası varsa önce onlar
            sayılır; düğmesi sizi oraya götürür. Sonra kasadaki parayı sayıp
            toplamını yazın. Pos cihazının ve yazarkasanın gün sonu fişindeki
            tutarları da yazarsanız farkları görünür; boş bırakabilirsiniz.
          </p>
          <p>
            Fark varsa nedenini yazın ve günü kapatın. Kapanan günün satışları
            değişmez; sonradan yapılan iade o günkü kasaya yazılır. Gece
            yarısını geçen satış, gün kapanana kadar aynı güne yazılır.
          </p>
          <p>
            Gün sonundan sonra yapılan satış da o günün tarihine yazılır; o
            satışlar için gün sonu bir kez daha yapılır.
          </p>
          <p>
            Yanlış saydıysanız son gün sonunun satırında “Geri al” deyin: gün
            yeniden açılır, sayım ve yazılan fark geri alınır, gün sonunu
            yeniden yaparsınız. Sonrasında satış yapıldıysa farkı Kasa
            hareketleri’nde yazın.
          </p>
          <p>
            Kasada saydığınız para sonraki açılışa kendiliğinden devreder;
            yeniden yazmayın. Dışarıdan bozuk para koyarsanız onu “Kasaya para
            koyma” olarak yazın.
          </p>
        </>
      ),
      keywords: [
        "gün sonu",
        "kasa sayımı",
        "z raporu",
        "kapanış",
        "fark",
        "geri al",
      ],
      screens: ["day-end", "cash", "today"],
      route: { view: "cash", tab: "day-end" },
    },
    {
      id: "claims",
      title: "Kartla alınan paranın bankaya yatması",
      summary: "Bekleyen banka ve Yemek kartı alacakları, kesilen komisyon.",
      body: (
        <p>
          Kartla alınan ödeme bankaya yatana kadar Kasa &gt; Kart alacakları’nda
          bekler. Para yatınca “Bankaya yattı” deyin, hangi günlerin yattığını
          işaretli bırakın ve kesilen komisyonu dekonttaki gibi yazın.
        </p>
      ),
      keywords: ["pos", "yemek kartı", "komisyon", "banka", "kart"],
      screens: ["cash"],
      route: { view: "cash", tab: "claims" },
    },
    {
      id: "people",
      title: "Müşteri borçlarını izlemek",
      summary: "Borçlular, Hesap dökümü, tahsilat ve ödeme tarihi.",
      body: (
        <p>
          Müşteriler &gt; Borçlular borcu olanları gösterir. Kişiye tıklayınca
          açık borçları, bütün hareketleri ve siparişleri görünür; dökümü
          yazdırabilirsiniz. Siparişten gelmeyen bir borcu “Diğer işlemler &gt;
          Borç yaz” ile ekleyin; yanlışsa dökümde satırına tıklayıp düzeltin ya
          da silin. Aynı kişi iki kez yazıldıysa “Diğer işlemler &gt; Birleştir”
          seçtiğiniz kaydın siparişlerini,{" "}
          {hasReservations && "rezervasyonlarını, "}hesabını ve belgelerini açık
          olan kayda taşır, seçtiğinizi kapatır. Onaylamadan önce hangi kaydın
          kaldığı, kaç kaydın ve ne kadar bakiyenin taşındığı yazar. Ek bilgi
          iki kayıtta da doluysa kalan kaydınki durur. Yanlış kaydı
          birleştirdiyseniz, kalan kayda yeni bir işlem yazılana kadar “Diğer
          işlemler &gt; Birleştirmeyi geri al” ile iki kayıt eski hâline döner.
        </p>
      ),
      keywords: ["veresiye", "borç", "tahsilat", "müşteri", "birleştir"],
      screens: ["people", "person"],
      route: { view: "people" },
    },
    {
      id: "contact-fields",
      title: "Müşteri kartına kendi alanınızı eklemek",
      summary: "Doğum günü, alerji gibi ek bilgiler.",
      body: (
        <p>
          Müşteriler &gt; Ek alanlar’da alanın adını ve türünü yazın. Alan her
          müşterinin ve tedarikçinin sayfasında “Ek bilgiler” kartında
          doldurulur; isterseniz listede sütun olur ve aramada bulunur.
          Kullanmadığınız alanı arşivlerseniz yazılmış bilgiler silinmez.
        </p>
      ),
      keywords: ["ek alan", "doğum günü", "alerji", "müşteri kartı"],
      screens: ["people", "person"],
      route: { view: "people", tab: "fields" },
    },
    {
      id: "delivery",
      title: "Paket sipariş almak ve kuryeye vermek",
      summary: "Telefonla gelen sipariş, adres, kurye ve teslim.",
      body: (
        <>
          <p>
            Paket servis &gt; Yeni paket sipariş’te müşteriyi adıyla ya da
            telefonuyla bulun; yoksa “Yeni müşteri” deyin. Adresini seçin, sonra
            soldan ürünleri ekleyip “{term("sendTo")} gönder”e basın. Müşteri
            kendisi alacaksa “Gel al”ı seçin. Müşterinin son siparişi
            görünüyorsa “Aynısını ekle” bugünkü fiyatlarla ekler.
          </p>
          <p>
            Hazır olan siparişi “Kuryeye ver” ile kuryeye yazın; bir kurye
            birkaç siparişi birlikte götürebilir. Müşteriye ulaşınca “Teslim
            edildi” deyin; ödenmemişse ödemesi sorulur. Teslim edilemeyen
            sipariş “Geri döndü” ile işaretlenir; yeniden gönderilir ya da iptal
            edilir.
          </p>
          <p>
            Başka bir yerden gelen siparişte “Sipariş nereden geldi” alanına o
            yerin adını ve oradaki numarayı yazın; aynı numara ikinci kez
            girilmez.
          </p>
        </>
      ),
      keywords: ["paket", "kurye", "adres", "teslimat", "gel al", "telefon"],
      screens: ["delivery", "delivery-new", "packet"],
      route: { view: "delivery" },
    },
    {
      id: "couriers",
      title: "Kuryedeki parayı teslim almak",
      summary: "Para üstü vermek, kapıda alınan nakdi teslim almak.",
      body: (
        <>
          <p>
            Kapıda alınan nakit kuryede durur; kasaya ancak teslim edince girer.
            Kurye çıkarken verdiğiniz bozuk parayı “Para üstü ver” ile yazın.
          </p>
          <p>
            Kurye dönünce Paket servis &gt; Kuryedeki para’da “Parayı teslim al”
            deyip saydığınız parayı yazın. Eksik ya da fazla olan tutar kasa
            hareketlerine ayrıca yazılır.
          </p>
        </>
      ),
      keywords: ["kurye", "para üstü", "hesap", "eksik", "nakit"],
      screens: ["delivery"],
      route: { view: "delivery", tab: "couriers" },
    },
    {
      id: "zones",
      title: "Teslimat bölgelerini yazmak",
      summary: "Mahalleler, en az tutar, teslimat ücreti ve süre.",
      body: (
        <p>
          Paket servis &gt; Teslimat bölgeleri’nde bölgeyi mahalleleriyle yazın;
          adresteki mahalleden bölge kendiliğinden bulunur. Aynı adlı mahalle
          başka ilçede de varsa ilçesini ve ilini de yazın. Teslimat ücreti
          yalnız adrese giden siparişe ayrı satır olarak eklenir. Ücret
          alıyorsanız fiyat listenizde de yazın. Bölge dışındaki adreste ne
          olacağını Kurallar sekmesinde seçersiniz.
        </p>
      ),
      keywords: ["bölge", "mahalle", "teslimat ücreti", "en az tutar"],
      screens: ["delivery"],
      route: { view: "delivery", tab: "zones" },
    },
    {
      id: "reservations",
      title: "Rezervasyon almak",
      summary: "Masa ayırmak, teyit etmek ve gelenleri oturtmak.",
      body: (
        <>
          <p>
            Rezervasyonlar &gt; Yeni rezervasyon’da müşteriyi, saati, kişi
            sayısını ve isterseniz masaları seçin. Aynı masa aynı saatte ikinci
            kez ayrılmaz.
          </p>
          <p>
            Saati yaklaşınca masanın üstünde “Rezerve” yazar. Geldiklerinde
            satırın “İşlemler” düğmesinden ya da masanın ekranından “Geldiler,
            masayı aç” deyin. Teyit için “Mesaj yaz” WhatsApp’ı hazır metinle
            açar; mesajı siz gönderirsiniz.
          </p>
          <p>
            Teyit etmeyen müşterinin yanında, saatinden üç saat önce “Aranacak”
            yazar; Bugün’de telefonu da görünür. Arayınca “Teyit edildi” ya da
            “Arandı” deyin. Süreyi Kurallar sekmesinden değiştirirsiniz.
          </p>
        </>
      ),
      keywords: ["rezervasyon", "rezerve", "masa ayırt", "teyit", "gelmedi"],
      screens: ["reservations"],
      route: { view: "reservations" },
    },
    {
      id: "move",
      title: "Masa değiştirmek, birleştirmek",
      summary:
        "Siparişi başka masaya almak, ürün taşımak, iki siparişi bir etmek.",
      body: (
        <p>
          Siparişin üstündeki “İşlemler” düğmesinde “Masa değiştir”, “Ürün taşı”
          ve “Başka {term("order.with")} birleştir” vardır. Mutfakta bekleyen
          ürün varsa hazırlık noktasına “Masa değişti” fişi gider.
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
            eskisinden başlayarak gösterir; hazır olanı işaretleyince{" "}
            {hasTables
              ? "masa yeşil olur, servis edilince"
              : "müşteriye verilince"}{" "}
            “Servis edildi” deyin. Yanlış işaretlenen ürünün satırında “Hazır
            değil”e basın; servis edildi dediğinizi adisyonda satırın
            işlemlerinden “Servis edilmedi” ile düzeltin. Hedef süreyi geçen
            sipariş kırmızı görünür.
          </p>
          <p>
            Mutfakta ikinci bir monitör varsa “Ayrı pencerede aç” deyin ve
            pencereyi oraya taşıyın; program bir dahaki açışta aynı yerde açar.
            Kasada gönderilen sipariş orada hemen çıkar.
          </p>
          <p>
            Yazıcıları Ayarlar &gt; Cihazlar bölümünde her hazırlık noktası için
            seçersiniz; paketler başka bir yazıcıdan çıksın istiyorsanız
            “Sipariş türüne göre ayrı yazıcı kullan” deyin. Yazıcı yanıt
            vermezse fiş yedek yazıcıdan çıkar; o da basmazsa mutfak ekranında
            “Yeniden bas” düğmesi görünür.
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
          Masalar &gt; Salon düzeni sekmesinde salon açar, masaları tek tek ya
          da topluca eklersiniz. Bir masayı taşımak için önce masayı, sonra boş
          bir yeri seçin. Artık kullanmadığınız masayı ya da salonu “Kullanımdan
          kaldır” ile plandan çıkarırsınız; adı eski siparişlerde durur, aynı
          sekmede yeniden kullanıma alınır. Açık {term("order.acc")}
          {hasReservations && " ya da ileri tarihli rezervasyonu"} olan masa
          kaldırılmaz.
        </p>
      ),
      keywords: ["masa", "salon", "bahçe", "plan", "kullanım dışı", "kaldır"],
      screens: ["tables"],
      route: { view: "tables", tab: "layout" },
    },
    {
      id: "stock",
      title: "Malzemeleri ve stoğu izlemek",
      summary: "Malzeme eklemek, mal kabul, fire ve stok düzeltme.",
      body: (
        <>
          <p>
            Stok &gt; Malzemeler’de aldıklarınızı ekleyin: kıyma, süt, kutu
            kola. Kritik seviyesini yazarsanız azaldığında Alınacaklar sekmesine
            girer. Koliyle ya da tenekeyle alıyorsanız alış birimini de ekleyin.
          </p>
          <p>
            Mal gelince “Yeni mal kabul” deyip tedarikçiyi, miktarı ve fiyatı
            yazın. Stok artar, tedarikçiye borcunuz oluşur. Hemen ödediyseniz
            ödeme türünü seçin; para kasadan düşer. Yanlış yazılan mal kabul
            sayfasından geri alınır.
          </p>
          <p>
            Bozulan ya da dökülen malzemeyi kendi sayfasında “Fire yaz” ile
            nedeniyle yazın. Stok yetmese de satış durmaz; malzeme eksiye düşer
            ve sayımda düzeltilir.
          </p>
          <p>
            Malzemeleriniz ayrı yerlerde duruyorsa (kiler, soğuk oda) Stok &gt;
            Depolar’da her birini ekleyin. Mal kabulde nereye konduğunu seçer,
            malzemenin sayfasında “Depolar arası aktar” ile yerini değiştirir,
            her depoyu ayrı sayarsınız. Tek depoda bunların hiçbiri sorulmaz.
          </p>
        </>
      ),
      keywords: [
        "stok",
        "malzeme",
        "mal kabul",
        "fire",
        "alınacaklar",
        "kritik seviye",
        "son kullanma",
        "tedarikçi",
        "depo",
        "aktarma",
      ],
      screens: ["stock", "material", "receive", "goods"],
      route: { view: "stock" },
    },
    {
      id: "purchase-orders",
      title: "Tedarikçiye sipariş vermek",
      summary: "Alınacaklar’dan sipariş hazırlamak ve gelen malı ondan yazmak.",
      body: (
        <>
          <p>
            Stok &gt; Alınacaklar’da “Sipariş hazırla” deyin. Malzemeler en son
            alındıkları tedarikçiye göre ayrılır, her tedarikçi için bir taslak
            hazırlanır. Siparişler sekmesinden kendiniz de yazabilirsiniz.
          </p>
          <p>
            Taslağı istediğiniz kadar değiştirin; “Sipariş ver” deyince numara
            alır ve değişmez. Yazdırabilir ya da PDF olarak kaydedip tedarikçiye
            iletebilirsiniz.
          </p>
          <p>
            Mal gelince siparişin sayfasında “Mal geldi” deyin: beklenenler
            hazır gelir, yalnız farklı olanı düzeltirsiniz. Eksik gelenler
            beklenmeye devam eder; gelmeyecekse “Kalanı bekleme” deyin.
            Siparişteki malzemeler Alınacaklar’da ikinci kez istenmez.
          </p>
        </>
      ),
      keywords: ["sipariş", "tedarikçi", "alınacaklar", "satın alma", "taslak"],
      screens: ["stock", "purchase-order", "purchase-order-edit", "receive"],
      route: { view: "stock", tab: "orders" },
    },
    {
      id: "count",
      title: "Sayım yapmak",
      summary: "Raftakini saymak ve reçetelere göre eksikleri görmek.",
      body: (
        <p>
          Stok &gt; Sayım’da “Sayım başlat” deyin. Listeyi yazdırıp rafta
          doldurabilir ya da miktarları doğrudan yazabilirsiniz; yazdığınız her
          miktar kaydedilir, sayıma sonra devam edebilirsiniz. “Sayımı tamamla”
          deyince yalnız saydığınız malzemelerin stoğu düzeltilir. Eksik çıkan,
          reçetelerin açıklamadığı kullanımdır.
        </p>
      ),
      keywords: ["sayım", "eksik", "fark", "envanter"],
      screens: ["count", "stock"],
      route: { view: "stock", tab: "counts" },
    },
    {
      id: "recipes",
      title: "Reçete yazmak ve maliyeti görmek",
      summary: "Ürünün malzemeleri, porsiyon, seçenek ve maliyet.",
      body: (
        <>
          <p>
            Ürünün sayfasındaki Reçete sekmesinde malzemeleri gram, mililitre ya
            da adetle yazın. Ürün gönderilince ya da ödemesi alınınca stoktan
            düşer. Büyük porsiyon, porsiyonun malzeme katıyla çarpılır;
            isterseniz porsiyona ayrı reçete yazarsınız.
          </p>
          <p>
            Sos, hamur gibi kendiniz hazırladıklarınızı malzeme olarak ekleyip
            “İşletmede hazırlanır” deyin ve onun da reçetesini yazın. Su, kola
            gibi olduğu gibi sattıklarınız için “Olduğu gibi satılıyor, stoktan
            say” yeter.
          </p>
          <p>
            “Büyük boy”, “ekstra peynir” gibi seçeneklerin malzemesini Menü &gt;
            Seçenekler’de “Malzemeleri” düğmesiyle yazın. Menü &gt; Reçeteler
            her ürünün maliyetini ve fiyata oranını gösterir.
          </p>
          <p>
            Reçeteleriniz Excel’deyse Ayarlar &gt; İçe ve dışa aktarma’dan
            alabilirsiniz: her ürün bir satır, malzemeleri tek hücrede “Peynir |
            0,05; Domates | 0,03” gibi, malzemenin kendi birimiyle yazılır.
            Üçüncü değer fire oranıdır.
          </p>
        </>
      ),
      keywords: ["reçete", "maliyet", "porsiyon", "yarı mamul", "seçenek"],
      screens: ["menu", "product", "material"],
      route: { view: "menu", tab: "recipes" },
    },
    {
      id: "campaigns",
      title: "Kampanya yapmak",
      summary: "Öğle indirimi, mutlu saatler, 2 al 1 öde.",
      body: (
        <p>
          Kampanyalar &gt; Yeni kampanya’da indirimi, ürünleri, günleri ve
          saatleri yazın. Siparişte kendiliğinden uygulanır; bir ürüne en çok
          indirim sağlayan tek kampanya işler. Saati içinde eklenen ürün, ödeme
          sonra alınsa da kampanyalı kalır. İkram edilen ve fiyatı elle değişen
          ürün ile alkollü içecek kampanyaya girmez.
        </p>
      ),
      keywords: ["kampanya", "indirim", "mutlu saatler", "öğle menüsü"],
      screens: ["campaigns", "campaign"],
      route: { view: "campaigns" },
    },
    {
      id: "stamps",
      title: "Damga kartı kullanmak",
      summary: "9 alana 1 hediye gibi damgalar ve ödülleri.",
      body: (
        <p>
          Kampanyalar bölümünün damga sekmesinde kaç damgada hangi ürünün hediye
          olduğunu yazın. Siparişe müşteri seçin; ödeme alınınca damgaları
          işlenir. Damgalar tamamlanınca siparişin üstünde “Ödülü ekle” düğmesi
          çıkar ve hediye ücretsiz eklenir.
        </p>
      ),
      keywords: ["damga", "sadakat", "hediye", "kart", "müşteri"],
      screens: ["campaigns", "sale", "person"],
      route: { view: "campaigns", tab: "stamps" },
    },
    {
      id: "reports",
      title: "Raporları okumak",
      summary: `Satış, ödeme, ürün, ${term("waiter").toLocaleLowerCase("tr-TR")}, stok ve gün sonu raporları.`,
      body: (
        <>
          <p>
            Raporlar’da bir rapora basın, üstten tarihi ve varsa öteki
            süzgeçleri seçin. Yazdırabilir ya da Excel dosyası olarak
            kaydedebilirsiniz.
          </p>
          <p>
            Bahşiş ciroya katılmaz, ayrı görünür. İade, satışın yapıldığı güne
            değil iadenin yapıldığı güne yazılır. Satış, gece yarısını geçse de
            gün sonu alınana kadar açık olan güne sayılır.
          </p>
        </>
      ),
      keywords: [
        "rapor",
        "ciro",
        "excel",
        "en çok satan",
        `${term("waiter").toLocaleLowerCase("tr-TR")} satışı`,
      ],
      screens: ["reports", "report"],
      route: { view: "reports" },
    },
    {
      id: "papers",
      title: hasTables
        ? "Fiyat listesi, masa karekodu ve bardak etiketi"
        : "Fiyat listesi ve bardak etiketi",
      summary: hasTables
        ? "Menüyü yazdırmak, masaya karekod koymak, bardağı etiketlemek."
        : "Menüyü yazdırmak, bardağı ya da kutuyu etiketlemek.",
      body: (
        <>
          <p>
            Menü’nün üstündeki üç noktada “Fiyat listesini yazdır” vardır;
            seçenek farkları ve teslimat ücretleri de listeye yazılır. Fiyat
            değişince yeniden yazdırın.
          </p>
          {hasTables && (
            <p>
              Menünüz internette duruyorsa Masalar &gt; Salon düzeni’nde “Masa
              karekodları” deyip adresini yazın; her masaya aynı adresi açan bir
              karekod basılır. Karekod sipariş almaz, menüyü gösterir.
            </p>
          )}
          <p>
            Bardağa ya da kutuya yapışacak etiket siparişin ve ürünün “İşlemler”
            düğmesindedir: “Etiketleri yazdır”, “Etiketini yazdır”.
          </p>
        </>
      ),
      keywords: ["fiyat listesi", "karekod", "qr", "etiket", "menü yazdır"],
      screens: ["menu", "tables"],
      route: { view: "menu" },
    },
    {
      id: "backup",
      title: "Yedek almak ve geri yüklemek",
      summary:
        "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
      body: (
        <p>
          Yedek günde bir ve program kapanırken kendiliğinden alınır. Ayarlar
          &gt; Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci
          klasör seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
        </p>
      ),
      keywords: ["yedek", "geri yükle", "usb"],
      screens: ["settings"],
      route: { view: "settings", section: "backup" },
    },
  ];
};

/** The articles of a kind of business: nothing of a screen it does not have. */
const helpOf = (face: Face): readonly HelpArticle<Route>[] =>
  articlesOf(face).filter(({ id }) => {
    const module = NEEDS[id];
    return module === undefined || face.isModuleOn(module);
  });

export { helpOf };
