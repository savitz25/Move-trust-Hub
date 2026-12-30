type ComplaintFields = {
  fmcsaComplaintsRecorded?: boolean;
  fmcsaComplaints?: number;
  complaintsLast12m?: number;
  complaintsLast36m?: number;
};

/**
 * An unrecorded FMCSA complaint count is stored as 0. Public JSON omits it.
 * A recorded 0 stays. Call this after stripPublicReputationScore.
 */
export function omitUnrecordedPublicComplaints<T extends ComplaintFields>(company: T): T {
  if (company.fmcsaComplaintsRecorded === true) return company;
  const next = { ...company };
  delete next.fmcsaComplaints;
  delete next.complaintsLast12m;
  delete next.complaintsLast36m;
  return next;
}
