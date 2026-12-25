import { debtorsReport, PARTY_TEXTS } from "@handijitcom/domain-party";
import type { ReportDefinition, ReportGroup } from "@handijitcom/report";

import { cashDay, claims, dayEnds } from "./reports/cash";
import type { ReportPorts, Term } from "./reports/common";
import {
  campaigns,
  dailySales,
  dishes,
  exceptions,
  payments,
} from "./reports/sales";
import {
  channels,
  deliveries,
  kitchen,
  reservations,
  tips,
  waiters,
} from "./reports/service";
import { gifts, recipeCosts, stock, variance } from "./reports/stock";

/** Raporlar's headings: the modules that have reports, in order. */
const reportGroups = (term: Term): readonly ReportGroup[] => [
  { id: "billing", label: "Satış" },
  { id: "orders", label: "İptal, ikram ve indirim" },
  { id: "treasury", label: "Kasa" },
  { id: "party", label: term("contact.plural") },
  { id: "staff", label: term("employee.plural") },
  { id: "kitchen", label: "Mutfak" },
  { id: "delivery", label: "Paket servis" },
  { id: "reservations", label: "Rezervasyonlar" },
  { id: "inventory", label: "Stok" },
  { id: "recipes", label: "Maliyet" },
  { id: "pricing", label: term("campaign.plural") },
  { id: "loyalty", label: term("stampRule.plural") },
];

/**
 * The engine's reports (Raporlar) in the program's words: the screen, printout and Excel of each
 * come from its definition.
 */
const restaurantReports = (ports: ReportPorts): readonly ReportDefinition[] => {
  const { term } = ports;
  return [
    dailySales(term),
    payments,
    dishes,
    exceptions(term),
    cashDay(term),
    dayEnds,
    claims,
    debtorsReport({
      id: "debtors",
      group: "party",
      partyLabel: term("contact"),
      today: ports.today,
      texts: PARTY_TEXTS,
    }),
    waiters(term),
    tips,
    kitchen(term),
    deliveries(term),
    channels(term),
    reservations,
    stock(ports),
    recipeCosts(ports),
    variance(ports),
    campaigns(term),
    gifts(term),
  ];
};

export type { ReportPorts };
export { reportGroups, restaurantReports };
