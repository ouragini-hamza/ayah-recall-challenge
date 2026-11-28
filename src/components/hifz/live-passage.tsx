import { normalizeWord } from "@/lib/assessment/arabic";
import { sourceWords, type AlignedAyahEvidence } from "@/lib/assessment/corrections";
import type { Ayah } from "@/lib/quran/types";
import { cn } from "@/lib/utils";

const DIGITS = "٠١٢٣٤٥٦٧٨٩";
const arabicNumber = (n: number) => String(n).replace(/\d/g, (d) => DIGITS[Number(d)] ?? d);

const TONE: Record<AlignedAyahEvidence["issues"][number]["category"], string> = {
  substituted: "bg-destructive-soft text-destructive",
  omitted: "bg-warning-soft text-warning",
  inserted_repeated: "bg-warning-soft text-warning",
  pronunciation: "bg-primary/10 text-primary",
};

interface LivePassageProps {
  ayahs: readonly Ayah[];
  /** Source tokens before this index are shown, per ayah. */
  revealedUntil: readonly number[];
  evidence: readonly AlignedAyahEvidence[];
}

/** The passage as it is being recited: only words already said are shown, each marked as it is judged. */
export function LivePassage({ ayahs, revealedUntil, evidence }: LivePassageProps) {
  return (
    <p lang="ar" dir="rtl" className="quran-text text-3xl leading-[2.6] sm:text-4xl">
      {ayahs.map((ayah, ayahIndex) => {
        const tokens = sourceWords(ayah.text);
        const until = revealedUntil[ayahIndex] ?? 0;
        const issues = evidence[ayahIndex]?.issues ?? [];
        let lastReal = -1;
        tokens.forEach((token, index) => {
          if (normalizeWord(token.text).length > 0) lastReal = index;
        });
        return (
          <span key={ayah.key}>
            {tokens.map((token, index) => {
              if (index >= until) return null;
              const issue = issues.find((i) => index >= i.wordSpan.start && index < i.wordSpan.end);
              return (
                <span
                  key={index}
                  title={issue?.explanation}
                  className={cn(
                    "rounded-md px-1 transition-colors",
                    issue ? TONE[issue.category] : "text-success",
                    issue?.reviewNeeded && "underline decoration-dashed",
                  )}
                >
                  {token.text}{" "}
                </span>
              );
            })}
            {until > lastReal && lastReal >= 0 && (
              <span className="text-gold">﴿{arabicNumber(ayah.ayahNumber)}﴾ </span>
            )}
          </span>
        );
      })}
    </p>
  );
}
