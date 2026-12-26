'use client';

import { useState, type FormEvent } from 'react';

export function AskPlacePrompt() {
  const [value, setValue] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = value.trim();
    if (!text || /^me$/i.test(text)) return;
    const params = new URLSearchParams({ q: `movers in ${text}` });
    window.location.assign(`/ask?${params.toString()}`);
  }

  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5" data-ask-locality="near-me">
      <h2 className="text-2xl font-semibold text-[#0A2540]">Where are you moving from?</h2>
      <p className="mt-2 text-sm leading-relaxed text-[#1E293B]">
        Enter a city and state, or a ZIP. This search does not use your browser location, and “me” is not a place.
      </p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label htmlFor="ask-from-place" className="sr-only">City and state, or ZIP</label>
        <input
          id="ask-from-place"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="City and state, or ZIP"
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#0A2540]"
          autoComplete="off"
        />
        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0A2540] px-4 text-sm font-semibold text-white">
          Show movers
        </button>
      </form>
    </section>
  );
}
