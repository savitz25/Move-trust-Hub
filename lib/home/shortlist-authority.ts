import { researchRole, type ResearchRole } from '@/lib/company/research-profile';
import type { Company } from '@/types';

export type ShortlistAuthorityKind = 'active-carrier' | 'active-broker' | 'inactive' | 'unknown';

export type ShortlistAuthority = {
  kind: ShortlistAuthorityKind;
  role: ResearchRole;
  note: string;
};

function code(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

function isActiveCode(value: string | null | undefined): boolean {
  const normalized = code(value);
  return normalized === 'A' || normalized === 'ACTIVE';
}

function isInactiveCode(value: string | null | undefined): boolean {
  const normalized = code(value);
  return normalized === 'I' || normalized === 'INACTIVE';
}

function hasCarrierAuthorityCode(company: Company): boolean {
  return isActiveCode(company.commonAuthorityStatus) || isActiveCode(company.contractAuthorityStatus);
}

function hasBrokerAuthorityCode(company: Company): boolean {
  return isActiveCode(company.brokerAuthorityStatus);
}

function authorityCodesPresent(company: Company): boolean {
  return Boolean(
    code(company.commonAuthorityStatus) ||
      code(company.contractAuthorityStatus) ||
      code(company.brokerAuthorityStatus)
  );
}

/**
 * Stored operating status. A USDOT or MC number is identity only and never
 * counts as active authority.
 */
export function isInactiveFromStoredEvidence(company: Company): boolean {
  if (company.outOfService) return true;
  if (company.authorityActive === false) return true;
  if (company.revocationDate) return true;
  if (company.usdotStatus === 'OUT OF SERVICE' || company.usdotStatus === 'INACTIVE') return true;
  if (isInactiveCode(company.usdotCensusStatus)) return true;
  return false;
}

/**
 * Classify a directory company for the Move Plan shortlist from stored evidence.
 * Unknown is not treated as active.
 */
export function classifyShortlistAuthority(company: Company): ShortlistAuthority {
  const role = researchRole(company);

  if (isInactiveFromStoredEvidence(company)) {
    return {
      kind: 'inactive',
      role,
      note: 'Stored evidence does not show current operating authority.',
    };
  }

  if (company.serviceScope === 'intrastate') {
    return {
      kind: 'unknown',
      role,
      note: 'This profile is marked in-state. Interstate authority is not established here.',
    };
  }

  const carrierCodes = hasCarrierAuthorityCode(company);
  const brokerCodes = hasBrokerAuthorityCode(company);
  const codesPresent = authorityCodesPresent(company);

  if (role === 'Carrier' || role === 'Carrier / Broker') {
    if (carrierCodes) {
      return {
        kind: 'active-carrier',
        role,
        note:
          role === 'Carrier / Broker'
            ? 'Stored evidence shows active interstate carrier authority. This company also has a broker role.'
            : 'Stored evidence shows active interstate carrier authority.',
      };
    }
    if (codesPresent && !carrierCodes) {
      return {
        kind: 'inactive',
        role,
        note: 'Stored FMCSA authority codes do not show active carrier authority.',
      };
    }
    return {
      kind: 'unknown',
      role,
      note: 'Interstate carrier authority cannot be confirmed from stored evidence.',
    };
  }

  if (role === 'Broker') {
    if (brokerCodes) {
      return {
        kind: 'active-broker',
        role,
        note: 'Stored evidence shows a broker, not a household-goods carrier.',
      };
    }
    if (codesPresent && !brokerCodes) {
      return {
        kind: 'inactive',
        role,
        note: 'Stored FMCSA authority codes do not show active broker authority.',
      };
    }
    return {
      kind: 'unknown',
      role,
      note: 'Broker authority cannot be confirmed from stored evidence.',
    };
  }

  return {
    kind: 'unknown',
    role,
    note: 'Interstate household-goods authority cannot be confirmed from stored evidence.',
  };
}

export function isActiveInterstateCarrier(company: Company): boolean {
  return classifyShortlistAuthority(company).kind === 'active-carrier';
}

export function isActiveInterstateBroker(company: Company): boolean {
  return classifyShortlistAuthority(company).kind === 'active-broker';
}

export function shortlistAuthorityNote(company: Company): string {
  return classifyShortlistAuthority(company).note;
}
