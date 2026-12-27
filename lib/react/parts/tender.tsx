import type { FormRead } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { TenderChoice } from "@handijitcom/engine-restaurant";
import {
  Alert,
  ChipGroup,
  DateField,
  Field,
  FormGridItem,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";

import { PersonField } from "./picker";
import { NO_REASON, ReasonFields, reasonOf } from "./reason-fields";

/** The ways to pay, in the order the place keeps them. */
const useTenders = (): {
  readonly tenders: readonly TenderChoice[];
  /** What a form drawn from them waits for. */
  readonly read: FormRead;
} => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<readonly TenderChoice[]>("treasury.tenders"),
    []
  );
  return { tenders: load.data ?? [], read: load };
};

/** The ways to pay, for a dialog that is nothing without them: when they cannot be read it says why and closes. */
const useTendersOr = (onClose: () => void): readonly TenderChoice[] => {
  const {
    read: { error },
    tenders,
  } = useTenders();
  useEffect(() => {
    if (error === null) return;
    // Closed first: a press that follows the message opens it anew.
    onClose();
    toast.error(error);
  }, [error, onClose]);
  return tenders;
};

/** One way to pay out of some. */
const TenderField = ({
  error,
  hint,
  label = "Ödeme türü",
  onChange,
  tenders,
  value,
}: {
  readonly tenders: readonly TenderChoice[];
  readonly value: string | null;
  readonly onChange: (id: string) => void;
  readonly label?: string;
  readonly hint?: string;
  readonly error?: string | undefined;
}): ReactElement => (
  <FormGridItem span={12}>
    <Field
      label={label}
      isRequired
      error={error}
      {...(hint === undefined ? {} : { hint })}
    >
      {(control) => (
        <ChipGroup
          {...control}
          label={label}
          options={tenders.map(({ id, name }) => ({ value: id, label: name }))}
          value={value}
          onChange={(id) => {
            if (id !== null) onChange(id);
          }}
        />
      )}
    </Field>
  </FormGridItem>
);

/** The fields a debt is refused on. */
const DEBT_FIELDS = ["contactId", "dueOn", "limitReason"] as const;

type Debt = {
  readonly contactId: string | null;
  /** Whether something was changed in it. */
  readonly isDirty: boolean;
  /** What the operations take of it. */
  readonly asked: () => Readonly<Record<string, unknown>>;
  readonly fields: (
    problem: (field: string) => string | undefined
  ) => ReactElement;
};

/** Veresiye: whose debt it is, until when, and why it may pass that customer's limit. */
const useDebt = (first: string | null): Debt => {
  const [contactId, setContact] = useState(first);
  const [dueOn, setDueOn] = useState("");
  const [limit, setLimit] = useState(NO_REASON);
  return {
    contactId,
    isDirty: contactId !== first || dueOn !== "" || limit !== NO_REASON,
    asked: () => ({
      contactId,
      dueOn: dueOn === "" ? null : dueOn,
      limitReason: limit.reasonId === null ? null : reasonOf(limit),
    }),
    fields: (problem) => {
      const over = problem("limitReason");
      return (
        <>
          <FormGridItem span={6}>
            <PersonField
              isRequired
              value={contactId}
              onChange={setContact}
              error={problem("contactId")}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <Field
              label="Ödeme tarihi"
              hint="Boş bırakılabilir."
              error={problem("dueOn")}
            >
              {(control) => (
                <DateField
                  {...control}
                  value={dueOn}
                  onChange={(event) => setDueOn(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
          {over !== undefined && (
            <FormGridItem span={12}>
              <Alert tone="warning" variant="inline">
                {over}
              </Alert>
            </FormGridItem>
          )}
          {(over !== undefined || limit !== NO_REASON) && (
            <ReasonFields
              kind="credit_limit"
              label="Limiti aşma nedeni"
              given={limit}
              onChange={setLimit}
            />
          )}
        </>
      );
    },
  };
};

export { DEBT_FIELDS, TenderField, useDebt, useTenders, useTendersOr };
