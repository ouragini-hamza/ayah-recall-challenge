import type { RawObservation } from "@/lib/assessment/quranlab-inference";
import { format, useStrings } from "@/lib/i18n";

export function ModelObservations({ observation, riwayah = "hafs" }: { observation: RawObservation; riwayah?: "hafs" | "qalun" }) {
  const t = useStrings();
  return (
    <details className="mt-4 border-t border-border pt-3 text-sm">
      <summary className="cursor-pointer font-medium text-primary">
        {t.quranlab.observations}
      </summary>
      <div className="mt-3 grid min-w-0 gap-3">
        {riwayah === "qalun" ? (
          <div lang="ar" dir="rtl" className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm leading-7 text-foreground">
            <p className="font-semibold">وضع التدريب برواية قالون</p>
            <p>يعرض هذا القسم الأصوات التي تعرّف عليها TajweedFormer V4 من تسجيلك فقط. لا توجد حالياً سلسلة أصوات مرجعية ولا عتبات معايرة معتمدة لقالون، لذلك لن نلوّن الكلمات على أنها أخطاء ولن نحسب درجة آلية.</p>
            <p className="mt-2 text-xs text-muted-foreground">يمكنك مراجعة التلاوة وتقييم حفظك بنفسك. لا تُعامل مخرجات النموذج كحكم على صحة القراءة.</p>
          </div>
        ) : (
          <p className="text-muted-foreground">{t.quranlab.notCorrections}</p>
        )}
        <p className="text-xs text-muted-foreground">{t.quranlab.caution}</p>
        <p dir="ltr" className="break-words rounded-md bg-muted p-3 font-mono">
          {observation.text || t.quranlab.noTokens}
        </p>
        <p className="text-xs text-muted-foreground">
          {format(t.quranlab.decoding, {
            settled: observation.settled,
            final: observation.isFinal ? t.quranlab.yes : t.quranlab.no,
          })}
        </p>
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-start text-xs" dir="ltr">
            <thead>
              <tr>
                {[
                  t.quranlab.token,
                  t.quranlab.start,
                  t.quranlab.peak,
                  t.quranlab.end,
                  t.quranlab.confidence,
                ].map((label) => (
                  <th key={label} className="p-1 text-start">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {observation.tokens.map((token, i) => (
                <tr key={`${token.id}-${i}`}>
                  <td className="p-1 font-mono">{token.name}</td>
                  <td>{token.firstMs}</td>
                  <td>{token.peakMs}</td>
                  <td>{token.lastMs}</td>
                  <td>{token.confidence === null ? "—" : token.confidence.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {riwayah === "hafs" && (
          <p className="text-xs text-muted-foreground">
            {observation.capture.reference
              ? `Expected sounds loaded for ${observation.capture.reference.length} ayah(s).`
              : `Expected sounds not loaded: ${observation.capture.referenceError ?? "unknown"}`}
          </p>
        )}
        <button
          type="button"
          className="w-fit rounded-md border border-border px-3 py-1.5 text-sm font-medium text-primary hover:bg-muted"
          onClick={() => {
            const blob = new Blob([JSON.stringify(observation)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `model-capture-${Date.now()}.json`;
            link.click();
            URL.revokeObjectURL(url);
          }}
        >
          Download model data (JSON, no audio)
        </button>
        <details>
          <summary className="cursor-pointer">{t.quranlab.heads}</summary>
          <div className="mt-2 grid gap-2">
            {observation.heads.map((head) => (
              <div key={head.name} className="min-w-0 text-xs">
                <p className="font-mono">
                  {head.name} · {head.frameMs} ms · {head.frames} × {head.classes}
                </p>
                <p className="break-all font-mono text-muted-foreground">
                  {head.sample.map((value) => value.toFixed(4)).join(", ")}
                </p>
              </div>
            ))}
          </div>
        </details>
        {riwayah === "hafs" && (
        <details>
          <summary className="cursor-pointer">Tajweed reference data (Quran Lab 4.1)</summary>
          <p className="mt-2 text-xs text-muted-foreground">
            {observation.capture.referenceDetails
              ? `Loaded ${observation.capture.referenceDetails.reduce((total, ayah) => total + ayah.words.length, 0)} word records across ${observation.capture.referenceDetails.length} ayah(s). These are reference expectations, not a judgement of the recitation.`
              : (observation.capture.referenceDetailsError ??
                "The runtime does not expose the 4.1 reference records.")}
          </p>
          {observation.capture.referenceDetails && (
            <pre
              dir="ltr"
              className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs"
            >
              {JSON.stringify(
                {
                  names: observation.capture.referenceNames,
                  ayahs: observation.capture.referenceDetails,
                },
                null,
                2,
              )}
            </pre>
          )}
        </details>
        )}
        {riwayah === "hafs" && (
        <details>
          <summary className="cursor-pointer">{t.quranlab.calibration}</summary>
          <p className="mt-2 text-xs text-muted-foreground">{t.quranlab.limits}</p>
          <pre
            dir="ltr"
            className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs"
          >
            {observation.calibration
              ? JSON.stringify(observation.calibration, null, 2)
              : t.quranlab.calibrationMissing}
          </pre>
        </details>
        )}
      </div>
    </details>
  );
}
