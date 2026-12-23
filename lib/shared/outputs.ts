/** The engine's printed outputs (engine document section 6.2). */
const OUTPUT = Object.freeze({
  kitchenTicket: "kitchen-ticket",
} as const);

/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  [OUTPUT.kitchenTicket]: "Mutfak fişi",
});

export { OUTPUT, OUTPUT_NAMES };
