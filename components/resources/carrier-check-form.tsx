'use client';

import { useState, type FormEvent } from 'react';
import { carrierCheckHref } from '@/lib/resources/carrier-check-route';

/** One field for a USDOT, MC, or company name. Numbers open Verify DOT; names open Ask. */
export function CarrierCheckForm({
  id = 'carrier-check',
  defaultValue = '',
  variant = 'panel',
}: {
  id?: string;
  defaultValue?: string;
  variant?: 'panel' | 'inline';
}) {
  const [value, setValue] = useState(defaultValue);
  const [notice, setNotice] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const href = carrierCheckHref(value);
    if (!href) {
      setNotice('Enter a USDOT, MC, or company name.');
      return;
    }
    setNotice(null);
    window.location.assign(href);
  }

  const field = (
    <>
      <label htmlFor={id} className={variant === 'inline' ? 'sr-only' : 'block text-sm font-semibold text-foreground'}>
        USDOT, MC, or company name
      </label>
      <div className={variant === 'inline' ? 'flex flex-col gap-2 sm:flex-row' : 'mt-2 flex flex-col gap-2 sm:flex-row'}>
        <input
          id={id}
          name="q"
          value={value}
          required
          onChange={(event) => {
            setValue(event.target.value);
            if (notice) setNotice(null);
          }}
          placeholder="USDOT, MC, or company name"
          className={
            variant === 'inline'
              ? 'min-h-11 min-w-0 flex-1 rounded-xl border border-[#E2E8F0] px-3 text-sm'
              : 'min-h-11 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm'
          }
          autoComplete="off"
        />
        <button
          type="submit"
          className={
            variant === 'inline'
              ? 'inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0A2540] px-4 text-sm font-semibold text-white'
              : 'inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground'
          }
        >
          Check
        </button>
      </div>
      {notice ? <p className="mt-2 text-sm text-muted-foreground">{notice}</p> : null}
    </>
  );

  if (variant === 'inline') {
    return (
      <form onSubmit={submit} className="mt-4" data-carrier-check="one">
        {field}
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-primary/30 bg-primary/5 p-4" data-carrier-check="one">
      {field}
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        This page explains the difference. It does not look up one company, and it is not a list of brokers.
      </p>
    </form>
  );
}
