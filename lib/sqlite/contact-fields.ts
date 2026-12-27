import {
  customValuesPatch,
  parseCustomValues,
  validateCustomValues,
} from "@handijitcom/domain-custom-field";
import type {
  CustomFieldDefinition,
  CustomFieldId,
  CustomFieldInput,
  CustomFieldValues,
} from "@handijitcom/domain-custom-field";
import {
  createCustomFieldStore,
  customValueTaken,
  reindexCustomValues,
} from "@handijitcom/domain-custom-field/sqlite";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

import { RESTAURANT_TABLE } from "./schema";

const ENTITY = "party.contact";
const PROFILES = "restaurant_contact_profile";

type Profile = {
  readonly id: string;
  readonly version: number;
  readonly custom_json: string;
};

/** What the place itself wants to know of a customer: its fields, and each card's answers. */
type ContactFields = {
  readonly list: (includeArchived?: boolean) => CustomFieldDefinition[];
  readonly save: (
    field: Readonly<Record<string, unknown>>,
    known: { readonly id: string; readonly version: number } | null
  ) => CustomFieldDefinition;
  readonly reorder: (ids: readonly string[]) => void;
  readonly archive: (id: string, version: number) => void;
  readonly restore: (id: string, version: number) => void;
  readonly of: (contact: string) => CustomFieldValues;
  /** Writes the answers given; those left out stay as they are. */
  readonly write: (
    contact: string,
    values: Readonly<Record<string, unknown>>
  ) => { readonly errors: Readonly<Record<string, string>> | null };
  /** The answers of a card that goes join those of the one that stays, which keeps its own. */
  readonly merge: (from: string, to: string) => void;
};

const createContactFields = (data: DataContext): ContactFields => {
  const fields = createCustomFieldStore(data);
  const profiles = createStore<Profile>(data, RESTAURANT_TABLE.contact_profile);
  const profileOf = (contact: string): Profile | undefined =>
    data.db
      .prepare(
        `SELECT id, version, custom_json FROM ${PROFILES} WHERE contact_id = ? AND deleted_at IS NULL`
      )
      .get(contact) as Profile | undefined;
  const of = (contact: string): CustomFieldValues =>
    parseCustomValues(profileOf(contact)?.custom_json ?? "{}");
  const list: ContactFields["list"] = (includeArchived = false) =>
    fields.list({ entity: ENTITY, includeArchived });
  const put = (contact: string, values: CustomFieldValues): void => {
    const known = profileOf(contact);
    const patch = customValuesPatch(list(), values);
    if (known === undefined)
      profiles.insert({ contact_id: contact, ...patch } as never);
    else profiles.update(known.id, known.version, patch as never);
  };
  const settled = ({
    field,
    reindex,
  }: ReturnType<typeof fields.archive>): CustomFieldDefinition => {
    if (reindex) reindexCustomValues(profiles as never, list());
    return field;
  };
  return {
    list,
    save: (field, known) =>
      settled(
        known === null
          ? fields.create({ ...field, entity: ENTITY } as CustomFieldInput)
          : fields.update(known.id as CustomFieldId, known.version, field)
      ),
    reorder: (ids) => {
      fields.reorder(ENTITY, ids as CustomFieldId[]);
    },
    archive: (id, version) => {
      settled(fields.archive(id as CustomFieldId, version));
    },
    restore: (id, version) => {
      settled(fields.restore(id as CustomFieldId, version));
    },
    of,
    write: (contact, values) => {
      const previous = of(contact);
      const all = { ...previous, ...values };
      const checked = validateCustomValues(list(), all, {
        previous,
        isTaken: (field, value) =>
          customValueTaken(data.db, {
            table: PROFILES,
            column: "custom_json",
            field,
            value: value as string,
            exceptId: profileOf(contact)?.id ?? "",
          }),
      });
      if (!checked.ok) return { errors: checked.errors };
      put(contact, checked.values);
      return { errors: null };
    },
    merge: (from, to) => {
      const gone = profileOf(from);
      if (gone === undefined) return;
      profiles.remove(gone.id, gone.version);
      put(to, { ...parseCustomValues(gone.custom_json), ...of(to) });
    },
  };
};

export type { ContactFields };
export { createContactFields };
