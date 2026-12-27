import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  PatternState,
  useReadOnly,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type {
  CustomFieldDefinition,
  CustomFieldValues,
} from "@handijitcom/domain-custom-field";
import {
  CustomFieldDetails,
  CustomFieldEditor,
  CustomFieldInputs,
} from "@handijitcom/domain-custom-field/react";
import { FormGridItem, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";

/** What the place itself wants to know of its customers: a birthday, an allergy, a favourite table. */
const ContactFieldEditor = (): ReactElement => {
  const { call } = useEngine();
  const isReadOnly = useReadOnly() !== null;
  const load = useLoad(
    () =>
      call<{ fields: readonly CustomFieldDefinition[] }>("party.fields.list", {
        includeArchived: true,
      }),
    []
  );
  const write = async (
    channel: string,
    input: Readonly<Record<string, unknown>>
  ): Promise<void> => {
    await call(channel, input);
    load.reload();
  };
  return (
    <ContentCard>
      <PatternState
        isLoading={load.data === null}
        error={load.error}
        onRetry={load.reload}
      >
        <CustomFieldEditor
          entity="party.contact"
          fields={load.data?.fields ?? []}
          isReadOnly={isReadOnly}
          // No paper and no file of the program carries these answers.
          hiddenSwitches={["print", "export"]}
          onCreate={(field) => write("party.fields.save", { field })}
          onUpdate={(id, version, field) =>
            write("party.fields.save", { known: { id, version }, field })
          }
          onReorder={(ids) => write("party.fields.reorder", { ids })}
          onArchive={(id, version) =>
            write("party.fields.archive", { id, version })
          }
          onRestore={(id, version) =>
            write("party.fields.restore", { id, version })
          }
        />
      </PatternState>
    </ContentCard>
  );
};

type Answers = {
  readonly fields: readonly CustomFieldDefinition[];
  readonly values: CustomFieldValues;
};

const AnswersDialog = ({
  answers: { fields, values: first },
  contact,
  onClose,
  onSaved,
}: {
  readonly contact: string;
  readonly answers: Answers;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [values, setValues] = useState(first);
  return (
    <ActionDialog
      title="Ek bilgiler"
      submitLabel="Kaydet"
      fields={fields.map(({ key }) => key)}
      isDirty={values !== first}
      onClose={onClose}
      onSubmit={async () => {
        // Only what was changed here: another window may have answered the rest meanwhile.
        await call("party.fields.write", {
          contact,
          values: Object.fromEntries(
            fields.flatMap(({ key }) =>
              values[key] === first[key] ? [] : [[key, values[key] ?? null]]
            )
          ),
        });
        onSaved();
      }}
    >
      {(errorOf) => (
        <FormGridItem span={12}>
          <CustomFieldInputs
            fields={fields}
            values={values}
            onChange={setValues}
            errors={Object.fromEntries(
              fields.flatMap(({ key }) => {
                const problem = errorOf(key);
                return problem === undefined ? [] : [[key, problem]];
              })
            )}
          />
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

/** A card's answers; a place without fields of its own sees nothing. */
const ContactAnswers = ({
  contact,
}: {
  readonly contact: string;
}): ReactElement | null => {
  const { call } = useEngine();
  const [isEditing, setEditing] = useState(false);
  const { data, isLoading, reload } = useLoad(
    () => call<Answers>("party.fields.of", { contact }),
    [contact]
  );
  if (data === null || data.fields.length === 0) return null;
  return (
    <ContentCard
      title="Ek bilgiler"
      actions={
        <WriteButton
          type="button"
          size={UISize.SMALL}
          variant={UIVariant.GHOST}
          aria-label="Düzenle: Ek bilgiler"
          // It opens with this card's answers as they are now.
          isLoading={isLoading}
          onClick={() => setEditing(true)}
        >
          Düzenle
        </WriteButton>
      }
    >
      <CustomFieldDetails
        fields={data.fields}
        values={data.values}
        isEmptyShown
      />
      {isEditing && (
        <AnswersDialog
          contact={contact}
          answers={data}
          onClose={() => setEditing(false)}
          onSaved={reload}
        />
      )}
    </ContentCard>
  );
};

export { ContactAnswers, ContactFieldEditor };
