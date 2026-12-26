'use client';

import { useState, type FormEvent } from 'react';

/** One field for a USDOT, MC, or company name. Numbers open license search; words open name search. */
export function CarrierCheckForm({ id = 'carrier-check' }: { id?: string }) {
  const [value, setValue] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = value.trim();
    if (!text) return;
    const looksLikeNumber = /^(?:mc[-\s#]*)?\d{3,8}$/i.test(text);
    const q = looksLikeNumber ? text.replace(/^mc[-\s#]*/i, '').replace(/\D/g, '') : text;
    const params = new URLSearchParams({ q });
    if (!looksLikeNumber) params.set('mode', 'name');
    window.location.assign(`/verify-dot?${params.toString()}`);
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-primary/30 bg-primary/5 p-4" data-carrier-check="one">
      <label htmlFor={id} className="block text-sm font-semibold text-foreground">
        USDOT, MC, or company name
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          id={id}
          name="q"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="USDOT, MC, or company name"
          className="min-h-11 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm"
          autoComplete="off"
        />
        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">
          Check on Verify DOT
        </button>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        This page explains the difference. It does not look up one company, and it is not a list of brokers.
      </p>
    </form>
  );
}
