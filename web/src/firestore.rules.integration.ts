import { readFile } from "node:fs/promises";

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc } from "firebase/firestore";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

let ownerUid = "owner-uid";
let testEnvironment: RulesTestEnvironment;

function ownerFirestore() {
  return testEnvironment.authenticatedContext(ownerUid).firestore();
}

function otherFirestore() {
  return testEnvironment.authenticatedContext("other-uid").firestore();
}

const validWatchlist = {
  addedAt: new Date("2026-07-31T00:00:00Z"),
  currency: "USD",
  market: "NASDAQ",
  name: "Apple Inc.",
  sortOrder: 0,
  symbol: "AAPL",
  updatedAt: new Date("2026-07-31T00:00:00Z"),
};

beforeAll(async () => {
  const rules = await readFile(
    new URL("../../firestore.rules", import.meta.url),
    "utf8",
  );
  const placeholder = "OWNER_UID_TO_BE_SET";
  const configuredOwner = rules.match(/request\.auth\.uid == "([^"]+)";/)?.[1];

  if (configuredOwner !== undefined && configuredOwner !== placeholder) {
    ownerUid = configuredOwner;
  }

  testEnvironment = await initializeTestEnvironment({
    firestore: {
      rules: rules.replace(placeholder, ownerUid),
    },
    projectId: "stock-portfolio-test",
  });
});

afterEach(async () => {
  await testEnvironment.clearFirestore();
});

afterAll(async () => {
  await testEnvironment.cleanup();
});

describe("Firestore owner rules", () => {
  it("allows the fixed owner to create, read, and delete a valid watchlist item", async () => {
    const owner = ownerFirestore();
    const reference = doc(owner, `users/${ownerUid}/watchlist/AAPL`);

    await assertSucceeds(setDoc(reference, validWatchlist));
    await assertSucceeds(getDoc(reference));
    await assertSucceeds(deleteDoc(reference));
  });

  it("rejects unauthenticated and other-user access", async () => {
    const other = otherFirestore();
    const unauthenticated = testEnvironment
      .unauthenticatedContext()
      .firestore();

    await assertFails(
      setDoc(doc(other, `users/${ownerUid}/watchlist/AAPL`), validWatchlist),
    );
    await assertFails(
      getDoc(doc(unauthenticated, `users/${ownerUid}/watchlist/AAPL`)),
    );
  });

  it("rejects unexpected watchlist fields and malformed portfolio data", async () => {
    const owner = ownerFirestore();

    await assertFails(
      setDoc(doc(owner, `users/${ownerUid}/watchlist/AAPL`), {
        ...validWatchlist,
        unsafeField: true,
      }),
    );
    await assertFails(
      setDoc(doc(owner, `users/${ownerUid}/portfolio/current`), {
        allocations: [],
        totalBudgetKrw: "100000",
        updatedAt: new Date("2026-07-31T00:00:00Z"),
      }),
    );
  });

  it("allows a correctly shaped portfolio document", async () => {
    await expect(
      assertSucceeds(
        setDoc(doc(ownerFirestore(), `users/${ownerUid}/portfolio/current`), {
          allocations: [{ symbol: "AAPL", weightBps: 3500 }],
          totalBudgetKrw: 1000000,
          updatedAt: new Date("2026-07-31T00:00:00Z"),
        }),
      ),
    ).resolves.toBeUndefined();
  });
});
