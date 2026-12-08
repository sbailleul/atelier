import { createContext, type ReactNode, use, useState } from "react";

import { type Analyze, createVisitStore, type VisitStore } from "./visit-store.ts";

const VisitContext = createContext<VisitStore | null>(null);

/** Above the routes, so that it outlives navigations. One per rendered document. */
export function VisitProvider({ analyze, children }: { analyze: Analyze; children: ReactNode }) {
	const [store] = useState(() => createVisitStore(analyze));
	return <VisitContext value={store}>{children}</VisitContext>;
}

export function useVisit(): VisitStore {
	const store = use(VisitContext);
	if (!store) throw new Error("useVisit needs a VisitProvider");
	return store;
}
