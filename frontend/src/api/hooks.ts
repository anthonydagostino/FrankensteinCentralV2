import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getJson, sendJson } from "./client";
import type {
  AttentionData,
  BenefitsData,
  BenefitsSummary,
  BriefData,
  BucketData,
  BucketItem,
  CalendarData,
  CardData,
  ContainersData,
  Envelope,
  FinanceSummary,
  FitnessData,
  FitnessSettings,
  Me,
  MuscleMap,
  MuscleMapInput,
  OuraAuthStatus,
  OuraData,
  PlaceHit,
  PlexData,
  ProbesData,
  PublicConfig,
  RecurringData,
  SettingsData,
  StatusRow,
  SubwayData,
  TrainingData,
  TripsData,
  TransactionRow,
  TransitData,
  UnclassifiedData,
  VaultData,
  Visit,
  VisitInput,
  WeatherData,
  WithingsAuthStatus,
  WithingsData,
  LlmData,
  ModeData,
  ModeHistory,
  ModeSettings,
  SimulateBody,
  SimulateResult,
  OverrideUntil,
  ModeName,
  LocationTokenReply,
} from "./types";

const MIN = 60_000;

/** Query keys of every view derived from the Firefly cache; invalidated together after a sync or override. */
const FIREFLY_KEYS = [["finance"], ["transactions"], ["cards"], ["benefits"], ["unclassified"], ["recurring"], ["attention"]] as const;

function invalidateFirefly(qc: ReturnType<typeof useQueryClient>) {
  for (const queryKey of FIREFLY_KEYS) void qc.invalidateQueries({ queryKey });
}

/** Polls one module envelope. Named use* because it wraps useQuery. */
const WARMUP_INTERVAL = 5_000;

/** Right after the backend starts, a module answers with an error envelope and no fetched_at until its first refresh lands. */
export const awaitingFirstRefresh = (env: Envelope<unknown> | undefined): boolean => !!env && env.status === "error" && env.fetched_at === null;

function useEnvelope<T>(key: unknown[], url: string, interval: number, enabled = true) {
  return useQuery<Envelope<T>>({
    queryKey: key,
    queryFn: () => getJson<Envelope<T>>(url),
    refetchInterval: (query) => (awaitingFirstRefresh(query.state.data) ? WARMUP_INTERVAL : interval),
    enabled,
    staleTime: Math.min(interval, 30_000),
  });
}

const withLocation = (path: string, location?: string) => (location ? `${path}?location=${encodeURIComponent(location)}` : path);

export const useMe = (options: { refetchInterval?: number } = {}) =>
  useQuery<Me>({ queryKey: ["me"], queryFn: () => getJson<Me>("/api/auth/me"), staleTime: 30_000, retry: 2, refetchInterval: options.refetchInterval });
export const usePublicConfig = (enabled = true) =>
  useQuery<PublicConfig>({
    queryKey: ["config"],
    queryFn: () => getJson<PublicConfig>("/api/config/public"),
    staleTime: 5 * MIN,
    refetchInterval: 30 * MIN,
    enabled,
  });

// Slow sources are polled as often as the backend refreshes them (interval_seconds of each integration). The calendar,
// trains, subway, attention and brief are polled faster, because they show minutes that count down.
export const useAttention = (location?: string) => useEnvelope<AttentionData>(["attention", location], withLocation("/api/attention", location), MIN);
export const useWeather = (location?: string) => useEnvelope<WeatherData>(["weather", location], withLocation("/api/weather", location), 5 * MIN);
export const useCalendar = (days = 7) => useEnvelope<CalendarData>(["calendar", days], `/api/calendar?days=${days}`, 2 * MIN);
export const useFinance = () => useEnvelope<FinanceSummary>(["finance"], "/api/finance/summary", 10 * MIN);
export const useTransactions = (limit = 15) =>
  useEnvelope<{ transactions: TransactionRow[] }>(["transactions", limit], `/api/finance/transactions?limit=${limit}`, 10 * MIN);
export const useRecurring = () => useEnvelope<RecurringData>(["recurring"], "/api/finance/recurring", 10 * MIN);
export const useCards = () => useEnvelope<{ cards: CardData[] }>(["cards"], "/api/cards", 10 * MIN);
export const useBenefits = (year?: number) => useEnvelope<BenefitsData>(["benefits", year], `/api/benefits${year ? `?year=${year}` : ""}`, 10 * MIN);
export const useBenefitsSummary = () => useEnvelope<BenefitsSummary>(["benefits", "summary"], "/api/benefits?compact=1", 10 * MIN);
export const useUnclassified = (enabled = true) => useEnvelope<UnclassifiedData>(["unclassified"], "/api/benefits/unclassified", 10 * MIN, enabled);
export const usePlex = () => useEnvelope<PlexData>(["plex"], "/api/plex", 30_000);
export const useTraining = () => useEnvelope<TrainingData>(["lockin"], "/api/lockin", 5 * MIN);
export const useFitness = () => useEnvelope<FitnessData>(["fitness"], "/api/fitness", 5 * MIN);
export const useFitnessSettings = () =>
  useQuery<FitnessSettings>({ queryKey: ["fitness-settings"], queryFn: () => getJson<FitnessSettings>("/api/fitness/settings") });
export const useMuscleMap = () => useQuery<MuscleMap>({ queryKey: ["muscle-map"], queryFn: () => getJson<MuscleMap>("/api/fitness/muscle-map") });
export const useVault = () => useEnvelope<VaultData>(["vault"], "/api/vault", MIN);
export const useContainers = () => useEnvelope<ContainersData>(["containers"], "/api/containers", 15_000);
export const useBucket = () => useEnvelope<BucketData>(["bucket"], "/api/bucket", 5 * MIN);
export const useTrips = () => useEnvelope<TripsData>(["trips"], "/api/trips", 10 * MIN);
/** City lookup for a new pin: nothing is asked until two characters are typed. */
export const usePlaceSearch = (q: string) =>
  useQuery<{ places: PlaceHit[]; error: string | null }>({
    queryKey: ["places", q],
    queryFn: () => getJson<{ places: PlaceHit[]; error: string | null }>(`/api/trips/places?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 2,
    staleTime: 10 * MIN,
  });
export const useOura = () => useEnvelope<OuraData>(["oura"], "/api/oura", 10 * MIN);
export const useOuraAuth = () =>
  useQuery<OuraAuthStatus>({ queryKey: ["oura-auth"], queryFn: () => getJson<OuraAuthStatus>("/api/oura/auth/status"), staleTime: 30_000 });
export const useWithings = () => useEnvelope<WithingsData>(["withings"], "/api/withings", 10 * MIN);
export const useWithingsAuth = () =>
  useQuery<WithingsAuthStatus>({
    queryKey: ["withings-auth"],
    queryFn: () => getJson<WithingsAuthStatus>("/api/withings/auth/status"),
    staleTime: 30_000,
  });
export const useTransit = () => useEnvelope<TransitData>(["transit"], "/api/transit", MIN);
export const useSubway = () => useEnvelope<SubwayData>(["subway"], "/api/subway", 30_000);
export const useBrief = (location?: string) => useEnvelope<BriefData>(["brief", location], withLocation("/api/brief", location), MIN);
export const useLlm = () => useEnvelope<LlmData>(["llm"], "/api/llm", 5 * MIN);
export const useProbes = () => useEnvelope<ProbesData>(["probes"], "/api/probes", MIN);
export const useStatus = () =>
  useQuery<{ integrations: StatusRow[]; mock_mode: boolean }>({ queryKey: ["status"], queryFn: () => getJson("/api/status"), refetchInterval: 30_000 });
export const useSettings = () => useQuery<SettingsData>({ queryKey: ["settings"], queryFn: () => getJson<SettingsData>("/api/settings") });

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values: Record<string, string | null>) => sendJson<{ ok: boolean }>("/api/settings", "POST", { values }),
    onSuccess: (_, values) => {
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["config"] });
      // only a pinned card account changes the money views; the rest can change the weather, the brief and what needs attention
      if (Object.keys(values).some((key) => key.startsWith("card_account:"))) invalidateFirefly(qc);
      else for (const queryKey of [["weather"], ["attention"], ["brief"]]) void qc.invalidateQueries({ queryKey });
    },
  });
}

export function useSaveOverride() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { journal_id: number; classification: string; benefit_id?: string | null; period_key?: string | null; note?: string | null }) =>
      sendJson<{ ok: boolean }>("/api/benefits/overrides", "POST", body),
    onSuccess: () => invalidateFirefly(qc),
  });
}

export function useDeleteOverride() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/benefits/overrides/${id}`, "DELETE"),
    onSuccess: () => invalidateFirefly(qc),
  });
}

export function useManualUsage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { benefit_id: string; period_key: string; amount?: string | null; used: boolean; note?: string | null }) =>
      sendJson<{ ok: boolean }>("/api/benefits/manual", "POST", body),
    onSuccess: () => invalidateFirefly(qc),
  });
}

/** Query keys refreshed after a fitness settings or muscle map change. */
function invalidateFitness(qc: ReturnType<typeof useQueryClient>) {
  for (const queryKey of [["fitness"], ["fitness-settings"], ["muscle-map"]]) void qc.invalidateQueries({ queryKey });
}

export function useSaveFitnessSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<FitnessSettings>) => sendJson<FitnessSettings>("/api/fitness/settings", "PUT", body),
    onSuccess: () => invalidateFitness(qc),
  });
}

export function useSaveMuscleEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MuscleMapInput) => sendJson<MuscleMap>("/api/fitness/muscle-map", "PUT", body),
    onSuccess: () => invalidateFitness(qc),
  });
}

export function useRestartContainer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => sendJson<{ ok: boolean }>(`/api/containers/${id}/restart`, "POST"),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["containers"] }),
  });
}

export function useRecurringIgnore() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { key: string; ignore: boolean }) => sendJson<{ ok: boolean }>("/api/finance/recurring/ignore", "POST", body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring"] });
      void qc.invalidateQueries({ queryKey: ["attention"] });
    },
  });
}

export function useFinanceSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => sendJson<{ ok: boolean; refresh_in_seconds?: number }>("/api/finance/sync", "POST"),
    // the backend re-reads Firefly 90 s after the importer is triggered; refresh every Firefly view just after
    onSuccess: (result) => setTimeout(() => invalidateFirefly(qc), ((result.refresh_in_seconds ?? 90) + 5) * 1000),
  });
}

export function useBriefSend() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => sendJson<{ ok: boolean; error: string | null }>("/api/brief/send", "POST"),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["brief"] }),
  });
}

export const useMode = () =>
  useQuery<Envelope<ModeData>>({ queryKey: ["mode"], queryFn: () => getJson<Envelope<ModeData>>("/api/mode"), refetchInterval: 60_000 });

export function useModeOverride() {
  const qc = useQueryClient();
  const settle = () => {
    for (const queryKey of [["mode"], ["attention"], ["brief"]]) void qc.invalidateQueries({ queryKey });
  };
  const set = useMutation({
    mutationFn: (body: { mode: ModeName; until?: OverrideUntil; date?: string }) => sendJson<Envelope<ModeData>>("/api/mode/override", "POST", body),
    onSuccess: (env) => {
      qc.setQueryData(["mode"], env);
      settle();
    },
  });
  const clear = useMutation({
    mutationFn: () => sendJson<Envelope<ModeData>>("/api/mode/override", "DELETE"),
    onSuccess: (env) => {
      qc.setQueryData(["mode"], env);
      settle();
    },
  });
  return { set, clear };
}

export function useLocationToken() {
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: () => sendJson<LocationTokenReply>("/api/mode/location-token", "POST"),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["mode"] }),
  });
  const revoke = useMutation({
    mutationFn: () => sendJson<Envelope<ModeData>>("/api/mode/location-token", "DELETE"),
    onSuccess: (env) => {
      qc.setQueryData(["mode"], env);
      create.reset();
    },
  });
  return { create, revoke };
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (password: string) => sendJson<{ ok: boolean }>("/api/auth/login", "POST", { password }),
    onSuccess: () => void qc.invalidateQueries(),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => sendJson<{ ok: boolean }>("/api/auth/logout", "POST"), onSuccess: () => qc.clear() });
}

/** Check off, add, rename or delete a bucket list item. The list is patched in place first (Doherty), then refetched. */
export function useBucketMutations() {
  const qc = useQueryClient();
  const patchLocal = (fn: (items: BucketItem[]) => BucketItem[]) =>
    qc.setQueryData<Envelope<BucketData>>(["bucket"], (old) => {
      if (!old?.data) return old;
      const items = fn(old.data.items);
      return { ...old, data: { ...old.data, items, total: items.length, done: items.filter((i) => i.done).length } };
    });
  const settle = () => void qc.invalidateQueries({ queryKey: ["bucket"] });
  const toggle = useMutation({
    mutationFn: ({ id, done }: { id: number; done: boolean }) => sendJson<{ ok: boolean; item: BucketItem }>(`/api/bucket/${id}`, "PATCH", { done }),
    onMutate: ({ id, done }) => patchLocal((items) => items.map((i) => (i.id === id ? { ...i, done, done_at: done ? new Date().toISOString() : null } : i))),
    onSettled: settle,
  });
  const add = useMutation({
    mutationFn: (title: string) => sendJson<{ ok: boolean; item: BucketItem }>("/api/bucket", "POST", { title }),
    onSettled: settle,
  });
  const remove = useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/bucket/${id}`, "DELETE"),
    onMutate: (id) => patchLocal((items) => items.filter((i) => i.id !== id)),
    onSettled: settle,
  });
  return { toggle, add, remove };
}

export function useWithingsDisconnect() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => sendJson<{ ok: boolean }>("/api/withings/auth/disconnect", "POST"),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["withings-auth"] });
      void qc.invalidateQueries({ queryKey: ["withings"] });
      void qc.invalidateQueries({ queryKey: ["status"] });
    },
  });
}

export function useOuraDisconnect() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => sendJson<{ ok: boolean }>("/api/oura/auth/disconnect", "POST"),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["oura-auth"] });
      void qc.invalidateQueries({ queryKey: ["oura"] });
      void qc.invalidateQueries({ queryKey: ["status"] });
    },
  });
}

/** Add, edit or delete a visited place. Deletes drop the pin at once (Doherty); everything refetches afterwards. */
export function useTripMutations() {
  const qc = useQueryClient();
  const patchLocal = (fn: (visits: Visit[]) => Visit[]) =>
    qc.setQueryData<Envelope<TripsData>>(["trips"], (old) => {
      if (!old?.data) return old;
      const visits = fn(old.data.visits);
      return { ...old, data: { ...old.data, visits, places: visits.length, countries: [...new Set(visits.map((v) => v.country))].sort() } };
    });
  const settle = () => void qc.invalidateQueries({ queryKey: ["trips"] });
  const add = useMutation({
    mutationFn: (body: VisitInput) => sendJson<{ ok: boolean; visit: Visit }>("/api/trips", "POST", body),
    onSettled: settle,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: Partial<VisitInput> & { id: number }) => sendJson<{ ok: boolean; visit: Visit }>(`/api/trips/${id}`, "PATCH", body),
    onSuccess: (res) => patchLocal((visits) => visits.map((v) => (v.id === res.visit.id ? res.visit : v))),
    onSettled: settle,
  });
  const remove = useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/trips/${id}`, "DELETE"),
    onMutate: (id) => patchLocal((visits) => visits.filter((v) => v.id !== id)),
    onSettled: settle,
  });
  return { add, update, remove };
}

export const useModeHistory = (days = 30) =>
  useQuery<ModeHistory>({ queryKey: ["mode-history", days], queryFn: () => getJson<ModeHistory>(`/api/mode/history?days=${days}`) });
export const useModeSettings = () => useQuery<ModeSettings>({ queryKey: ["mode-settings"], queryFn: () => getJson<ModeSettings>("/api/mode/settings") });
export function useSaveModeSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<ModeSettings>) => sendJson<ModeSettings>("/api/mode/settings", "PUT", body),
    onSuccess: (data) => {
      qc.setQueryData(["mode-settings"], data);
      for (const queryKey of [["mode"], ["mode-history"], ["attention"], ["brief"]]) void qc.invalidateQueries({ queryKey });
    },
  });
}
export const useSimulateMode = () => useMutation({ mutationFn: (body: SimulateBody) => sendJson<SimulateResult>("/api/mode/simulate", "POST", body) });
