import { AudioLines, CircleCheck, CircleDashed, MicOff, TriangleAlert } from "lucide-react";

import type { AssessmentResult } from "@/lib/assessment/adapter";
import type { Preset } from "@/lib/assessment/word-readout";
import { format, useStrings } from "@/lib/i18n";
import type { SelfAssessment } from "@/lib/session/types";
import { cn } from "@/lib/utils";
import { ModelObservations } from "./model-observations";

const PRESET_LABEL_AR: Record<Preset, string> = {
  beginner: "حساسية المبتدئ",
  general: "الحساسية العادية",
  strict: "الحساسية المتقنة",
};

export function AssessmentStatus({ result }: { result: AssessmentResult | null }) {
  const t = useStrings();
  if (!result) return null;
  const Icon =
    result.status === "observed"
      ? AudioLines
      : result.status === "not_connected" || result.status === "setup_needed"
        ? CircleDashed
        : result.status === "no_recording"
          ? MicOff
          : result.status === "error"
            ? TriangleAlert
            : CircleCheck;
  const label =
    result.status === "completed"
      ? format(t.assessment.completed, { provider: result.providerId })
      : t.assessment[result.status];
  return (
    <>
      <p
        role="status"
        className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-gold-soft/80 px-3 py-1 text-xs font-semibold text-gold-foreground"
      >
        <Icon className="size-3.5 text-gold" aria-hidden="true" />
        {label}
      </p>
      {result.status === "completed" && result.method && (
        <p lang="ar" dir="rtl" className="basis-full text-xs text-muted-foreground">
          {result.method === "readout"
            ? `تم التصحيح بطريقة Quran Lab الرسمية (${PRESET_LABEL_AR[result.preset ?? "general"]}).`
            : "تمت مقارنة الأصوات المسموعة بالأصوات المتوقعة."}
        </p>
      )}
      {result.status === "completed" && result.transcript && (
        <p className="basis-full text-sm text-muted-foreground">
          <span className="font-medium text-heading">Heard: </span>
          <span lang="ar" dir="rtl" className="font-arabic">
            {result.transcript || "—"}
          </span>
        </p>
      )}
      {result.status === "completed" && result.observation && (
        <div className="basis-full">
          <ModelObservations observation={result.observation} />
        </div>
      )}
    </>
  );
}

const SELF_STYLES: Record<SelfAssessment, string> = {
  correct: "bg-success-soft text-success border-success/35",
  minor: "bg-warning-soft text-warning border-warning/35",
  revise: "bg-destructive-soft text-destructive border-destructive/35",
};

export function SelfAssessmentBadge({ value }: { value: SelfAssessment | null }) {
  const t = useStrings();
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        value ? SELF_STYLES[value] : "border-border bg-muted text-muted-foreground",
      )}
    >
      {value ? t.assessment[value] : t.assessment.unrated}
    </span>
  );
}

export const selfAssessmentTone = SELF_STYLES;
