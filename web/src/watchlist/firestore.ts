import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  writeBatch,
  type DocumentData,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase/firestore";

import {
  MAX_WATCHLIST_ITEMS,
  normalizedSymbol,
  sortWatchlist,
  type WatchlistItem,
} from "./model";

function watchlistCollection(firestore: Firestore, uid: string) {
  return collection(firestore, "users", uid, "watchlist");
}

function watchlistDocument(firestore: Firestore, uid: string, symbol: string) {
  return doc(watchlistCollection(firestore, uid), normalizedSymbol(symbol));
}

function toDate(value: unknown): Date {
  return value instanceof Timestamp ? value.toDate() : new Date(0);
}

export function watchlistItemFromDocument(
  snapshot: QueryDocumentSnapshot<DocumentData>,
): WatchlistItem {
  const data = snapshot.data();

  return {
    addedAt: toDate(data.addedAt),
    currency: data.currency as string,
    market: data.market as string,
    name: data.name as string,
    sortOrder: data.sortOrder as number,
    symbol: normalizedSymbol(data.symbol as string),
    updatedAt: toDate(data.updatedAt),
  };
}

export async function readWatchlist(
  firestore: Firestore,
  uid: string,
): Promise<WatchlistItem[]> {
  const snapshot = await getDocs(
    query(watchlistCollection(firestore, uid), orderBy("sortOrder")),
  );

  return sortWatchlist(snapshot.docs.map(watchlistItemFromDocument));
}

export async function saveWatchlistItem(
  firestore: Firestore,
  uid: string,
  item: WatchlistItem,
): Promise<void> {
  await setDoc(watchlistDocument(firestore, uid, item.symbol), {
    ...item,
    addedAt: Timestamp.fromDate(item.addedAt),
    updatedAt: Timestamp.fromDate(item.updatedAt),
  });
}

export async function deleteWatchlistItem(
  firestore: Firestore,
  uid: string,
  symbol: string,
): Promise<void> {
  await deleteDoc(watchlistDocument(firestore, uid, symbol));
}

export async function saveWatchlistOrder(
  firestore: Firestore,
  uid: string,
  items: WatchlistItem[],
): Promise<void> {
  if (items.length > MAX_WATCHLIST_ITEMS) {
    throw new Error(
      `와치리스트는 최대 ${MAX_WATCHLIST_ITEMS}개까지 저장할 수 있습니다.`,
    );
  }

  const batch = writeBatch(firestore);

  for (const item of sortWatchlist(items)) {
    batch.update(watchlistDocument(firestore, uid, item.symbol), {
      sortOrder: item.sortOrder,
      updatedAt: Timestamp.fromDate(item.updatedAt),
    });
  }

  await batch.commit();
}
