import { QuantityStepper } from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";

/** A count typed or stepped, its two buttons named after what they count. */
const Stepper = (
  props: Omit<
    ComponentProps<typeof QuantityStepper>,
    "decreaseLabel" | "increaseLabel"
  > & { readonly label: string }
): ReactElement => (
  <QuantityStepper
    {...props}
    decreaseLabel={`Azalt: ${props.label}`}
    increaseLabel={`Artır: ${props.label}`}
  />
);

export { Stepper };
