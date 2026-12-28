// @ts-check
import node from "@prisma/composer/node";
import { compute } from "@prisma/composer-prisma-cloud";
import { postgres } from "@prisma/composer-prisma-cloud/orm";
import { field, secretString } from "@prisma/composer/arktype";
import { type } from "arktype";
import { data } from "./contract.mjs";

export default compute({
  name: "stockroomapi",
  deps: { db: postgres(data) },
  input: type({
    jwtSecret: secretString(),
    "jwtExpiresIn?": field(type("string")),
    "clientOrigin?": field(type("string")),
  }),
  build: node({ module: import.meta.url, dir: ".", entry: "index.js", dependencies: "external" }),
});
