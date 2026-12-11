import { queryOptions } from "@tanstack/react-query";
import type { Riwayah } from "./types";
import { fetchQuranMeta } from "./service";

export const quranMetaQuery = (riwayah: Riwayah = "hafs") =>
  queryOptions({
    queryKey: ["quran", "meta", riwayah],
    queryFn: () => fetchQuranMeta(riwayah),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 2,
  });
