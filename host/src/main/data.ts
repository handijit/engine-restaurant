// The host's data process (Electron's utility process).
import { serveDataProcess } from "@handijitcom/data/electron";
import { createRestaurantDataHost } from "@handijitcom/engine-restaurant/sqlite";

import { PROGRAM } from "../../program";

declare const __DOCUMENT_CSS__: string;

serveDataProcess(
  process.parentPort,
  createRestaurantDataHost({ program: PROGRAM, stylesheet: __DOCUMENT_CSS__ })
);
