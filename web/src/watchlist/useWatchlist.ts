import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { onSnapshot, orderBy, query, collection } from "firebase/firestore";

import { useAuth } from "../auth/AuthProvider";
import { firestore } from "../firebase";
import type { VerifiedSymbol } from "../components/SymbolSearch";
import {
  deleteWatchlistItem,
  readWatchlist,
  saveWatchlistItem,
  saveWatchlistOrder,
  watchlistItemFromDocument,
} from "./firestore";
import {
  appendWatchlistItem,
  createWatchlistItem,
  MAX_WATCHLIST_ITEMS,
  removeWatchlistItem,
  reorderWatchlistItem,
  sortWatchlist,
  type WatchlistItem,
} from "./model";

export function watchlistQueryKey(uid: string | undefined) {
  return ["watchlist", uid] as const;
}

type AddOperation = {
  item: WatchlistItem;
  previous: WatchlistItem[];
};

type RemoveOperation = {
  previous: WatchlistItem[];
  symbol: string;
};

type ReorderOperation = {
  next: WatchlistItem[];
  previous: WatchlistItem[];
};

export function useWatchlist() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const uid = user?.uid;
  const isAvailable = firestore !== undefined && uid !== undefined;
  const queryKey = watchlistQueryKey(uid);
  const [localError, setLocalError] = useState<Error | null>(null);
  const watchlistQuery = useQuery({
    enabled: isAvailable,
    queryFn: () =>
      readWatchlist(firestore as NonNullable<typeof firestore>, uid as string),
    queryKey,
  });

  useEffect(() => {
    if (!isAvailable) {
      return undefined;
    }

    return onSnapshot(
      query(
        collection(
          firestore as NonNullable<typeof firestore>,
          "users",
          uid,
          "watchlist",
        ),
        orderBy("sortOrder"),
      ),
      (snapshot) => {
        queryClient.setQueryData(
          queryKey,
          sortWatchlist(snapshot.docs.map(watchlistItemFromDocument)),
        );
      },
    );
  }, [isAvailable, queryClient, queryKey, uid]);

  const addMutation = useMutation({
    mutationFn: ({ item }: AddOperation) =>
      saveWatchlistItem(
        firestore as NonNullable<typeof firestore>,
        uid as string,
        item,
      ),
    onError: (_error, operation) => {
      queryClient.setQueryData(queryKey, operation.previous);
    },
    onMutate: (operation) => {
      queryClient.setQueryData(
        queryKey,
        appendWatchlistItem(operation.previous, operation.item),
      );
    },
  });
  const removeMutation = useMutation({
    mutationFn: ({ symbol }: RemoveOperation) =>
      deleteWatchlistItem(
        firestore as NonNullable<typeof firestore>,
        uid as string,
        symbol,
      ),
    onError: (_error, operation) => {
      queryClient.setQueryData(queryKey, operation.previous);
    },
    onMutate: (operation) => {
      queryClient.setQueryData(
        queryKey,
        removeWatchlistItem(operation.previous, operation.symbol),
      );
    },
  });
  const reorderMutation = useMutation({
    mutationFn: ({ next }: ReorderOperation) =>
      saveWatchlistOrder(
        firestore as NonNullable<typeof firestore>,
        uid as string,
        next,
      ),
    onError: (_error, operation) => {
      queryClient.setQueryData(queryKey, operation.previous);
    },
    onMutate: ({ next }) => {
      queryClient.setQueryData(queryKey, next);
    },
  });

  const items = watchlistQuery.data ?? [];

  return {
    add(symbol: VerifiedSymbol) {
      if (!isAvailable) {
        return;
      }

      const previous = sortWatchlist(items);

      if (previous.length >= MAX_WATCHLIST_ITEMS) {
        setLocalError(
          new Error(
            `와치리스트는 최대 ${MAX_WATCHLIST_ITEMS}개까지 추가할 수 있습니다.`,
          ),
        );
        return;
      }

      const item = createWatchlistItem(
        symbol,
        (previous.at(-1)?.sortOrder ?? -1) + 1,
      );

      if (previous.some((current) => current.symbol === item.symbol)) {
        return;
      }

      setLocalError(null);
      addMutation.mutate({ item, previous });
    },
    error:
      watchlistQuery.error ??
      addMutation.error ??
      removeMutation.error ??
      reorderMutation.error ??
      localError ??
      null,
    isAvailable,
    isLoading: watchlistQuery.isLoading,
    isMutating:
      addMutation.isPending ||
      removeMutation.isPending ||
      reorderMutation.isPending,
    items,
    remove(symbol: string) {
      if (!isAvailable) {
        return;
      }

      setLocalError(null);
      removeMutation.mutate({ previous: items, symbol });
    },
    reorder(symbol: string, direction: "down" | "up") {
      if (!isAvailable) {
        return;
      }

      const previous = sortWatchlist(items);
      const next = reorderWatchlistItem(previous, symbol, direction);

      if (next === previous) {
        return;
      }

      setLocalError(null);
      reorderMutation.mutate({ next, previous });
    },
  };
}
