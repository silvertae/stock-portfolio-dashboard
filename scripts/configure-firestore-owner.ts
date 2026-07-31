import { readFile, writeFile } from "node:fs/promises";

const ownerUid = process.argv[2];

if (ownerUid === undefined || !/^[A-Za-z0-9_-]{1,128}$/.test(ownerUid)) {
  throw new Error(
    "Usage: bun run configure:firestore-owner -- <Firebase UID with letters, numbers, _ or ->",
  );
}

const rulesUrl = new URL("../firestore.rules", import.meta.url);
const rules = await readFile(rulesUrl, "utf8");

if (!rules.includes("OWNER_UID_TO_BE_SET")) {
  throw new Error(
    "firestore.rules is already configured. Review its owner UID before changing it.",
  );
}

await writeFile(rulesUrl, rules.replace("OWNER_UID_TO_BE_SET", ownerUid));
