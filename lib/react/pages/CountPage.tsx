import { formatQuantity, parseQuantity } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  EditableGrid,
  RecordPage,
  TableCard,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  COUNT_STATUSES,
  OUTPUT,
  qtyText,
} from "@handijitcom/engine-restaurant";
import type { CountDetail } from "@handijitcom/engine-restaurant";
import {
  ConfirmDialog,
  formatDateTime,
  FormGrid,
  Input,
  toast,
} from "@handijitcom/ui";
import type { FC } from "react";
import { useRef, useState } from "react";

import { Fact, moneyText, useRun } from "../kit";
import type { Route } from "../routes";

type Line = CountDetail["lines"][number];

const folded = (text: string): string => text.toLocaleLowerCase("tr-TR");

const differenceText = ({ counted, difference, unit }: Line): string =>
  counted === null
    ? ""
    : difference === 0
      ? "Aynı"
      : `${difference > 0 ? "+" : "−"}${qtyText(Math.abs(difference), unit)}`;
const valueText = ({ value }: Line): string =>
  value === 0
    ? ""
    : `${moneyText(Math.abs(value))} ${value < 0 ? "eksik" : "fazla"}`;

/** What the count changes in money, said before it is written. */
const worthText = (short: number, over: number): string => {
  const said = [
    ...(short === 0 ? [] : [`${moneyText(Math.abs(short))} eksik`]),
    ...(over === 0 ? [] : [`${moneyText(over)} fazla`]),
  ];
  return said.length === 0
    ? " Fark yok."
    : ` Stok değerinde ${said.join(", ")} yazılacak; büyük görünüyorsa miktarları kontrol edin.`;
};

/** Sayım: what is on the shelf is typed beside what the program says; each is kept at once. */
const CountPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const { run } = useRun();
  const grid = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [now, setNow] = useState<CountDetail | null>(null);
  const [dialog, setDialog] = useState<"cancel" | "post" | "reverse" | null>(
    null
  );
  const load = useLoad(
    () => call<CountDetail>("inventory.count.detail", { count: id }),
    [id]
  );
  const count = now ?? load.data;
  const list: Route = { view: "stock", tab: "counts" };
  const back = {
    label: "Sayımlar",
    onClick: () => navigation.navigate(list),
  };
  if (count === null)
    return (
      <RecordPage
        testId="count"
        title="Sayım"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const { counted, lines, over, place, short, startedAt, status } = count;
  const isOpen = status === "open";
  const wanted = folded(search.trim());
  const shown = lines.filter(
    ({ barcode, name }) =>
      folded(name).includes(wanted) || barcode === search.trim()
  );
  /** What could not be read as a quantity is not on the count: it is put right first. */
  const complete = (): void => {
    const wrong = grid.current?.querySelector<HTMLElement>(
      "[aria-invalid=true]"
    );
    if (wrong == null) {
      setDialog("post");
      return;
    }
    wrong.focus();
    toast.warning("Önce kırmızı görünen miktarı düzeltin.");
  };
  const close = (): void => setDialog(null);
  const finish = async (
    act: "cancel" | "post" | "reverse",
    done: string
  ): Promise<void> => {
    const answer = await run(`inventory.count.${act}`, { count: id }, { done });
    close();
    if (answer === undefined) return;
    if (act === "cancel") navigation.replace(list);
    setNow(null);
    load.reload();
  };
  const said = COUNT_STATUSES.find(({ value }) => value === status);
  return (
    <>
      <RecordPage
        testId="count"
        title={[place ?? "Sayım", formatDateTime(startedAt)].join(", ")}
        status={{ label: said?.label ?? "", tone: said?.tone ?? "neutral" }}
        meta={
          isOpen
            ? `${String(counted)} / ${String(lines.length)} malzeme sayıldı`
            : `${String(counted)} malzeme sayıldı`
        }
        back={back}
        {...(isOpen
          ? {
              nextStep: {
                label: "Sayımı tamamla",
                isWrite: true,
                onClick: complete,
              },
            }
          : {})}
        actions={[
          {
            id: "print",
            label: isOpen ? "Sayım listesini yazdır" : "Sayımı yazdır",
            onSelect: () => print({ output: OUTPUT.countSheet, record: id }),
          },
        ]}
        secondaryActions={[
          ...(isOpen
            ? [
                {
                  id: "cancel",
                  label: "Sayımdan vazgeç",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("cancel"),
                },
              ]
            : []),
          ...(status === "posted"
            ? [
                {
                  id: "reverse",
                  label: "Sayımı geri al",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("reverse"),
                },
              ]
            : []),
        ]}
        tabs={[
          {
            id: "lines",
            label: "Malzemeler",
            frame: "cards",
            content: (
              <>
                <ContentCard title="Sonuç">
                  <FormGrid>
                    <Fact
                      label="Eksik çıkan"
                      value={moneyText(Math.abs(short))}
                    />
                    <Fact label="Fazla çıkan" value={moneyText(over)} />
                    <Fact
                      label="Farklı çıkan malzeme"
                      value={String(
                        lines.filter(({ difference }) => difference !== 0)
                          .length
                      )}
                    />
                  </FormGrid>
                </ContentCard>
                <TableCard
                  title="Malzemeler"
                  toolbar={
                    <Input
                      aria-label="Malzeme ara"
                      placeholder="Malzeme adı ya da barkod"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                  }
                >
                  <div ref={grid}>
                    <EditableGrid<Line>
                      label="Sayılan malzemeler"
                      rows={shown}
                      rowKey={(line) => line.id}
                      isReadOnly={!isOpen}
                      empty={{
                        title:
                          lines.length === 0
                            ? "Sayılacak malzeme yok."
                            : "Bu adla malzeme yok.",
                      }}
                      onChange={async (changes) => {
                        for (const { rowKey, value } of changes)
                          setNow(
                            await call<CountDetail>("inventory.count.set", {
                              count: id,
                              material: rowKey,
                              counted: value,
                            })
                          );
                      }}
                      columns={[
                        {
                          key: "name",
                          label: "Malzeme",
                          width: "minmax(180px, 1fr)",
                          isRowHeader: true,
                          render: ({ name }) => name,
                        },
                        {
                          key: "expected",
                          label: "Kayıtlı",
                          width: "140px",
                          align: "end",
                          render: ({ expected, unit }) =>
                            qtyText(expected, unit),
                        },
                        {
                          key: "counted",
                          label: "Sayılan",
                          width: "140px",
                          align: "end",
                          render: ({ counted: there, unit }) =>
                            there === null ? "" : qtyText(there, unit),
                          edit: {
                            text: ({ counted: there }) =>
                              there === null
                                ? ""
                                : formatQuantity(there as never, 3),
                            parse: (text) => {
                              if (text.trim() === "") return { value: null };
                              const value = parseQuantity(text);
                              return value === null || value < 0
                                ? { error: "Miktarı sayı olarak yazın." }
                                : { value };
                            },
                          },
                        },
                        {
                          key: "difference",
                          label: "Fark",
                          width: "120px",
                          align: "end",
                          render: differenceText,
                        },
                        {
                          key: "value",
                          label: "Farkın değeri",
                          width: "170px",
                          align: "end",
                          render: valueText,
                        },
                      ]}
                    />
                  </div>
                </TableCard>
              </>
            ),
          },
        ]}
      />
      <ConfirmDialog
        isOpen={dialog === "post"}
        variant="neutral"
        title="Sayım tamamlansın mı?"
        description={`${String(counted)} malzemenin stoğu saydığınız miktara getirilir. Saymadıklarınız olduğu gibi kalır.${worthText(short, over)}`}
        confirmLabel="Sayımı tamamla"
        onClose={close}
        onConfirm={() => finish("post", "Sayım tamamlandı, stok düzeltildi.")}
      />
      <ConfirmDialog
        isOpen={dialog === "cancel"}
        variant="destructive"
        title="Sayımdan vazgeçilsin mi?"
        description="Yazdığınız miktarlar stoğa işlenmez."
        confirmLabel="Vazgeç ve kapat"
        onClose={close}
        onConfirm={() => finish("cancel", "Sayımdan vazgeçildi.")}
      />
      <ConfirmDialog
        isOpen={dialog === "reverse"}
        variant="destructive"
        title="Sayım geri alınsın mı?"
        description="Sayımın stoğa yazdığı farklar geri alınır."
        confirmLabel="Sayımı geri al"
        onClose={close}
        onConfirm={() => finish("reverse", "Sayım geri alındı.")}
      />
    </>
  );
};

export { CountPage };
