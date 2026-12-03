import * as React from 'react';
import { create, useStore, type StateCreator, type StoreApi, type UseBoundStore } from 'zustand';

export interface PageStores { stores: Map<object, StoreApi<unknown>>; dispose: Set<() => void> }
export const PageStoresContext = React.createContext<PageStores | null>(null);
/** Detail stores live with a page, so two customers never reset each other's data. */
export function createPageStore<T>() {
  return (initializer: StateCreator<T, [], []>): UseBoundStore<StoreApi<T>> & { resetScopes: () => void } => {
    const fallback = create<T>()(initializer);
    const scoped = new Set<StoreApi<T>>();
    const hook = ((selector: (state: T) => unknown = state => state) => {
      const scope = React.useContext(PageStoresContext);
      let store = scope?.stores.get(fallback) as StoreApi<T> | undefined;
      if (scope && !store) {
        store = create<T>()(initializer);
        scope.stores.set(fallback, store as StoreApi<unknown>);
        scoped.add(store);
        const owned = store;
        scope.dispose.add(() => scoped.delete(owned));
      }
      return useStore(store ?? fallback, selector);
    }) as UseBoundStore<StoreApi<T>> & { resetScopes: () => void };
    return Object.assign(hook, fallback, { resetScopes: () => {
      for (const store of scoped) store.setState(store.getInitialState(), true);
      fallback.setState(fallback.getInitialState(), true);
    } });
  };
}
