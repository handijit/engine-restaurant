import { ProgramRefusalError } from "@handijitcom/app-kit";
import { sayError } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { FormGrid, toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useState } from "react";

type Problems = Readonly<Record<string, string>>;

/** Closes a dialog that is nothing without what could not be read, and says why. */
const useClosedOn = (error: string | null, onClose: () => void): void =>
  useEffect(() => {
    if (error === null) return;
    // Closed first: the next press opens it anew.
    onClose();
    toast.error(error);
  }, [error, onClose]);

/** A short action's form: its fields, and the engine's refusals under them. */
const ActionDialog = ({
  children,
  description,
  fields = [],
  isDirty,
  missing,
  onClose,
  onSubmit,
  reads = [],
  size = "compact",
  submitLabel,
  title,
}: {
  readonly title: string;
  readonly size?: "compact" | "standard";
  readonly description?: string;
  readonly submitLabel: string;
  readonly isDirty: boolean;
  /** What the dialog is drawn from: nothing is written until all of it has arrived. */
  readonly reads?: readonly FormRead[];
  /** What must be written before it can be done. */
  readonly missing?: string | undefined;
  /** Writes; a refusal is said under its field, or at the foot when it has none here. */
  readonly onSubmit: () => Promise<unknown>;
  /** After it is done, and when it is left. */
  readonly onClose: () => void;
  /** The fields the dialog shows a refusal under. */
  readonly fields?: readonly string[];
  /** The fields, each given the sentence under it. */
  readonly children: (
    problem: (field: string) => string | undefined
  ) => ReactNode;
}): ReactElement => {
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const submit = async (): Promise<void> => {
    setProblems({});
    // Enter and the button answer alike: what is missing is said, nothing is written.
    setError(missing ?? null);
    if (missing !== undefined) return;
    setSaving(true);
    try {
      await onSubmit();
      onClose();
    } catch (failure) {
      const own = (
        failure instanceof ProgramRefusalError ? failure.fields : []
      ).filter(({ field }) => fields.includes(field));
      setProblems(
        Object.fromEntries(own.map(({ field, message }) => [field, message]))
      );
      if (own.length === 0) setError(sayError(failure));
      setSaving(false);
    }
  };
  return (
    <WriteFormDialog
      isOpen
      size={size}
      title={title}
      submitLabel={submitLabel}
      isDirty={isDirty}
      isSubmitting={isSaving}
      error={error}
      reads={reads}
      onClose={onClose}
      onSubmit={submit}
      {...(description === undefined ? {} : { description })}
    >
      <FormGrid>{children((field) => problems[field])}</FormGrid>
    </WriteFormDialog>
  );
};

export { ActionDialog, useClosedOn };
