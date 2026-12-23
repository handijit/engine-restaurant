import type { TableDefinition } from "@handijitcom/data";
import {
  EMPLOYEE_MODULE,
  staffRecord,
} from "@handijitcom/domain-employee/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import { inClause, tableView } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { DUTIES, EMPLOYEE } from "@handijitcom/engine-restaurant";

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
const staffModule = (world: RestaurantWorld): OperationTable =>
  world.bridge(EMPLOYEE, employeeRecord(world));

export { staffModule };
