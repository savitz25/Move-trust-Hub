import { Suspense } from 'react';
import { AutoTransportCalculator } from '@/components/auto-transport/auto-transport-calculator';
import { AutoTransportSeoSections } from '@/components/auto-transport/auto-transport-seo-sections';
import { AutoTransportDirectoryClient } from '@/components/directory/auto-transport-directory-client';
import { getAllAutoTransportCompanies } from '@/lib/data-server';
import { stripPublicReputationScore } from '@/lib/directory/public-company-payload';
import type { Company } from '@/types';

export default async function AutoTransportHubPage() {
  // Shipment counts here are sample numbers with no source, so none is sent to the page.
  const companies: Company[] = (await getAllAutoTransportCompanies()).map((company) => ({
    ...stripPublicReputationScore(company),
    fmcsaShipments: null,
  }));

  return (
    <div className="flex flex-col">
      <AutoTransportCalculator />

      <section id="directory" className="container mx-auto px-4 py-10 md:py-12">
        <div className="mb-8">
          <div className="uppercase tracking-[2px] text-xs text-primary font-semibold">
            COMPREHENSIVE DIRECTORY
          </div>
          <h2 className="text-3xl md:text-4xl font-semibold tracking-tight mt-1">
            Compare Auto Transport Companies
          </h2>
          <p className="mt-2 max-w-2xl text-muted-foreground leading-relaxed">
            Browse car shipping carriers and brokers in name order. Compare FMCSA authority,
            pricing, open and enclosed services, and attributed reviews. No proprietary score.
          </p>
        </div>

        <Suspense fallback={<div className="h-[600px] rounded-xl border bg-muted/30 animate-pulse" />}>
          <AutoTransportDirectoryClient initialCompanies={companies} />
        </Suspense>

        <p className="mt-10 text-center text-sm text-muted-foreground max-w-2xl mx-auto leading-relaxed">
          All companies listed are FMCSA-registered where applicable. Always verify current
          licensing and insurance directly with the provider and FMCSA before booking.
        </p>
      </section>

      <div className="container mx-auto px-4 pb-14">
        <AutoTransportSeoSections />
      </div>
    </div>
  );
}
