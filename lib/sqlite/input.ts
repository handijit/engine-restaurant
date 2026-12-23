import { z } from "zod";

/** An operation that asks for nothing. */
const nothing = z.object({}).optional();

export { nothing };
