// Builds the app the way Compute's deploy does: the Vite client bundle is
// placed inside the service tree (server/src/static) so it ships with it, and
// the Express server runs from its source beside the service declaration.
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
execSync(
  "npm run build -w client -- --outDir ../server/src/static --emptyOutDir",
  { cwd: root, stdio: "inherit" },
);
