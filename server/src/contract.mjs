import { dataContract } from "@prisma/composer-prisma-cloud/orm";
import contractJson from "./prisma/contract.json" with { type: "json" };

export const data = dataContract(contractJson);
