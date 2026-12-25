// A value read once from the server for a key, and items read a page at a time, as the Files plugin's viewers load theirs: the read aborts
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

/** What a paged read holds: the items so far, how many there are, and how its reading stands. */
export type Paged<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "empty"; readonly why: string }
	| {
			readonly kind: "items";
			readonly items: readonly T[];
			readonly total: number;
			/** The next page is being read. */
			readonly busy: boolean;
			/** The next page's read failed: its words (`more` tries again). */
			readonly error?: string;
	  };

/** A page's answer: its items and how many there are in all, or a reason there are none. */
export type PageAnswer<T> =
	| { readonly kind: "items"; readonly items: readonly T[]; readonly total: number }
	| { readonly kind: "empty"; readonly why: string };

/**
 * Items read a page at a time for `key` (read again from the start when it changes): `page(offset, ctx)` answers the
 * page at `offset`; `more()` asks for the next one, once at a time.
 */
export function usePaged<T>(
	key: string,
	page: (offset: number, ctx: Context) => Promise<PageAnswer<T>>,
): { readonly paged: Paged<T>; readonly more: () => void } {
	const action = useAction();
	const ask = useEffectEvent(action.overlap);
	const reading = useEffectEvent(page);
	const [state, setState] = useState<{ readonly key: string; readonly paged: Paged<T> }>();
	const current = state?.key === key ? state.paged : LOADING;
	useEffect(() => {
		const aborted = new AbortController();
		void ask((ctx) => reading(0, withAbortSignal(aborted.signal, ctx))).then((result) => {
			if (aborted.signal.aborted) return;
			setState({
				key,
				paged:
					result.kind === "failed"
						? { kind: "failed", error: result.error }
						: result.value.kind === "empty"
							? { kind: "empty", why: result.value.why }
							: { kind: "items", items: result.value.items, total: result.value.total, busy: false },
			});
		});
		return () => aborted.abort();
	}, [key]);
	const more = useEffectEvent(() => {
		if (current.kind !== "items" || current.busy || current.items.length >= current.total) return;
		const from = current;
		setState({ key, paged: { ...from, busy: true, error: undefined } });
		void ask((ctx) => reading(from.items.length, ctx)).then((result) => {
			setState((was) => {
				// Read for a key no longer shown, or overtaken: dropped.
				if (was?.key !== key || was.paged.kind !== "items" || was.paged.items.length !== from.items.length)
					return was;
				if (result.kind === "failed") return { key, paged: { ...was.paged, busy: false, error: result.error } };
				if (result.value.kind === "empty") return { key, paged: { ...was.paged, busy: false } };
				return {
					key,
					paged: {
						kind: "items",
						items: [...was.paged.items, ...result.value.items],
						total: result.value.total,
						busy: false,
					},
				};
			});
		});
	});
	return { paged: current, more };
}
