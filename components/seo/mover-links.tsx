import { groupMoversByCity, type MoverLink } from '@/components/seo/mover-link-rules';
import { getMoverLinks } from '@/components/seo/mover-links-data';
import { localStates } from '@/lib/local-movers/states';
import { STATEWIDE_ROUTES } from '@/lib/seo/statewide-routes';

const LINK = 'underline underline-offset-4';

const BASIS =
  'Each one has an active carrier record or an in-state mover record on file. That is not proof of household-goods authority, so open the profile and check. A to Z, not a ranking. You decide.';

/** Plain anchors, not next/link: these lists run to hundreds of links. */
function MoverAnchor({ mover }: { mover: MoverLink }) {
  return <a href={`/companies/${mover.slug}`}>{mover.name}</a>;
}

export function StateMoverLinkList({
  stateSlug,
  stateName,
  movers,
}: {
  stateSlug: string;
  stateName: string;
  movers: MoverLink[];
}) {
  if (movers.length === 0) return null;
  const headingId = `movers-in-${stateSlug}`;
  return (
    <section aria-labelledby={headingId} className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h2 id={headingId} className="text-xl font-semibold">
        Movers in {stateName}
      </h2>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
        {`${movers.length} ${movers.length === 1 ? 'mover' : 'movers'} with a recorded ${stateName} headquarters, grouped by city. ${BASIS}`}
      </p>
      <div className="mt-4 text-sm sm:columns-2 lg:columns-3 [&_a]:underline [&_a]:underline-offset-4 [&_h3]:font-semibold [&_li]:py-1 [&_ul]:mb-4">
        {groupMoversByCity(movers).map((group) => (
          <div key={group.city}>
            <h3>{group.city}</h3>
            <ul>
              {group.movers.map((mover) => (
                <li key={mover.slug}>
                  <MoverAnchor mover={mover} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** "Movers in {State}": every listed mover headquartered there, linked in the HTML. */
export async function StateMoverLinks({ stateSlug, stateName }: { stateSlug: string; stateName: string }) {
  const code = localStates.find((state) => state.slug === stateSlug)?.code;
  const movers = (await getMoverLinks())?.filter((mover) => mover.state === code) ?? [];
  return <StateMoverLinkList stateSlug={stateSlug} stateName={stateName} movers={movers} />;
}

export function CountyMoverLinkList({ countyLabel, movers }: { countyLabel: string; movers: MoverLink[] }) {
  if (movers.length === 0) return null;
  return (
    <section aria-labelledby="county-mover-links" className="mb-10">
      <h2 id="county-mover-links" className="text-xl font-semibold tracking-tight">
        Movers based in {countyLabel}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {`${movers.length} ${movers.length === 1 ? 'mover' : 'movers'} with a recorded headquarters in ${countyLabel}. ${BASIS}`}
      </p>
      <ul className="mt-4 text-sm sm:columns-2 [&_a]:underline [&_a]:underline-offset-4 [&_li]:py-1">
        {movers.map((mover) => (
          <li key={mover.slug}>
            <MoverAnchor mover={mover} />
            {` · ${mover.role}${mover.city ? ` · ${mover.city}` : ''}`}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Listed movers whose recorded headquarters is in this county. */
export async function CountyMoverLinks({
  stateCode,
  countySlug,
  countyLabel,
}: {
  stateCode: string;
  countySlug: string;
  countyLabel: string;
}) {
  const movers =
    (await getMoverLinks())?.filter(
      (mover) => mover.state === stateCode && mover.countySlug === countySlug
    ) ?? [];
  return <CountyMoverLinkList countyLabel={countyLabel} movers={movers} />;
}

/** The 50 states. A state without its own root page links to its local-movers page. */
export function stateBrowseLinks(): { name: string; href: string }[] {
  const roots = new Set<string>(STATEWIDE_ROUTES);
  return localStates
    .filter((state) => state.code !== 'DC')
    .map((state) => ({
      name: state.name,
      href: roots.has(`/${state.slug}`) ? `/${state.slug}` : `/local-movers/${state.slug}`,
    }));
}

export function BrowseMoversByState({ className }: { className?: string }) {
  return (
    <section aria-labelledby="browse-movers-by-state" className={className}>
      <h2 id="browse-movers-by-state" className="text-xl font-semibold tracking-tight">
        Browse movers by state
      </h2>
      <ul className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
        {stateBrowseLinks().map((state) => (
          <li key={state.href}>
            <a href={state.href} className={LINK}>
              {state.name}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const STATE_CODES = new Set(localStates.map((state) => state.code));

export function UnplacedMoverLinkList({ movers }: { movers: MoverLink[] }) {
  if (movers.length === 0) return null;
  return (
    <section aria-labelledby="movers-without-state" className="mt-8">
      <h2 id="movers-without-state" className="text-xl font-semibold tracking-tight">
        Movers with no headquarters state on file
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {`These are not on a state page because their record does not name a U.S. state. ${BASIS}`}
      </p>
      <ul className="mt-4 text-sm sm:columns-2 lg:columns-3 [&_a]:underline [&_a]:underline-offset-4 [&_li]:py-1">
        {movers.map((mover) => (
          <li key={mover.slug}>
            <MoverAnchor mover={mover} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The listed movers no state page can hold, so every one is linked somewhere. */
export async function UnplacedMoverLinks() {
  const movers =
    (await getMoverLinks())?.filter((mover) => !mover.state || !STATE_CODES.has(mover.state)) ?? [];
  return <UnplacedMoverLinkList movers={movers} />;
}
