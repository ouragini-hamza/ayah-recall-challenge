import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { quranLab } from "@/lib/assessment/quranlab";
import { useStrings } from "@/lib/i18n";

export function QuranLabSample() {
  const t = useStrings();
  const [visible, setVisible] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ text: string; diagnosis: unknown } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setVisible(new URLSearchParams(window.location.search).has("quranlab-sample"));
  }, []);

  if (!import.meta.env.DEV || !visible) return null;

  const runSample = async () => {
    setRunning(true);
    setFailed(false);
    setResult(null);
    try {
      setResult(await quranLab.runSampleClip());
    } catch (error) {
      console.error("[tajweedformer] sample clip failed", error);
      setFailed(true);
    } finally {
      setRunning(false);
    }
  };

  return (
    <aside className="mx-auto mt-6 grid max-w-5xl gap-3 rounded-xl border border-border bg-card p-4 text-sm">
      <h2 className="font-semibold text-primary-deep">{t.quranlab.sampleTitle}</h2>
      <Button className="w-fit" disabled={running} onClick={() => void runSample()}>
        {running ? t.quranlab.sampleRunning : t.quranlab.sampleButton}
      </Button>
      {failed && <p role="alert">{t.quranlab.sampleFailed}</p>}
      {result && (
        <div className="grid gap-3">
          <div>
            <p className="font-medium">{t.quranlab.sampleHeard}</p>
            <pre dir="auto" className="mt-1 whitespace-pre-wrap rounded-md bg-muted p-3">
              {result.text}
            </pre>
          </div>
          <div>
            <p className="font-medium">{t.quranlab.sampleDiagnosis}</p>
            <pre
              dir="ltr"
              className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs"
            >
              {JSON.stringify(result.diagnosis, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </aside>
  );
}
