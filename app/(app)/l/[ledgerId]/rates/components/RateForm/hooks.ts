import { useToast } from "@/components/ui/Toast";
import { nowIn, toLocalDateTime } from "@/lib/format";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { newestFirst, rateLabel, supersededIds } from "../RatesScreen/utils";
import type { RateFormProps, RateValues } from "./types";
import { rateSchema, valuesOf } from "./utils";

export function useRateForm({ rates, start, onDone }: RateFormProps) {
  const { ledgerId, ledger, currencies, readOnlyReason } = useCurrentLedger();
  const { timezone, functionalCurrency, defaultRateSource } = ledger;
  const toast = useToast();
  const utils = trpc.useUtils();
  const superseded = supersededIds(rates);
  const inForce = newestFirst(rates).filter((rate) => !superseded.has(rate.id));

  const add = trpc.rate.add.useMutation({
    onSettled: () => {
      void utils.rate.invalidate();
      void utils.report.invalidate();
    },
  });
  const form = useForm<RateValues, ReturnType<ReturnType<typeof rateSchema>["parse"]>>({
    schema: rateSchema({ inForce, currencies, timezone }),
    initial: {
      base: start.base ?? null,
      quote: start.quote ?? functionalCurrency,
      rate: "",
      at: start.at === undefined ? nowIn(timezone) : toLocalDateTime(start.at, timezone),
      source: defaultRateSource,
      isCorrection: start.target !== undefined,
      supersedesId: null,
      ...(start.target && valuesOf(start.target, timezone)),
    },
    onSubmit: async (rate, { idempotencyKey }) => {
      await add.mutateAsync({ ledgerId, rateId: idempotencyKey, ...rate });
      toast.success("Rate saved.");
      onDone();
    },
  });

  function chooseTarget(id: string) {
    const target = inForce.find((rate) => rate.id === id);
    if (target === undefined) return;
    const taken = valuesOf(target, timezone);
    for (const field of ["base", "quote", "source", "at", "supersedesId"] as const) form.setField(field, taken[field]);
  }

  return {
    form,
    timezone,
    defaultRateSource,
    readOnlyReason,
    chooseTarget,
    currencyOptions: currencies.map(({ code }) => ({ value: code, label: code })),
    targetOptions: inForce.map((rate) => ({ value: rate.id, label: rateLabel(rate, timezone) })),
  };
}
