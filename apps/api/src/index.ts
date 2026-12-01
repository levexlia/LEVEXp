import { buildApp } from "./app.js";
import { listenOptions } from "./listen.js";
import { currentDataFile } from "./store.js";

const app = buildApp();
const dataFile = currentDataFile();
if (dataFile) app.log.info(`player store: ${dataFile}`);
const { host, port } = listenOptions();
if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1") {
  app.log.warn(`HOST=${host}: the API has no auth; anyone who can reach this address can change the player's data`);
}
app.listen({ port, host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
