// @ts-check
import { appRoot } from "@prisma/composer";
import { variable } from "@prisma/composer-prisma-cloud";
import { postgres } from "@prisma/composer-prisma-cloud/orm";
import service from "./server/src/service.mjs";
import { data } from "./server/src/contract.mjs";

export default appRoot("prisma-postgres-aureolin-car", ({ provision }) => {
  const db = provision(
    postgres({
      name: "db",
      contract: data,
      config: "./prisma.config.ts",
      targetRef: "@contract",
    }),
  );
  const jwtSecret = provision(variable.secret({ name: "JWT_SECRET" })); // Signs the API's JWT access tokens.
  const jwtExpiresIn = provision(variable({ name: "JWT_EXPIRES_IN" })); // How long an access token lives, such as 8h.
  const clientOrigin = provision(variable({ name: "CLIENT_ORIGIN" })); // Comma-separated browser origins the API allows through CORS.

  provision(service, {
    deps: { db },
    input: { jwtSecret, jwtExpiresIn, clientOrigin },
  });});
