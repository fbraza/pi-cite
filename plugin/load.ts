// A value read once from the machine's files for a key, as the Files plugin's viewers load theirs: the read aborts
// when the key changes or the part leaves, and its refusal comes back in words.

import type { Context } from "@earendil-works/pi-roam/v1";
import { withAbortSignal } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";

export type Loaded<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "done"; readonly value: T };

const LOADING = { kind: "loading" } as const;

/** What `read` answers for `key`; read again whenever `key` changes. */
export function useLoaded<T>(key: string, read: (ctx: Context) => Promise<T>): Loaded<T> {
	const action = useAction();
	const ask = useEffectEvent(action.overlap);
	const reading = useEffectEvent(read);
	const [loaded, setLoaded] = useState<{ readonly key: string; readonly state: Loaded<T> }>();
	useEffect(() => {
		const aborted = new AbortController();
		void ask((ctx) => reading(withAbortSignal(aborted.signal, ctx))).then((result) => {
			if (aborted.signal.aborted) return;
			setLoaded({
				key,
				state:
					result.kind === "done" ? { kind: "done", value: result.value } : { kind: "failed", error: result.error },
			});
		});
		return () => aborted.abort();
	}, [key]);
	return loaded?.key === key ? loaded.state : LOADING;
}
