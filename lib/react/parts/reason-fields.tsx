import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { ReasonKind } from "@handijitcom/engine-restaurant";
import { ChipGroup, Field, FormGridItem, Input } from "@handijitcom/ui";
import type { ReactElement } from "react";

import type { Page } from "../kit";

/** A reason of the list with what is added to it, as the operations take it. */
type Given = { readonly reasonId: string | null; readonly note: string };

const NO_REASON: Given = { reasonId: null, note: "" };

/** What an operation is given of it. */
const reasonOf = ({
  note,
  reasonId,
}: Given): { readonly reasonId: string; readonly note: string } => ({
  reasonId: reasonId ?? "",
  note,
});

/** Why something is done: one of the reasons of its kind, and a sentence beside it. */
const ReasonFields = ({
  error,
  given,
  isRequired = true,
  kind,
  label = "Neden",
  onChange,
}: {
  readonly kind: ReasonKind;
  readonly given: Given;
  readonly onChange: (given: Given) => void;
  readonly label?: string;
  /** Default true. */
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
}): ReactElement => {
  const { call } = useEngine();
  const reasons = useLoad(
    () =>
      call<Page<{ id: string; label: string }>>("core.reason:list", {
        filters: { kind: [kind] },
        limit: 100,
      }),
    [kind]
  );
  return (
    <>
      <FormGridItem span={12}>
        <Field label={label} isRequired={isRequired} error={error}>
          {(control) => (
            <ChipGroup
              {...control}
              label={label}
              options={(reasons.data?.rows ?? []).map((row) => ({
                value: row.id,
                label: row.label,
              }))}
              value={given.reasonId}
              onChange={(reasonId) => onChange({ ...given, reasonId })}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={12}>
        <Field label="Açıklama">
          {(control) => (
            <Input
              {...control}
              value={given.note}
              maxLength={200}
              onChange={(event) =>
                onChange({ ...given, note: event.target.value })
              }
            />
          )}
        </Field>
      </FormGridItem>
    </>
  );
};

export type { Given };
export { NO_REASON, ReasonFields, reasonOf };
