import type { TableDefinition } from "@handijitcom/data";
import {
  EMPLOYEE_MODULE,
  staffRecord,
} from "@handijitcom/domain-employee/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  inClause,
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { DUTIES, EMPLOYEE, TIP_RULES } from "@handijitcom/engine-restaurant";
import type { TipRule, TipState } from "@handijitcom/engine-restaurant";
import { z } from "zod";

import { accept, id, kurus, nothing, written } from "../input";
import type { RestaurantWorld } from "../world";

const STAFF_TABLE = EMPLOYEE_MODULE.tables.find(
  ({ name }) => name === "employee_staff"
) as TableDefinition;

const LABEL_OF = new Map<unknown, string>(
  DUTIES.map(({ label, value }) => [value, label])
);
/** The duty as the card's title says it, for a column. */
const DUTY_SQL = `CASE t.title ${DUTIES.map(
  ({ label, value }) => `WHEN '${label}' THEN '${value}'`
).join(" ")} END`;

/**
 * A person of the staff: domain-employee keeps the card, whose title is the duty as it is read
 * (`Garson`). The list is read here, for the duty's filter and the phone in the search.
 */
const employeeRecord = ({
  data,
  services: { employee, party },
}: RestaurantWorld): RecordService => {
  const card = staffRecord(data, employee, { contacts: party.contacts });
  const view = tableView(data, {
    table: STAFF_TABLE,
    joins: "JOIN party_contact c ON c.id = t.contact_id",
    select: `t.name AS name, ${DUTY_SQL} AS duty, NULLIF(c.phone_e164, '') AS phone,
      t.status = 'active' AS active`,
    booleans: ["active"],
    sorts: { name: "t.name_sort" },
    filters: {
      active: "(t.status = 'active')",
      duty: (value) => inClause(DUTY_SQL, value),
    },
    search: "(t.search || ' ' || c.search)",
  });
  return {
    ...card,
    ...view,
    // An import knows a person again by their phone.
    find: (_field, value) =>
      (
        data.db
          .prepare(
            `SELECT s.id AS id FROM employee_staff s JOIN party_contact c ON c.id = s.contact_id
              WHERE c.phone_e164 = ? AND s.deleted_at IS NULL`
          )
          .all(value) as { id: string }[]
      ).map(({ id }) => id),
    save: ({ values, ...save }, previous) => {
      const { duty, ...rest } = values;
      return card.save(
        {
          ...save,
          values: {
            ...rest,
            ...(duty === undefined ? {} : { title: LABEL_OF.get(duty) }),
          },
        },
        previous
      );
    },
  };
};

/** `staff`: who works here and what they do. */
const staffModule = (world: RestaurantWorld): OperationTable => {
  const {
    bridge,
    data,
    days,
    operations,
    services: { answered },
    tips,
  } = world;
  return {
    ...bridge(EMPLOYEE, employeeRecord(world)),
    ...operationTable(operations, "staff", {
      "staff.tips.state": operation({
        input: nothing,
        run: (): TipState => ({
          waiting: tips.waiting(),
          staff: data.db
            .prepare(
              `SELECT id, name FROM employee_staff WHERE status = 'active' AND deleted_at IS NULL
                ORDER BY name_sort, id`
            )
            .all() as TipState["staff"],
          shares: (
            data.db
              .prepare(
                `SELECT s.id AS id, e.name AS name, s.amount AS amount, s.worked_min AS minutes, s.at AS at,
                    EXISTS (SELECT 1 FROM restaurant_tip_share r WHERE r.reverses_id = s.id) AS isReversed
                  FROM restaurant_tip_share s JOIN employee_staff e ON e.id = s.staff_id
                  WHERE s.business_day_id = ? AND s.reverses_id IS NULL ORDER BY s.at DESC, e.name_sort, s.id`
              )
              .all(days.state().open?.id ?? "") as (Omit<
              TipState["shares"][number],
              "isReversed"
            > & { isReversed: number })[]
          ).map((row) => ({ ...row, isReversed: row.isReversed === 1 })),
        }),
      }),
      "staff.tips.distribute": operation({
        input: z.object({
          rule: z.enum(TIP_RULES.map(({ value }) => value) as [TipRule]),
          amount: kurus,
          people: z
            .array(
              z.object({
                staff: id,
                minutes: z
                  .number()
                  .int()
                  .min(0)
                  .max(1_440)
                  .nullable()
                  .optional(),
              })
            )
            .min(1, "En az bir çalışan seçin.")
            .max(200),
          accept,
        }),
        write: true,
        run: ({ accept: yes, amount, people, rule }) => ({
          shares: answered(yes, () => tips.distribute(rule, amount, people)),
        }),
      }),
      "staff.tips.takeBack": operation({
        input: z.object({ share: id, reason: written }),
        write: true,
        run: ({ reason, share }) => {
          tips.takeBack(share, reason);
          return {};
        },
      }),
    }),
  };
};

export { staffModule };
