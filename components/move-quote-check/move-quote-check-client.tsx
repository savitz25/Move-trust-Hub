'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  FileSearch,
  Shield,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  DEFAULT_ANSWERS,
  type QuoteCheckAnswers,
  type QuoteCheckFinding,
  type QuoteCheckReport,
} from '@/lib/move-quote-check/types';
import {
  evaluateQuoteCheck,
  VALUATION_NOT_CONFIRMED,
  type QuoteCheckDirectoryRecord,
} from '@/lib/move-quote-check/rules';
import { questionIdForFinding } from '@/lib/move-quote-check/consumer-questions';
import { fmcsaProfileHref, MOVE_PLAN_HREF } from '@/lib/move-quote-check/fmcsa-profile';
import {
  applyPasteSuggestions,
  parseEstimatePasteText,
  resolveAnswersForAnalysis,
  type PasteSuggestion,
} from '@/lib/move-quote-check/paste-parse';
import {
  QUOTE_CHECK_DRAFT_CLEARED_EVENT,
  loadQuoteCheckDraft,
  saveQuoteCheckDraft,
  saveQuoteCheckSummary,
} from '@/lib/move-quote-check/local-report-store';
import { attachQuoteCheckToActivePlan } from '@/lib/my-move-plan/active-plan';
import {
  defaultInventoryConfirmation,
  inventoryConfirmPrompt,
  inventoryLooksIncompleteOrOld,
  loadUserInventoryTotals,
  type InventoryConfirmation,
  type UserInventoryTotals,
} from '@/lib/move-quote-check/inventory-compare';
import { formatUsd } from '@/lib/move-quote-check/format-money';
import {
  assessEstimateDocument,
  buildEstimateFacts,
  type DocumentRead,
} from '@/lib/move-quote-check/report-facts';
import type { QuoteCheckDirectoryRole } from '@/lib/move-quote-check/directory-role';
import { saveCompareHandoffA } from '@/lib/move-quote-check/compare-engine';
import {
  matchQuoteCheckDirectory,
  type QuoteCheckDirectoryMatch,
} from '@/actions/move-quote-check-match';
import { EstimateUploadAssist } from '@/components/move-quote-check/estimate-upload-assist';
import {
  trackQuoteCheckCopyQuestions,
  trackQuoteCheckInventoryCompareShown,
  trackQuoteCheckInventoryMismatchMaterial,
  trackQuoteCheckPasteUsed,
  trackQuoteCheckPrefillApplied,
  trackQuoteCheckProfileMatchClick,
  trackQuoteCheckReportGenerated,
  trackQuoteCheckSaveToMyMove,
  trackQuoteCheckStart,
  trackQuoteCheckVerifyDotClick,
} from '@/lib/move-quote-check/analytics';

const STEPS = [
  { id: 'start', label: 'Start' },
  { id: 'paste', label: 'Paste' },
  { id: 'estimate', label: 'Estimate' },
  { id: 'company', label: 'Company' },
  { id: 'survey', label: 'Survey' },
  { id: 'money', label: 'Money' },
  { id: 'docs', label: 'Documents' },
  { id: 'report', label: 'Report' },
] as const;

type StepId = (typeof STEPS)[number]['id'];

function RadioGroup<T extends string>({
  name,
  value,
  onChange,
  options,
}: {
  name: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; help?: string }[];
}) {
  return (
    <ul className="space-y-2" role="radiogroup" aria-label={name}>
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <li key={opt.value}>
            <button
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(opt.value)}
              className={cn(
                'w-full rounded-xl border px-4 py-3 text-left text-sm transition-colors',
                active
                  ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                  : 'border-border bg-card hover:border-primary/40'
              )}
            >
              <span className="font-semibold text-foreground">{opt.label}</span>
              {opt.help ? (
                <span className="mt-0.5 block text-xs text-muted-foreground leading-relaxed">
                  {opt.help}
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function severityStyles(s: QuoteCheckFinding['severity']) {
  if (s === 'high') return 'border-amber-300 bg-amber-50 text-amber-950';
  if (s === 'review') return 'border-sky-200 bg-sky-50 text-sky-950';
  return 'border-emerald-200 bg-emerald-50/80 text-emerald-950';
}

function statusLabel(s: QuoteCheckFinding['status']) {
  if (s === 'present') return 'Present';
  if (s === 'needs_review') return 'Needs review';
  return 'Missing / unclear';
}

/**
 * Move Quote Check — Phase 1 + Phase 2 (paste assist, directory match, save summary).
 */
export function MoveQuoteCheckClient() {
  const [step, setStep] = useState<StepId>('start');
  const [answers, setAnswers] = useState<QuoteCheckAnswers>(DEFAULT_ANSWERS);
  const [report, setReport] = useState<QuoteCheckReport | null>(null);
  const [copied, setCopied] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteNotices, setPasteNotices] = useState<string[]>([]);
  const [fieldSources, setFieldSources] = useState<
    Partial<Record<keyof QuoteCheckAnswers, string>>
  >({});
  const [directoryMatch, setDirectoryMatch] = useState<QuoteCheckDirectoryMatch | null>(
    null
  );
  const [matchLoading, setMatchLoading] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [userInventory, setUserInventory] = useState<UserInventoryTotals | null>(null);
  const [inventoryConfirmation, setInventoryConfirmation] = useState<InventoryConfirmation>('pending');
  const [uploadSourceLabel, setUploadSourceLabel] = useState<string | null>(null);
  const scoredAnswersRef = useRef<QuoteCheckAnswers | null>(null);
  const directoryRoleRef = useRef<QuoteCheckDirectoryRole | null>(null);
  const directoryRecordRef = useRef<QuoteCheckDirectoryRecord | null>(null);
  const inventoryConfirmationRef = useRef<InventoryConfirmation>('pending');
  const documentReadRef = useRef<DocumentRead>('manual');
  const uploadReadRef = useRef<DocumentRead | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    trackQuoteCheckStart();
    const inv = loadUserInventoryTotals();
    setUserInventory(inv);
    const confirmation = defaultInventoryConfirmation(inv);
    setInventoryConfirmation(confirmation);
    inventoryConfirmationRef.current = confirmation;
    const draft = loadQuoteCheckDraft();
    if (draft?.documentRead) documentReadRef.current = draft.documentRead;
    const stepIds = new Set(STEPS.map((item) => item.id));
    if (draft && stepIds.has(draft.step as StepId)) {
      const restored = { ...DEFAULT_ANSWERS, ...draft.answers };
      setAnswers(restored);
      setStep(draft.step as StepId);
      if (draft.step === 'report') {
        scoredAnswersRef.current = restored;
        setReport(
          evaluateQuoteCheck(restored, {
            userInventory: inv,
            useUserInventory: Boolean(inv),
            inventoryConfirmation: confirmation,
            documentRead: documentReadRef.current,
          })
        );
        void restoreSavedQuoteCheckReport(restored, inv, confirmation);
      }
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveQuoteCheckDraft({
      step,
      answers,
      documentRead: documentReadRef.current,
    });
  }, [hydrated, step, answers]);

  useEffect(() => {
    const clearDisplayedDraft = () => {
      setStep('start');
      setAnswers({ ...DEFAULT_ANSWERS });
      setReport(null);
      setPasteText('');
      setPasteNotices([]);
      setFieldSources({});
      setDirectoryMatch(null);
      setSaveMsg(null);
      documentReadRef.current = 'manual';
      uploadReadRef.current = null;
      scoredAnswersRef.current = null;
      directoryRoleRef.current = null;
      directoryRecordRef.current = null;
    };
    window.addEventListener(QUOTE_CHECK_DRAFT_CLEARED_EVENT, clearDisplayedDraft);
    return () => window.removeEventListener(QUOTE_CHECK_DRAFT_CLEARED_EVENT, clearDisplayedDraft);
  }, []);

  const patch = useCallback((partial: Partial<QuoteCheckAnswers>) => {
    setAnswers((a) => ({ ...a, ...partial }));
    setFieldSources((src) => {
      const next = { ...src };
      for (const k of Object.keys(partial) as (keyof QuoteCheckAnswers)[]) {
        delete next[k];
      }
      return next;
    });
  }, []);

  const stepIndex = STEPS.findIndex((s) => s.id === step);

  function applySuggestions(
    suggestions: PasteSuggestion[],
    notices: string[],
    sourceKind: 'paste' | 'upload'
  ) {
    setPasteNotices(notices);
    if (suggestions.length === 0) {
      setPasteNotices((n) =>
        n.length ? n : ['No high-confidence terms detected — continue with the questionnaire.']
      );
      return;
    }
    const { next, applied, sources } = applyPasteSuggestions(answers, suggestions);
    const labeled: typeof sources = {};
    for (const [k, note] of Object.entries(sources) as [keyof QuoteCheckAnswers, string][]) {
      labeled[k] =
        sourceKind === 'upload'
          ? note.replace(/^Found /, 'From upload: ').replace(/^Possible /, 'From upload: ')
          : note;
      if (sourceKind === 'upload' && !labeled[k]!.toLowerCase().includes('upload')) {
        labeled[k] = `From upload — ${note}`;
      }
    }
    setAnswers(next);
    setFieldSources((prev) => ({ ...prev, ...labeled }));
    trackQuoteCheckPrefillApplied({ field_count: applied.length });
  }

  function applyPaste() {
    trackQuoteCheckPasteUsed();
    const parsed = parseEstimatePasteText(pasteText);
    applySuggestions(parsed.suggestions, parsed.notices, 'paste');
  }

  function onUploadExtracted(result: {
    text: string;
    suggestions: PasteSuggestion[];
    notices: string[];
    fileName: string;
    quality: string;
  }) {
    const text = result.text.slice(0, 50_000);
    if (text.trim()) {
      setPasteText(text);
      uploadReadRef.current = null;
    } else if (result.quality === 'failed' || result.quality === 'low') {
      uploadReadRef.current = 'unreadable';
    }
    setUploadSourceLabel(result.fileName);
    applySuggestions(result.suggestions, result.notices, 'upload');
  }

  function scoreReport(
    working: QuoteCheckAnswers,
    inv: UserInventoryTotals | null,
    confirmation: InventoryConfirmation,
    directoryRole: QuoteCheckDirectoryRole | null,
    directoryRecord: QuoteCheckDirectoryRecord | null
  ) {
    return evaluateQuoteCheck(working, {
      userInventory: inv,
      useUserInventory: Boolean(inv),
      inventoryConfirmation: confirmation,
      directoryRole,
      directoryRecord,
      documentRead: documentReadRef.current,
    });
  }

  async function restoreSavedQuoteCheckReport(
    working: QuoteCheckAnswers,
    inv: UserInventoryTotals | null,
    confirmation: InventoryConfirmation
  ) {
    setMatchLoading(true);
    try {
      const match = await matchQuoteCheckDirectory({
        usdot: working.usdot,
        mcNumber: working.mcNumber,
      });
      setDirectoryMatch(match);
      const role = match.directoryRole ?? null;
      const record: QuoteCheckDirectoryRecord = {
        matched: match.matched,
        name: match.name,
        authorityStatus: match.authorityStatus,
        complaintsLast12m: match.complaintsLast12m,
        complaintsLast36m: match.complaintsLast36m,
      };
      directoryRoleRef.current = role;
      directoryRecordRef.current = record;
      setReport(scoreReport(working, inv, inventoryConfirmationRef.current || confirmation, role, record));
    } catch {
      directoryRoleRef.current = null;
      directoryRecordRef.current = null;
      setDirectoryMatch({
        matched: false,
        directoryRole: null,
        note: 'Directory lookup unavailable right now. You can still use Verify DOT.',
      });
    } finally {
      setMatchLoading(false);
    }
  }

  async function goReport() {
    const resolved =
      step === 'paste' ? resolveAnswersForAnalysis(answers, pasteText) : null;
    const working = resolved?.answers ?? answers;
    if (resolved?.consumedPaste) {
      trackQuoteCheckPasteUsed();
      setAnswers(working);
      setPasteNotices(resolved.notices);
      setFieldSources((prev) => ({ ...prev, ...resolved.sources }));
    }
    if (pasteText.trim()) {
      documentReadRef.current = assessEstimateDocument(pasteText).read;
    } else if (uploadReadRef.current) {
      documentReadRef.current = uploadReadRef.current;
    }
    const inv = loadUserInventoryTotals();
    const confirmation = defaultInventoryConfirmation(inv);
    setUserInventory(inv);
    setInventoryConfirmation(confirmation);
    inventoryConfirmationRef.current = confirmation;
    scoredAnswersRef.current = working;
    directoryRoleRef.current = null;
    directoryRecordRef.current = null;
    const r = scoreReport(working, inv, confirmation, null, null);
    setReport(r);
    setStep('report');
    setSaveMsg(null);
    trackQuoteCheckReportGenerated({
      high_count: r.highCount,
      review_count: r.reviewCount,
      has_usdot: Boolean(r.verifyDotHref),
      estimate_type: working.estimateType,
    });
    if (r.inventoryComparison) {
      trackQuoteCheckInventoryCompareShown({
        status: r.inventoryComparison.status,
        basis: r.inventoryComparison.basis,
      });
      if (r.inventoryComparison.status === 'below' || r.inventoryComparison.status === 'material_mismatch') {
        trackQuoteCheckInventoryMismatchMaterial();
      }
    }
    await restoreSavedQuoteCheckReport(working, inv, inventoryConfirmationRef.current);
  }

  function chooseInventory(nextChoice: InventoryConfirmation) {
    setInventoryConfirmation(nextChoice);
    inventoryConfirmationRef.current = nextChoice;
    const working = scoredAnswersRef.current;
    if (!working || !report) return;
    const next = scoreReport(
      working,
      userInventory,
      nextChoice,
      directoryRoleRef.current,
      directoryRecordRef.current
    );
    setReport(next);
    if (next.inventoryComparison?.status === 'below') {
      trackQuoteCheckInventoryMismatchMaterial();
    }
  }

  function next() {
    if (step === 'docs') {
      void goReport();
      return;
    }
    const i = stepIndex;
    if (i >= 0 && i < STEPS.length - 1) setStep(STEPS[i + 1].id);
  }

  function saveSummary() {
    if (!report) return;
    const saved = saveQuoteCheckSummary({
      estimateType: answers.estimateType,
      estimateTypeLabel: report.estimateTypeLabel,
      summaryHeadline: report.summaryHeadline,
      findingIds: report.findings.map((f) => f.id),
      findingTitles: report.findings.map((f) => f.title).slice(0, 20),
      usdot: answers.usdot.replace(/\D/g, '') || undefined,
      companyName: answers.companyName.trim() || undefined,
      estimatedTotal: answers.estimatedTotal.trim() || undefined,
      depositAmount: answers.depositAmount.trim() || undefined,
      matchedProfileSlug: directoryMatch?.slug,
    });
    attachQuoteCheckToActivePlan({
      id: saved.id,
      savedAt: saved.savedAt,
      estimateTypeLabel: saved.estimateTypeLabel,
      summaryHeadline: saved.summaryHeadline,
      findingTitles: saved.findingTitles,
      usdot: saved.usdot,
      companyName: saved.companyName,
      toolPath: saved.toolPath,
    });
    trackQuoteCheckSaveToMyMove();
    setSaveMsg('Findings saved in My Move on this device. Raw estimate text was not saved.');
  }

  function back() {
    if (step === 'report') {
      setStep('docs');
      return;
    }
    const i = stepIndex;
    if (i > 0) setStep(STEPS[i - 1].id);
  }

  async function copyQuestions() {
    if (!report) return;
    const text = report.questions.map((q, i) => `${i + 1}. ${q}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      trackQuoteCheckCopyQuestions();
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }

  const sections = useMemo(() => {
    if (!report) return [];
    return report.sections.map((section) => ({
      ...section,
      findings:
        section.id === 'next'
          ? []
          : report.findings.filter((finding) => questionIdForFinding(finding) === section.id),
    }));
  }, [report]);

  const estimateFacts = useMemo(
    () => buildEstimateFacts(answers, fieldSources),
    [answers, fieldSources]
  );

  return (
    <div className="mx-auto min-w-0 max-w-2xl overflow-x-hidden" data-tool="move-quote-check">
      {/* Progress */}
      {step !== 'start' ? (
        <div className="mb-6 flex flex-wrap gap-1.5" aria-label="Progress">
          {STEPS.filter((s) => s.id !== 'start').map((s, i) => {
            const active = s.id === step;
            const done = stepIndex > STEPS.findIndex((x) => x.id === s.id);
            return (
              <span
                key={s.id}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[11px] font-semibold',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : done
                      ? 'bg-primary/15 text-primary'
                      : 'bg-muted text-muted-foreground'
                )}
              >
                {i + 1}. {s.label}
              </span>
            );
          })}
        </div>
      ) : null}

      {step === 'start' ? (
        <section className="space-y-6 rounded-2xl border bg-card p-6 sm:p-8 shadow-sm">
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/5 px-3 py-1 text-xs font-semibold text-primary">
              <Shield className="h-3.5 w-3.5" aria-hidden />
              No lead form · No account required · Research only
            </span>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              Decision tool
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">
              Move Quote Check
            </h1>
            <p className="mt-2 text-lg font-medium text-foreground">
              Know what you&apos;re signing before you sign.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Educational review of estimate terms using federal household-goods consumer-protection
              concepts. Not a price oracle, not a scam verdict, and not legal advice. No mover
              receives this review.
            </p>
          </div>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              Answer from your written estimate — about 3–5 minutes
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              Get checklist findings and questions to ask the company
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              Optional upload/paste assist + Verify DOT / profile match
            </li>
          </ul>
          <div className="flex flex-wrap gap-3">
            <Button type="button" size="lg" onClick={() => setStep('paste')}>
              Upload or paste estimate
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
            </Button>
            <Button
              type="button"
              size="lg"
              variant="outline"
              onClick={() => setStep('estimate')}
            >
              Start questionnaire
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            We do not store your estimate contents by default. Do not enter Social Security numbers
            or payment card details. Upload/paste is scanned for review assistance only — not sold,
            not sent to movers.
          </p>
        </section>
      ) : null}

      {step === 'paste' ? (
        <Section
          title="Upload or paste estimate"
          help="Paste the estimate or upload a PDF, then choose Analyze this estimate. That button reads the pasted text. A separate scan is optional. This is a document check, not a price score, not a scam verdict, and not legal advice."
        >
          <EstimateUploadAssist
            onExtracted={onUploadExtracted}
            onClear={() => {
              setUploadSourceLabel(null);
              setPasteNotices([]);
              uploadReadRef.current = null;
            }}
          />
          <div className="relative py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            or paste text
          </div>
          <textarea
            className="min-h-[140px] w-full rounded-xl border border-border bg-background px-3 py-2 text-sm leading-relaxed"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="Paste estimate text here…"
            spellCheck={false}
            autoComplete="off"
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Privacy: processed for review assistance. Not sold. Not shared with movers. Not stored by
            default after processing. Educational tool, not legal advice. Suggestions can be wrong.
          </p>
          {uploadSourceLabel ? (
            <p className="text-xs text-primary font-medium">
              Last upload assist: {uploadSourceLabel}
            </p>
          ) : null}
          {pasteNotices.length > 0 ? (
            <ul className="rounded-lg border bg-muted/40 px-3 py-2 text-xs space-y-1">
              {pasteNotices.map((n) => (
                <li key={n}>· {n}</li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              onClick={() => void goReport()}
              disabled={pasteText.trim().length < 20 && !uploadSourceLabel}
            >
              Analyze this estimate
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={applyPaste}
              disabled={pasteText.trim().length < 20}
            >
              Scan pasted text
            </Button>
            <Button type="button" variant="outline" onClick={() => setStep('estimate')}>
              Refine with questionnaire
            </Button>
          </div>
          <NavButtons onBack={() => setStep('start')} onNext={() => void goReport()} />
        </Section>
      ) : null}

      {step === 'estimate' ? (
        <Section
          title="Estimate type"
          help="Look for words like binding, non-binding, or not-to-exceed on the document."
        >
          <FieldHint source={fieldSources.estimateType} />
          <RadioGroup
            name="estimateType"
            value={answers.estimateType}
            onChange={(v) => patch({ estimateType: v })}
            options={[
              { value: 'binding', label: 'Binding', help: 'Price is presented as fixed under the written terms' },
              { value: 'non_binding', label: 'Non-binding', help: 'Price may change after weight/services are verified' },
              {
                value: 'binding_nte',
                label: 'Binding not-to-exceed / similar',
                help: 'A stated maximum under defined conditions',
              },
              { value: 'not_sure', label: 'Not sure / not stated' },
            ]}
          />
          <NavButtons onBack={back} onNext={next} />
        </Section>
      ) : null}

      {step === 'company' ? (
        <Section
          title="Company identity"
          help="Copy names and numbers exactly as printed on the estimate."
        >
          <label className="block text-sm font-medium">
            Company name on estimate
            <FieldHint source={fieldSources.companyName} />
            <Input
              className="mt-1.5"
              value={answers.companyName}
              onChange={(e) => patch({ companyName: e.target.value })}
              placeholder="As printed"
              autoComplete="off"
            />
          </label>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              USDOT number
              <FieldHint source={fieldSources.usdot} />
              <Input
                className="mt-1.5"
                value={answers.usdot}
                onChange={(e) => patch({ usdot: e.target.value })}
                placeholder="Digits only if possible"
                inputMode="numeric"
                autoComplete="off"
              />
            </label>
            <label className="block text-sm font-medium">
              MC number (optional)
              <FieldHint source={fieldSources.mcNumber} />
              <Input
                className="mt-1.5"
                value={answers.mcNumber}
                onChange={(e) => patch({ mcNumber: e.target.value })}
                placeholder="If shown"
                autoComplete="off"
              />
            </label>
          </div>
          <p className="mt-4 text-sm font-medium">Does this look like a mover/carrier or a broker?</p>
          <FieldHint source={fieldSources.companyRole} />
          <div className="mt-2">
            <RadioGroup
              name="companyRole"
              value={answers.companyRole}
              onChange={(v) => patch({ companyRole: v })}
              options={[
                { value: 'carrier', label: 'Mover / motor carrier' },
                { value: 'broker', label: 'Broker (arranges, may not haul)' },
                { value: 'unclear', label: 'Unclear' },
              ]}
            />
          </div>
          <NavButtons onBack={back} onNext={next} />
        </Section>
      ) : null}

      {step === 'survey' ? (
        <Section title="Survey & inventory" help="How was the estimate prepared, and how detailed is the list?">
          <p className="text-sm font-medium">Survey basis</p>
          <RadioGroup
            name="survey"
            value={answers.surveyBasis}
            onChange={(v) => patch({ surveyBasis: v })}
            options={[
              { value: 'in_home', label: 'In-home survey' },
              { value: 'virtual', label: 'Virtual / video survey' },
              { value: 'phone_only', label: 'Phone only / no survey' },
              { value: 'not_sure', label: 'Not sure' },
            ]}
          />
          <p className="mt-5 text-sm font-medium">Inventory detail on the estimate</p>
          <div className="mt-2">
            <RadioGroup
              name="inventory"
              value={answers.inventoryDetail}
              onChange={(v) => patch({ inventoryDetail: v })}
              options={[
                { value: 'itemized', label: 'Itemized inventory' },
                { value: 'room_or_volume', label: 'Room-level only / generic volume' },
                { value: 'little_or_none', label: 'Little or no inventory detail' },
                { value: 'not_sure', label: 'Not sure' },
              ]}
            />
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Estimate cubic feet (optional)
              <FieldHint source={fieldSources.estimateCubicFeet} />
              <Input
                className="mt-1.5"
                value={answers.estimateCubicFeet}
                onChange={(e) => patch({ estimateCubicFeet: e.target.value })}
                inputMode="decimal"
                placeholder="e.g. 650"
              />
            </label>
            <label className="block text-sm font-medium">
              Estimate weight, lbs (optional)
              <FieldHint source={fieldSources.estimateWeightLbs} />
              <Input
                className="mt-1.5"
                value={answers.estimateWeightLbs}
                onChange={(e) => patch({ estimateWeightLbs: e.target.value })}
                inputMode="decimal"
                placeholder="e.g. 4500"
              />
            </label>
          </div>
          {userInventory ? (
            <p className="mt-4 text-xs text-muted-foreground leading-relaxed">
              An inventory is saved on this device (~{Math.round(userInventory.cubicFeet).toLocaleString('en-US')}{' '}
              cu. ft., {userInventory.itemCount} items). The report will ask whether it is for this move
              before comparing.
            </p>
          ) : (
            <p className="mt-4 text-xs text-muted-foreground leading-relaxed">
              No inventory on this device yet.{' '}
              <Link href="/moving-calculator" className="font-semibold text-primary hover:underline">
                Build one in the Moving Calculator
              </Link>{' '}
              to enable volume mismatch comparison.
            </p>
          )}
          <NavButtons onBack={back} onNext={next} />
        </Section>
      ) : null}

      {step === 'money' ? (
        <Section title="Money terms & valuation" help="Use figures from the estimate. Leave blank if not shown.">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Estimated total ($)
              <FieldHint source={fieldSources.estimatedTotal} />
              <Input
                className="mt-1.5"
                value={answers.estimatedTotal}
                onChange={(e) => patch({ estimatedTotal: e.target.value })}
                inputMode="decimal"
                placeholder="e.g. 4200"
              />
            </label>
            <label className="block text-sm font-medium">
              Deposit amount ($)
              <FieldHint source={fieldSources.depositAmount} />
              <Input
                className="mt-1.5"
                value={answers.depositAmount}
                onChange={(e) => patch({ depositAmount: e.target.value })}
                inputMode="decimal"
                placeholder="e.g. 500"
              />
            </label>
          </div>
          <p className="mt-4 text-sm font-medium">Deposit timing</p>
          <div className="mt-2">
            <RadioGroup
              name="depositTiming"
              value={answers.depositTiming}
              onChange={(v) => patch({ depositTiming: v })}
              options={[
                { value: 'at_booking', label: 'At booking / to reserve' },
                { value: 'before_load', label: 'Before load day' },
                { value: 'at_delivery', label: 'At delivery' },
                { value: 'none', label: 'No deposit' },
                { value: 'not_sure', label: 'Not sure' },
              ]}
            />
          </div>
          <p className="mt-4 text-sm font-medium">Payment method requested (if known)</p>
          <FieldHint source={fieldSources.paymentMethod} />
          <div className="mt-2">
            <RadioGroup
              name="payment"
              value={answers.paymentMethod}
              onChange={(v) => patch({ paymentMethod: v })}
              options={[
                { value: 'card', label: 'Card' },
                { value: 'check', label: 'Check' },
                { value: 'cash', label: 'Cash' },
                { value: 'wire', label: 'Wire transfer' },
                { value: 'zelle', label: 'Zelle / similar instant app' },
                { value: 'other', label: 'Other' },
                { value: 'not_sure', label: 'Not sure' },
              ]}
            />
          </div>
          <p className="mt-4 text-sm font-medium">Valuation / liability option</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {VALUATION_NOT_CONFIRMED} A choice here is what you entered, not verified coverage.
          </p>
          <FieldHint source={fieldSources.valuation} />
          <div className="mt-2">
            <RadioGroup
              name="valuation"
              value={answers.valuation}
              onChange={(v) => patch({ valuation: v })}
              options={[
                {
                  value: 'released',
                  label: 'Released value',
                  help: 'Minimal protection option — often limited per-pound unless higher value is declared',
                },
                {
                  value: 'full_value',
                  label: 'Full Value Protection',
                  help: 'Broader protection option subject to contract terms and deductibles',
                },
                { value: 'unclear', label: 'Unclear / not selected' },
              ]}
            />
          </div>
          <NavButtons onBack={back} onNext={next} />
        </Section>
      ) : null}

      {step === 'docs' ? (
        <Section
          title="Document completeness"
          help="Quick signals from the paper you have — choose the best match."
        >
          {(
            [
              ['signedCustomer', 'Signed by customer?'],
              ['signedCompany', 'Signed by company?'],
              ['datesPresent', 'Dates present?'],
              ['originDestinationPresent', 'Origin and destination present?'],
              ['rightsBookletReferenced', 'Consumer rights booklet referenced?'],
              ['blankOrSubjectToChange', 'Blank fields or broad “subject to change” language noticed?'],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="mt-4 first:mt-0">
              <p className="text-sm font-medium">{label}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(
                  [
                    { v: 'yes' as const, l: 'Yes' },
                    { v: 'no' as const, l: 'No' },
                    { v: 'not_sure' as const, l: 'Not sure' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() => patch({ [key]: opt.v })}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-xs font-semibold',
                      answers[key] === opt.v
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border text-muted-foreground'
                    )}
                  >
                    {opt.l}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="mt-8 flex flex-wrap gap-3">
            <Button type="button" variant="outline" onClick={back}>
              <ArrowLeft className="mr-2 h-4 w-4" aria-hidden />
              Back
            </Button>
            <Button type="button" onClick={() => void goReport()}>
              <FileSearch className="mr-2 h-4 w-4" aria-hidden />
              Generate report
            </Button>
          </div>
        </Section>
      ) : null}

      {step === 'report' && report ? (
        <section className="space-y-6" aria-labelledby="report-heading">
          <div className="rounded-2xl border bg-card p-6 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Your review</p>
            <h2 id="report-heading" className="mt-1 text-2xl font-semibold tracking-tight">
              {report.summaryHeadline}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{report.summaryBody}</p>
            {Object.keys(fieldSources).length > 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Some answers were read from your{' '}
                {uploadSourceLabel ? 'upload' : 'paste'}. This is a document check, not a full
                legal review, not a price score, and not a scam verdict.
              </p>
            ) : null}
            <h3 className="mt-5 text-sm font-semibold">What was read from this estimate</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Extracted lines come from the paste or upload. Entered lines are what you typed.
              Not read means that term was missing or could not be read. A blank is not a zero
              and not a complete quote. Estimate line items are not copied into Inventory.
            </p>
            <dl className="mt-3 grid gap-2 sm:grid-cols-2 text-sm">
              {estimateFacts.map((fact) => (
                <div key={fact.id} className="rounded-lg border bg-muted/30 px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{fact.label}</dt>
                  <dd className="font-semibold">{fact.value}</dd>
                  <dd className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    {fact.status === 'extracted'
                      ? 'Extracted'
                      : fact.status === 'entered'
                        ? 'Entered by you'
                        : 'Not read'}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" onClick={saveSummary}>
                <BookmarkPlus className="mr-1.5 h-4 w-4" aria-hidden />
                Save to My Move
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link
                  href="/tools/move-quote-check/compare"
                  onClick={() => saveCompareHandoffA(answers)}
                >
                  Compare a second estimate
                </Link>
              </Button>
            </div>
            {saveMsg ? <p className="mt-2 text-xs text-muted-foreground">{saveMsg}</p> : null}
            {report.questions.length ? (
              <div className="mt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Ask before you pay a deposit</h3>
                  <Button type="button" size="sm" variant="outline" onClick={copyQuestions}>
                    <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    {copied ? 'Copied' : 'Copy questions'}
                  </Button>
                </div>
                <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm leading-relaxed">
                  {report.questions.map((question) => (
                    <li key={question}>{question}</li>
                  ))}
                </ol>
              </div>
            ) : null}
            <dl className="mt-4 grid gap-2 sm:grid-cols-3 text-sm">
              <div className="rounded-lg border bg-muted/30 px-3 py-2">
                <dt className="text-xs text-muted-foreground">Estimate type</dt>
                <dd className="font-semibold">{report.estimateTypeLabel}</dd>
              </div>
              <div className="rounded-lg border bg-muted/30 px-3 py-2">
                <dt className="text-xs text-muted-foreground">Items to review</dt>
                <dd className="font-semibold">
                  {report.highCount + report.reviewCount}{' '}
                  <span className="font-normal text-muted-foreground">
                    ({report.highCount} higher priority)
                  </span>
                </dd>
              </div>
              <div className="rounded-lg border bg-muted/30 px-3 py-2">
                <dt className="text-xs text-muted-foreground">Info signals</dt>
                <dd className="font-semibold">{report.infoCount}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              Never labeled SAFE, UNSAFE, SCAM, or APPROVED — research checklist only. Not legal
              advice.
            </p>
          </div>

          {/* Directory / USDOT match panel */}
          <div className="rounded-2xl border bg-card p-5 shadow-sm">
            <h3 className="text-sm font-semibold">Company research match</h3>
            {matchLoading ? (
              <p className="mt-2 text-sm text-muted-foreground">Checking Move Trust Hub directory…</p>
            ) : directoryMatch ? (
              <div className="mt-2 space-y-2 text-sm">
                <p className="text-muted-foreground leading-relaxed">{directoryMatch.note}</p>
                {directoryMatch.matched && directoryMatch.profileHref ? (
                  <p>
                    <Link
                      href={directoryMatch.profileHref}
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                      onClick={() => trackQuoteCheckProfileMatchClick()}
                    >
                      Open matched profile
                      {directoryMatch.name ? ` — ${directoryMatch.name}` : ''}
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </p>
                ) : null}
                {(directoryMatch.verifyDotHref || report.verifyDotHref) && (
                  <p>
                    <Link
                      href={directoryMatch.verifyDotHref || report.verifyDotHref || '/verify-dot'}
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                      onClick={() => trackQuoteCheckVerifyDotClick()}
                    >
                      Verify DOT
                      {directoryMatch.usdot || answers.usdot
                        ? ` · USDOT ${directoryMatch.usdot || answers.usdot.replace(/\D/g, '')}`
                        : ''}
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </p>
                )}
              </div>
            ) : answers.usdot.replace(/\D/g, '') || answers.mcNumber.replace(/\D/g, '') ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Checking the saved USDOT or MC against the public FMCSA record.
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                Add a USDOT on the company step for directory matching.
              </p>
            )}
          </div>

          {report.exposureNote ? (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/80 p-5">
              <h3 className="text-sm font-semibold text-sky-950">
                Most you can be required to pay at delivery:{' '}
                {formatUsd(report.exposureNote.educationalMaxAtDelivery)}
              </h3>
              <p className="mt-2 text-sm text-sky-950/90 leading-relaxed">
                {report.exposureNote.explanation}
              </p>
            </div>
          ) : null}

          {userInventory ? (
            <div
              className="rounded-2xl border border-border bg-card p-5 shadow-sm"
              data-inventory-confirm={inventoryConfirmation}
            >
              <p className="text-sm leading-relaxed">{inventoryConfirmPrompt(userInventory)}</p>
              {inventoryLooksIncompleteOrOld(userInventory) ? (
                <p className="mt-2 text-sm font-medium">This inventory looks incomplete or old.</p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={inventoryConfirmation === 'yes' ? 'default' : 'outline'}
                  onClick={() => chooseInventory('yes')}
                >
                  Yes, compare
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={inventoryConfirmation === 'no' ? 'default' : 'outline'}
                  onClick={() => chooseInventory('no')}
                >
                  No, don't compare
                </Button>
                <Button type="button" size="sm" variant="outline" asChild>
                  <Link href="/moving-calculator">Update your saved inventory</Link>
                </Button>
              </div>
            </div>
          ) : null}

          {/* Phase 3 inventory comparison */}
          {report.inventoryComparison ? (
            <div
              className={cn(
                'rounded-2xl border p-5 shadow-sm',
                report.inventoryComparison.status === 'below' ||
                report.inventoryComparison.status === 'material_mismatch'
                  ? 'border-amber-300 bg-amber-50/90'
                  : report.inventoryComparison.status === 'above' ||
                      report.inventoryComparison.status === 'moderate_mismatch'
                    ? 'border-sky-200 bg-sky-50/80'
                    : report.inventoryComparison.status === 'aligned'
                      ? 'border-emerald-200 bg-emerald-50/70'
                      : 'border-border bg-card'
              )}
              data-inventory-compare={report.inventoryComparison.status}
            >
              <p className="text-xs font-semibold uppercase tracking-wider opacity-80">
                Inventory comparison
              </p>
              <h3 className="mt-1 text-base font-semibold tracking-tight">
                {report.inventoryComparison.headline}
              </h3>
              <p className="mt-2 text-sm leading-relaxed opacity-95">
                {report.inventoryComparison.body}
              </p>
              {(report.inventoryComparison.moverCuFt != null ||
                report.inventoryComparison.userCuFt != null) && (
                <dl className="mt-3 grid gap-2 sm:grid-cols-3 text-sm">
                  <div className="rounded-lg border border-black/5 bg-white/70 px-3 py-2">
                    <dt className="text-[11px] text-muted-foreground">Mover estimate</dt>
                    <dd className="font-semibold tabular-nums">
                      {report.inventoryComparison.moverCuFt != null
                        ? `~${Math.round(report.inventoryComparison.moverCuFt).toLocaleString('en-US')} cu. ft.`
                        : report.inventoryComparison.moverWeightLbs != null
                          ? `~${report.inventoryComparison.moverWeightLbs.toLocaleString('en-US')} lbs`
                          : '—'}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-black/5 bg-white/70 px-3 py-2">
                    <dt className="text-[11px] text-muted-foreground">Your inventory</dt>
                    <dd className="font-semibold tabular-nums">
                      {report.inventoryComparison.userCuFt != null
                        ? `~${Math.round(report.inventoryComparison.userCuFt).toLocaleString('en-US')} cu. ft.`
                        : '—'}
                      {report.inventoryComparison.userWeightLbs != null
                        ? ` · ~${report.inventoryComparison.userWeightLbs.toLocaleString('en-US')} lbs`
                        : ''}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-black/5 bg-white/70 px-3 py-2">
                    <dt className="text-[11px] text-muted-foreground">Difference</dt>
                    <dd className="font-semibold tabular-nums">
                      {report.inventoryComparison.absDiffCuFt != null
                        ? `~${Math.round(report.inventoryComparison.absDiffCuFt).toLocaleString('en-US')} cu. ft.`
                        : report.inventoryComparison.absDiffLbs != null
                          ? `~${report.inventoryComparison.absDiffLbs.toLocaleString('en-US')} lbs`
                          : '—'}
                      {report.inventoryComparison.pctDiffCuFt != null
                        ? ` · ~${report.inventoryComparison.pctDiffCuFt}%`
                        : report.inventoryComparison.pctDiffLbs != null
                          ? ` · ~${report.inventoryComparison.pctDiffLbs}%`
                          : ''}
                    </dd>
                  </div>
                </dl>
              )}
              <p className="mt-2 text-[11px] font-medium uppercase tracking-wide opacity-80">
                Status:{' '}
                {report.inventoryComparison.status === 'aligned'
                  ? 'Aligned'
                  : report.inventoryComparison.status === 'below'
                    ? 'Estimate is below your inventory'
                    : report.inventoryComparison.status === 'above'
                      ? 'Estimate is above your inventory'
                      : report.inventoryComparison.status === 'moderate_mismatch'
                        ? 'Review recommended'
                        : report.inventoryComparison.status === 'material_mismatch'
                          ? 'Material difference'
                          : report.inventoryComparison.status === 'declined'
                            ? 'Not compared'
                            : report.inventoryComparison.status === 'awaiting_confirmation'
                              ? 'Waiting for your answer'
                              : 'Comparison unavailable'}
              </p>
              <ul className="mt-3 space-y-1.5 text-sm">
                <li>
                  <button
                    type="button"
                    className="font-semibold text-primary hover:underline"
                    onClick={() => setStep('survey')}
                  >
                    Edit estimate volume/weight and re-run
                  </button>
                </li>
                <li className="text-xs text-muted-foreground leading-relaxed">
                  Ask the mover to confirm the inventory basis in writing before you sign.
                </li>
              </ul>
              {report.inventoryComparison.prompt ? (
                <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
                  {report.inventoryComparison.prompt}
                </p>
              ) : null}
            </div>
          ) : null}

          {sections.map((section) => (
            <section key={section.id} className="min-w-0 rounded-2xl border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold tracking-tight">{section.question}</h3>
                {section.id === 'next' ? (
                  <Button type="button" size="sm" variant="outline" onClick={copyQuestions}>
                    <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    {copied ? 'Copied' : 'Copy all'}
                  </Button>
                ) : null}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{section.lead}</p>
              {section.findings.length ? (
                <ul className="mt-3 space-y-3">
                  {section.findings.map((f) => (
                    <li
                      key={f.id}
                      className={cn('rounded-xl border p-4 text-sm', severityStyles(f.severity))}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wide opacity-80">
                          {f.severity} · {statusLabel(f.status)}
                        </span>
                      </div>
                      <p className="mt-1 font-semibold">{f.title}</p>
                      <p className="mt-1 break-words text-xs leading-relaxed opacity-90">{f.explanation}</p>
                      <p className="mt-2 text-xs font-medium">Action: {f.action}</p>
                      <p className="mt-1 text-[11px] opacity-75">{f.citation}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
              {section.id === 'next' ? (
                <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed">
                  {report.questions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ol>
              ) : null}
            </section>
          ))}

          {/* Save + next steps */}
          <div className="rounded-2xl border bg-card p-5 shadow-sm space-y-3">
            <h3 className="text-sm font-semibold">Save &amp; next research steps</h3>
            <Button type="button" variant="outline" size="sm" onClick={saveSummary}>
              <BookmarkPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Save summary to My Move (this device)
            </Button>
            {saveMsg ? <p className="text-xs text-muted-foreground">{saveMsg}</p> : null}
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Saves a compact summary only (estimate type, findings, USDOT/price if entered). Does
              not save raw pasted estimate text. No account required.
            </p>
            <ul className="space-y-2 text-sm">
              {directoryMatch?.profileHref ? (
                <li>
                  <Link
                    href={directoryMatch.profileHref}
                    className="font-semibold text-primary hover:underline"
                    onClick={() => trackQuoteCheckProfileMatchClick()}
                  >
                    Open matched mover profile
                  </Link>
                </li>
              ) : null}
              <li>
                <Link
                  href={
                    directoryMatch?.verifyDotHref ||
                    report.verifyDotHref ||
                    '/verify-dot'
                  }
                  className="font-semibold text-primary hover:underline"
                  onClick={() => trackQuoteCheckVerifyDotClick()}
                >
                  Verify DOT
                </Link>
              </li>
              <li>
                <Link
                  href="/tools/move-quote-check/compare"
                  className="font-semibold text-primary hover:underline"
                  onClick={() => saveCompareHandoffA(answers)}
                >
                  Compare a second estimate
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  className="font-semibold text-primary hover:underline"
                  onClick={() => {
                    setReport(null);
                    setDirectoryMatch(null);
                    setSaveMsg(null);
                    documentReadRef.current = 'manual';
                    uploadReadRef.current = null;
                    setStep('paste');
                  }}
                >
                  Analyze another estimate
                </button>
              </li>
              {fmcsaProfileHref(directoryMatch?.usdot || answers.usdot) ? (
                <li>
                  <a
                    href={fmcsaProfileHref(directoryMatch?.usdot || answers.usdot) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                  >
                    FMCSA profile
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  </a>
                </li>
              ) : null}
              <li>
                <Link href={MOVE_PLAN_HREF} className="font-semibold text-primary hover:underline">
                  Move Plan
                </Link>
              </li>
              <li>
                <Link href="/companies" className="font-semibold text-primary hover:underline">
                  Browse mover directory
                </Link>
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="outline" onClick={() => setStep('docs')}>
              Edit answers
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setAnswers(DEFAULT_ANSWERS);
                setReport(null);
                setFieldSources({});
                setPasteText('');
                setPasteNotices([]);
                setDirectoryMatch(null);
                setSaveMsg(null);
                documentReadRef.current = 'manual';
                uploadReadRef.current = null;
                setStep('start');
              }}
            >
              Start over
            </Button>
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            Move Quote Check is an independent research aid. It does not approve movers, set prices,
            or provide legal advice. Federal consumer materials and FMCSA records remain the primary
            sources for authority and rights information.
          </p>
        </section>
      ) : null}
    </div>
  );
}

function Section({
  title,
  help,
  children,
}: {
  title: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-6 shadow-sm">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {help ? <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{help}</p> : null}
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

function NavButtons({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  return (
    <div className="mt-6 flex flex-wrap gap-3">
      <Button type="button" variant="outline" onClick={onBack}>
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden />
        Back
      </Button>
      <Button type="button" onClick={onNext}>
        Continue
        <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
}

function FieldHint({ source }: { source?: string }) {
  if (!source) return null;
  return (
    <span className="mt-0.5 block text-[11px] font-normal text-primary/90">
      Suggested from upload/paste: {source}
    </span>
  );
}
