import { HomeMoverSearch } from '@/components/home/home-mover-search';
import { MOVE_HOME_H1 } from '@/lib/intelligence/home-types';

export function HomeIntelHero({ profileCount = null }: { profileCount?: number | null }) {
  return (
    <section className="relative overflow-hidden border-b border-border/60" aria-labelledby="move-intel-hero-heading">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-orange-50/80 via-[#F7F8FA] to-[#EEF2F7]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-20 top-0 h-[26rem] w-[26rem] rounded-full bg-primary/[0.09] blur-3xl"
        aria-hidden
      />

      <div className="move-section-inner relative py-5 sm:py-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
          Move Trust Hub · Independent moving research
        </p>
        <h1
          id="move-intel-hero-heading"
          className="mt-2 max-w-3xl text-balance font-semibold leading-[1.08] tracking-tighter text-[#0A2540] text-[1.65rem] sm:text-4xl md:text-5xl"
        >
          {MOVE_HOME_H1}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#1E293B] sm:mt-3 sm:text-lg">
          Look up a mover's federal license, check your estimate for red flags, and plan your move. Free. No lead forms. No paid rankings.
        </p>

        <div className="mt-4">
          <HomeMoverSearch compact profileCount={profileCount} />
        </div>
      </div>
    </section>
  );
}
