# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [1.1.3] - 2027-01-02

### Changed

- Needs app-kit 8.40.1, ui 4.36.3, domain-treasury 3.21.2 and domain-commercial-document 2.32.2.

### Fixed

- A long name, address, note or list of dishes takes a second line in every list and record with amounts: bills, the
  menu, recipes, what is to be bought, orders, goods received, people, deliveries, an account's debts and Kasa
  hareketleri. At 1280 pixels the amounts beside it stay in the window.

## [1.1.2] - 2026-12-31

### Fixed

- The page the program opens on had a second tab as soon as its own menu item was pressed ("Masalar", "Satış"), at every
  start: the tabs' rule was taken before the file said which kind of business it is.
- Yardım and the tours say "üç nokta" where they said a button named "İşlemler", which bears no word.

## [1.1.1] - 2026-12-31

### Fixed

- The guided tours of the order, its payment, its cancellation and the stamps passed over their steps on the sale screen
  in silence while a table's order was open in a tab behind it: they pointed at that one. They look on view alone.

## [1.1.0] - 2026-12-31

### Changed

- **What is sold after the day's end was written to tomorrow's date** and missing from today's reports. It is of the day
  it is sold on now, and that date is closed once more; Bugün and the day's orders show the whole of it. The step brings
  the tills each closed day counted along; no figure of a closed day changes.
- **"Mutfağa gönder" sends the main course too.** It was held back until the starter was served, and nobody was told.
  Only what is marked "Beklet" waits, and its own button says "Ana yemek: Mutfağa gönder".
- **A cancelled order asks what became of the money taken**: "Geri verdim" or "Hesabında kalsın"; none is chosen
  beforehand. It was refused until every payment had been taken back one by one. A reason is asked only when something
  had been sent. Of a dish that took its material it asks whether it was made: made, it is waste; not made, it
  goes back to the stock.
- **Money that looks wrong is asked about instead of refused**: more than the till holds by what is written, more taken
  than the customer owes, a count 1.000 TL or more off. Pressing the button once more is the yes (domain-treasury 3.19).
- **No paper but the statement says what a customer owes besides.** An order's slip and an invoice say what this sale is,
  what was paid of it and what is left of it. A paper printed before is printed again as it was.
- Every list and the statement open on every day, the newest first; the orders of Kasa opened on today's. "Göster"
  beside the day end's open orders opens those alone.
- Kasa has one tab "Kurallar" for the ways to pay and the reasons.
- **What is off the whole order is "İskonto"**, an amount or a share, on the order and in Kasa's list. A share is worked out
  again as the order changes, over the delivery fee too; an amount stays. Every paper says "Ara toplam", "İskonto (%10)" and
  the total. It took the place of "Hepsine indirim yap", which wrote it on each line; what was written so is kept as it was.
- **The screens stay open in tabs** over a bar of the day's figures (app-kit 8.34); each figure opens its own list. A dialog
  that saved is not left open behind, and a deleted record's tab goes back to its list.
- **The lists say what a row is without opening it**: what was ordered, paid and left, the courier, the phone, what a customer
  spent so far, what came from a supplier. No amount is written as "0,00".
- The statement has the kind, the number and what was ordered or how it was paid in columns of their own, on the screen, on
  paper and in the Excel file.
- A file is named after whose it is, the paper and its number or day ("ayse-yilmaz-hesap-dokumu-2026-12-22").
- Kasa's orders are chosen by a period; the page's words no longer push its tabs. "Ödenen" stands between "Tutar" and "Kalan",
  in sight on the smallest window.
- F4, F5 and F8 say why they do nothing.
- Cancelling a line starts at one, not at all of it. Paket servis opens on "Tümü".
- The size budget of `/react` is 129.44 kB, 1 % above the measured 128.15 kB.
- Needs app-kit 8.36.6, ui 4.34.4, report 1.9.1, devices 1.2, engine-kit 2.33, domain-party 1.28, domain-treasury 3.21.1,
  domain-stock 2.9, domain-commercial-document 2.32, domain-employee 1.11, domain-scheduling 1.9 and React 19.2.

### Added

- **What was done by mistake is undone**: a cancelled order (its dishes, materials, stamps and money come back, the kitchen
  is told again), a refund, a payment of an open order ("Alınan ödemeler"), a customer's payment on their page, and a
  deleted dish or menu ("Silinen ürünler"). No row is erased; what is written against it is of the day it is done on.
- **"Borç yaz"** on a customer's page: a debt that comes from no order. It is corrected or deleted from its row in the
  statement; what was collected of it is asked about.
- "Paket sipariş al" and "Rezervasyon al" on a customer's page, with the customer filled in.
- The IBANs of Ayarlar › Firma on invoices and statements.
- **The last day's end is taken back** ("Geri al" on its row): the day is open again, the count and the difference it
  wrote go, and closed anew it has a paper of its own. Refused once something was sold after it.
- A payment by dish keeps which dishes it was for: they say "Ödendi" and are not offered again.
- The database step adds `restaurant_payment.items_json` and `restaurant_consumption.void_id`,
  `restaurant_order.off_rate` and `off_amount`, and `restaurant_order_line.order_off`; no figure changes.

### Fixed

- An order left on account said "Ödeme alındı" and "Ödendi": it says "Veresiye yazıldı" and "Veresiye".
- A count says what it changes in money before it is written, and does not finish while a quantity cannot be read.
- A dish of 0 TL is warned of on its card and in the list.
- The day's end says what tips are in the till beside its sum.
- An error in a dialog goes once what it is about is put right.
- "Birleştir" closes as a card in it is opened; its page was come back to with the dialog over it.
- A list is no longer taken for filtered after its filters were taken back by hand (Malzemeler, Kasa hareketleri).
- A barcode read with the keyboard in the customer's box was written into it and said nothing. The box keeps what it held and the
  screen gets the code (devices 1.2).
- On the kitchen's screen three messages "Hazır." with "Geri al" lay over the buttons pressed next for 15 seconds. The last one
  stands alone and names the dish; a dish marked ready by mistake has "Hazır değil" on its row, one
  marked served has "Servis edilmedi" among its actions on the order.
- A supplier's statement read as a customer's: what they billed stood under "Ödenen" with a minus. Its columns say "Ödenen",
  "Alacak" and "Kalan", on the screen, on paper and in Excel.

## [1.0.7] - 2026-12-28

### Fixed

- **The invoice of an order with a line at 0 % VAT could not be issued**: GİB's reason ("KDV istisna kodu") was required
  and there was nowhere to write it. "Faturayı kes" asks for it once, for every line that has none; none is
  suggested. A card at 0 % may say it beforehand, beside its VAT rate, and "KDV istisna kodu" of a draft writes it line
  by line (domain-commercial-document 2.28).
- What still waits for a contact follows their card, in the step that saves it: the name, address, tax number, e-mail and phone of an
  invoice's or a supplier order's draft, and the name on a table kept. It kept the old
  values, and an invoice could be issued to them.
- The same as two cards are made one, and each has their own again as it is taken back, also when the card that stayed
  was renamed meanwhile. What was issued or finished says what it said, and what is written otherwise by hand stays.
- A return's invoice says the card as it is that day.
- A file of an earlier version is put right once, as it is opened: only what the journal proves was the card's own.
- A barcode scanned the moment the order screen shows is sold; it was lost without a word (devices 1.1.1).

## [1.0.6] - 2026-12-27

### Fixed

- Nothing is saved from what is still on its way: every dialog waits for what it is drawn from and says "Bilgiler
  okunuyor."; what could not be read is said there with "Yeniden dene" (app-kit 8.27).
- "Yeni paket sipariş": another customer chosen starts their own address, zone, fee and minutes; those chosen for the
  customer before stayed, and the customer's last order was shown until the new one was read.
- "Ek bilgiler" writes only the answers changed in it; a box answered meanwhile in another window was written over.
- "Seçeneklerin malzemesi": an option saved before another was refused is not written a second time, and one changed
  meanwhile in another window is refused with its reason instead of being written over.
- "Sayım başlat" asks which depot also while the depots are being read; it started the main depot's count.
- "Geri al" of an import leaves what is used by then, as "Sil" does, and says why: a customer or supplier on an order,
  a reservation or a paper, a dish in a menu, a material in a recipe.
- A material on a supplier's order still to come, or in a count under way, is not deleted: what came could not be
  received and the count could not be finished.
- A dish whose material was deleted that way is sold again, and "Reçeteler" opens; the kitchen was told "Malzeme
  bulunamadı."
- "Ödeme al" and "Tahsil et" say why they do not open when the ways to pay cannot be read.

### Changed

- `recipes.option.save` takes `before`, the lines the dialog was opened with.
- Needs app-kit 8.27, config 1.10, data 2.20, domain-stock 2.8.1, domain-treasury 3.18.3 and domain-employee 1.8.1 (its migration step 5).

## [1.0.5] - 2026-12-27

### Fixed

- "Gün sonu" and "Bugün" open at once in a place that has not closed a day for years: the open day's orders and
  payments are read once instead of up to four times. What they say, and what a closed day keeps, is the same.
- "Faturalar" answers at once by every filter and order among tens of thousands: "e-Belgesi girilmemiş" is asked of
  the documents themselves, and no longer of every invoice's customer and debt.
- While a table goes to its square no other square is taken.

## [1.0.4] - 2026-12-26

### Fixed

- An action chosen in a menu is seen to be at work too: ⋯ of an order, of its lines and of a packet turns until the
  answer and takes no other action ("Servis edildi", "İkramı kaldır", "Etiketleri yazdır", "Geri döndü"), and so does
  the row of a reservation. "Yazdır" and "Excel" of a statement, a receipt opened from its row, "İade faturası
  hazırla", "Sayım başlat" and "Fiyat listesini yazdır" say it as well.
- While a table goes to the square chosen for it, its hall is pale until it stands there.

## [1.0.3] - 2026-12-26

### Fixed

- A button that does its work by the press alone says it is at work until the answer and takes no second press:
  "Hesap yazdır", "Adres fişi yazdır", "Mutfağa gönder", "Hazırlar servis edildi", "Ödülü ekle", "Aynısını ekle",
  "Faturayı kes" and every "Yazdır". Two presses of "Hesap yazdır" on a slow computer printed the bill twice, and
  nothing on the screen said that the first was taken. F5 and F8 press the same buttons.
- A dish pressed and not yet on the order is marked, and the number between "−" and "+" follows each press at once;
  quick presses are still all counted.

## [1.0.2] - 2026-12-26

### Fixed

- Everything that waits on Bugün can be seen: past the tenth line "Daha fazla göster" brings the rest. Of each
  kind (late dishes, late packets, guests, late debts) only five were listed and nothing said so.
- Bugün, Gün sonu and Paket servis find the packets that are going on by themselves; they read every order there
  ever was, a third of a second and more after a year.
- "Paket servis", "Garson performansı", "Kampanya etkisi" and "Kart alacakları ve komisyon" answer in time over years:
  an order's sum and its campaigns are read from an index alone (migration step 2). "Gün sonu kasa özeti" does too:
  report 1.8.2 reads a grouped report's rows once.
- Late packets stand by the hour they were promised for, the earliest first.
- A debt late in part is one badge in "Hesap durumu", its late part in red beside it.
- The statement on the screen starts with what was owed before its first day, "Önceki dönemden devreden", as the
  printed one does; the first movement's balance had no beginning.
- A day that is over keeps its papers and its marks. An invoice cancelled on a later day stays on the statement of
  its own day and has a line on the day it was cancelled, "Fatura … iptal edildi"; it vanished from its own.
- A dish of a day that was closed is not marked ready or served any more: the kitchen's screen left open wrote
  the hour of the next day on it, and changed "Mutfak süreleri" of its own.

### Changed

- The reports that opened on every day there is open on this month, as the others do; the period is cleared for all.
- Gün sonu is one screen (domain-treasury 3.18): the count, the difference as it is typed, a reason only where
  something differs, one button.

## [1.0.1] - 2026-12-26

### Fixed

- A debt late in part says so wherever it is told: "1.000,00 TL borç, gecikmiş 300,00 TL (5 gün)" on Bugün, among the
  debtors and in the customer's "Hesap durumu". The whole debt was shown as late.
- The debtors' list says how many days a debt is late beside what is owed, once, no longer in the payment day's column.
- A table named by a word and a number ("Masa 10", "Bahçe 10") stays on one line in a window of 1280; a longer
  name goes on to the next.

### Changed

- app-kit from 8.23.2, whose frame takes Ctrl+N by itself.

## [1.0.0] - 2026-12-26

### Added

- The engine's frame: its entries, the settings table, the shared operations (settings, first
  start, search, transfer, sample, reports, outputs), the program shell and the host.
- The kind of business (restaurant, café, fast food), chosen once at the first start: it says the
  program's words, its modules, its first page and its ready lists.
- The business day, which opens by itself and goes on past midnight until it is closed; the reasons
  and the audit of what is voided, given free or made cheaper; the staff by their duty.
- Menü: products with their portions, options, allergens and "Tükendi" for the day, menus at one
  price, ready notes and the places orders are made; alcohol is never part of a menu.
- VAT is not asked line by line: a sale, an order to a supplier and a delivery have it at their end, a
  rate each. On what is bought the rate and the VAT are put there as the supplier's invoice has them;
  the debt, the payment and what the goods cost follow it.
- A card's VAT rate may be empty: it is then the company's (Ayarlar, Firma), an alcoholic drink's or a
  material's (Menü, Kurallar). The rate stands under the card's closed "Diğer bilgiler".
- Ctrl+N presses the open screen's button for a new record, also where it is called otherwise
  ("Sayım başlat", "Hızlı satış").
- The payments, the campaigns and the list of orders are added up from their indexes, so that they
  open over years of orders as well.
- What is written by hand is changed in its cell, in every list and table; a record's name opens it.
- The ready lists of each kind of business: halls, option groups, notes, reasons and, switched off,
  example campaigns; a café has a barista where a restaurant has a waiter.
- A group's course: at a table a main course waits until the starter is served.
- Two cards of one customer are made one after it is said which stays, how many records and what
  balance move. "Birleştirmeyi geri al" makes them two again, each with what was its own, until something
  new is written for the one that stayed. The customers' list says the last order.
- Masalar: halls and their tables on a plan, added many at once and moved on it.
  A table or a hall no longer used is taken off the plan and put back; its name stays in the old
  orders, and one with an open check or a reservation to come stays until that is settled.
- The order: opened by its first dish at a table or at the counter, sent to the kitchen, held back by
  course, voided, given free, discounted and repriced with a reason, moved, split off and merged.
- A packed product sold by its barcode, read anywhere on the sales screen or typed into the search;
  what a customer ordered last added again at today's prices, without what is not sold today.
- Guests who have not confirmed their reservation are marked to be called some hours before it. A new
  reservation starts with 20:00, and with no hour once that has passed.
- The place adds fields of its own to its customers' cards: filled on the card, shown in the list,
  searched, and kept when two cards are made one.
- A number typed on the sales screen is how many of the next product are added.
- The kitchen's slip on each place's printer with a backup printer, the slips no printer took, and
  Mutfak ekranı with what waits at each place.
- Depots: a material is kept in one, goods are put in one, carried between them lot by lot, and each
  depot is counted for itself; with a single depot nobody is asked which. A new material may be
  written with what there is of it at the start, by hand or from a spreadsheet.
- Orders to the suppliers: prepared from what ran low, one for each supplier, printed, received in
  parts and closed by themselves; what is on its way is not asked for again.
- A spreadsheet brings recipes too, a dish and its materials by their names, and with a customer the
  address the orders are brought to; a new customer is asked for it on the same form.
- A place's slips come out of another printer for a kind of order; a delivery zone tells apart two
  neighbourhoods of one name by the district and the city.
- Mutfak ekranı in a window of its own for a second monitor: what the till sends stands there at once,
  and what is ready there is ready at the till.
- Payment: the whole order or a part of it, divided by person, dish or amount, in cash, by card, meal
  card, transfer or on account, with the change and the tips; the bill printed again as a second one
  when something was added. No paper of the program is a fiscal document, and each says so.
- Kasa: the orders, the till's movements, the tips shared out, the ways to pay, the drawer; a payment
  put right while its day is open, a refund written on the open day with the old day left as it is.
- Müşteriler: accounts, debts with their day, statement, collection, two cards made one; invoices and
  return invoices with the e-document file, numbered under their own series.
- An invoice cut to the wrong customer or by mistake is cancelled: it stays in the list as "İptal", the
  order, its payments and the stock stay as they are, and the order is invoiced again, to its customer or
  to another one while the debt stays with the order's. A return invoice is only for what came back.
  A customer who came to an unnamed order with the invoice goes when it is cancelled, unless
  they have a debt or stamps of the order by then.
- No list, search or board reads the whole of a table that grows with the years (`watchScans`).
- Paket servis: an order by phone with the customer's address, the zone found from the neighbourhood
  with its fee, least amount and minutes, a reason for an address outside every zone; given to a
  courier with others, delivered with its payment, or come back; the address slip, and one the
  customer fetches. The fee is a line of its own, only for an order that is brought to an address.
- The couriers' accounts: the cash of the doors stays with the courier until it is handed over; the
  change they left with, what is short or over, and a settlement taken back.
- Rezervasyonlar: tables kept for a guest at an hour, once; shown on the plan before it, seated as
  an order, confirmed by a WhatsApp text the user sends, and the day's list on paper.
- Kampanyalar: a percent, a price or "2 al 1 öde" by days, hours and dates, taken off by itself; one
  campaign on a line, the best for the guest, kept by what was ordered in its hours. Alcohol, option
  differences, what is given free and what was priced by hand stay out.
- Stok: materials with the units they are bought in, their critical level and dates; deliveries that
  make the debt to a supplier or are paid at once, sent back in part or taken back whole; waste with
  its reason, a stock put right by hand, a count kept line by line, and what is to be bought.
- Reçeteler: what a dish, a portion, an option or something made in the kitchen uses, in grams and
  millilitres, and what it costs beside its price. A dish takes its materials when it is sent, once; a
  sale never waits for the stock, and what is past its date is never used.
- Damga kartı in a café and a fast food place: stamps by what is paid, a gift from a full card.
- The count, the recipe and the shopping list on paper.
- Gün sonu: what is still open is told first, the drawer counted, the card machine's and the till's
  own totals compared when they are typed in; a closed day stays as it is. What was taken by card
  waits under Kart alacakları until the bank pays it.
- Bugün: the day in tiles, what waits, and a new place's first steps.
- Raporlar: reports on sales, payments, dishes, exceptions, staff, tips, the kitchen, delivery,
  reservations, stock, recipes, campaigns, gifts, debts and the till, on paper and in Excel.
  A day gone by stays as it was: a dish or a stamp given back later is of the day it came back on, and a
  commission, a kitchen's target and a material's cost are those of that day. Money collected and given
  back later is seen on both days. What is written past midnight is of the business day it belongs to.
- The price list, the labels of cups and boxes, and a code for each table that opens the menu.
- Ctrl+K finds a guest, a dish, a table, an order's number, a material and an invoice; F2–F9 open the
  sale, delivery, tables and till and send, bill and pay the order on the screen.
- A guided tour for each main task, those of the kind of business alone, and sample data for each.
- "Geri al" beside a message takes back that change and no other.
- The cards and accounts of domain-party; a merge of two cards moves every row that names the one
  that goes, and a test proves it over the file's own tables (`auditPartyMerge`).
- Locked rows (`write-lock.ts`): a closed day or an approved period stays as it is, whoever writes, the
  undo among them; a sector adds its own (`sector.locks`).
- Requires @handijitcom/engine-kit ^2.24.0, @handijitcom/app-kit ^8.16.0 and
  @handijitcom/doc-template ^1.7.0.
- Ayarlar › Belge seçenekleri: the logo, the phone and a note under what the guest or a supplier gets;
  a printed paper keeps what it was printed with. Görünüm (text size) and "Tüm verileri sil" are app-kit's.
- The acceptance of the built program: the main tasks inside their clicks, the scenarios on a computer
  without internet, every import from .csv and .xlsx, the data moved to another computer, the design
  gates; two hundred random worlds of a restaurant and of a café; a year of two thousand orders a day.
