import { Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface NumberStepperProps {
  id: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
  describedBy?: string;
}

export function NumberStepper({ id, value, min, max, onChange, label, describedBy }: NumberStepperProps) {
  const safe = Number.isFinite(value) ? value : min;
  return (
    <div className="inline-flex w-fit items-center gap-1.5 rounded-2xl border border-border/80 bg-background/70 p-1.5 shadow-inner">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-9 rounded-xl bg-card shadow-sm hover:bg-accent"
        onClick={() => onChange(Math.max(min, safe - 1))}
        disabled={safe <= min}
        aria-label={`Decrease ${label}`}
      >
        <Minus />
      </Button>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : ""}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
        className="h-9 w-16 border-0 bg-transparent px-1 text-center font-display text-2xl font-bold tabular-nums text-heading shadow-none focus-visible:bg-transparent focus-visible:ring-0"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-9 rounded-xl bg-card shadow-sm hover:bg-accent"
        onClick={() => onChange(Math.min(max, safe + 1))}
        disabled={safe >= max}
        aria-label={`Increase ${label}`}
      >
        <Plus />
      </Button>
    </div>
  );
}
