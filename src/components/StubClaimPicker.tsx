"use client";

import { useMemo, useState } from "react";

type Stub = {
  id: string;
  full_name: string;
  pledge_class: string;
};

type Props = {
  stubs: Stub[];
};

// Brothers imported from the family tree are shown as a searchable list rather
// than one long <select>. With ~300 unclaimed names, scrolling a dropdown is
// slow enough that people give up and create a duplicate profile instead.
//
// Every row shows the pledge class alongside the name on purpose: two brothers
// can share a name, and the class is what tells them apart.
export function StubClaimPicker({ stubs }: Props) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return stubs;
    return stubs.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        s.pledge_class.toLowerCase().includes(q),
    );
  }, [stubs, query]);

  const selected = stubs.find((s) => s.id === selectedId) ?? null;

  // Two brothers in the list sharing the selected name — worth calling out so
  // nobody claims the wrong one.
  const sameNameCount = selected
    ? stubs.filter(
        (s) => s.full_name.toLowerCase() === selected.full_name.toLowerCase(),
      ).length
    : 0;

  return (
    <div>
      <input type="hidden" name="stub_id" value={selectedId} />

      <label htmlFor="stub-search" className="sr-only">
        Search for your name
      </label>
      <input
        id="stub-search"
        type="search"
        autoComplete="off"
        placeholder="Type your name…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full h-10 px-3 rounded-md border border-white/25 bg-white text-fh-green font-medium placeholder:text-fh-gray/60 focus:border-fh-gold focus:outline-none focus:ring-2 focus:ring-fh-gold/40"
      />

      <ul className="mt-2 max-h-64 overflow-y-auto rounded-md bg-white/95 divide-y divide-fh-gray/15">
        {matches.length === 0 ? (
          <li className="px-3 py-4 text-sm text-fh-gray">
            No unclaimed brothers match “{query.trim()}”. If nobody added you to
            the tree, create a new profile below instead.
          </li>
        ) : (
          matches.map((s) => {
            const isSelected = s.id === selectedId;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  aria-pressed={isSelected}
                  className={`w-full text-left px-3 py-2 flex items-baseline justify-between gap-3 transition ${
                    isSelected
                      ? "bg-fh-gold text-fh-green font-semibold"
                      : "text-fh-green hover:bg-fh-gold/20"
                  }`}
                >
                  <span>{s.full_name}</span>
                  <span
                    className={`text-xs shrink-0 ${
                      isSelected ? "text-fh-green/80" : "text-fh-gray"
                    }`}
                  >
                    {s.pledge_class}
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>

      <p className="text-xs text-white/70 mt-2">
        {query.trim()
          ? `${matches.length} of ${stubs.length} brothers`
          : `${stubs.length} brothers haven't claimed a profile yet`}
      </p>

      {selected && sameNameCount > 1 && (
        <p className="text-xs text-fh-gold mt-2">
          Heads up — {sameNameCount} brothers in the tree are named{" "}
          {selected.full_name}. Check the pledge class before you claim.
        </p>
      )}

      <button
        type="submit"
        disabled={!selectedId}
        className="mt-3 h-10 px-5 rounded-md bg-fh-gold text-fh-green font-semibold hover:bg-fh-gold-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {selected
          ? `Claim ${selected.full_name} (${selected.pledge_class})`
          : "Pick your name to claim"}
      </button>
    </div>
  );
}
