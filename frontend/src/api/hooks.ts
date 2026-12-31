import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { applyMusicPress } from "../lib/music";
import { applyPress } from "../lib/smarthome";
import { getJson, sendJson } from "./client";
import type {
  EnergyData,
  SubscriptionsData,
  MilestonesData,
  Renewal,
  RenewalInput,
  RenewalsData,
  AttentionData,
  AuthStatus,
  BenefitsData,
  BenefitsSummary,
  BriefData,
  BucketData,
  BucketItem,
  CalendarData,
  CardData,
  CashbackData,
  ContainersData,
  Envelope,
  FinanceSummary,
  GoalRow,
  GoalsData,
  PaycheckData,
  PaycheckPlan,
  FitnessData,
  FitnessSettings,
  HomelabData,
  HomePress,
  LlmData,
  LocationTokenReply,
  Me,
  ModeData,
  ModeHistory,
  ModeName,
  ModeSettings,
  MuscleMap,
  MusicAlarmDraft,
  MusicData,
  MusicPress,
  MuscleMapInput,
  NetWorthData,
  OuraData,
  OverrideUntil,
  PlaceHit,
  PlannedTrip,
  PlansData,
  PlexData,
  ProbesData,
  PublicConfig,
  RecurrenceRow,
  RecurringData,
  RestockData,
  SalaryData,
  SalaryEntry,
  SalaryInput,
  SettingsData,
  CharacterData,
  LettersData,
  OathSize,
  SealKind,
  GearSlot,
  DecisionInput,
  WeeklyData,
  SmartHomeData,
  SmartHomeSetup,
  SimulateBody,
  SimulateResult,
  StatusRow,
  SubwayData,
  TrainingData,
  TransactionRow,
  TransitData,
  TripInput,
  Task,
  TaskInput,
  TasksData,
  TaskStatus,
  TripItem,
  TripsData,
  UnclassifiedData,
  VaultData,
  Visit,
  VisitInput,
  WeatherData,
  WithingsData,
  YearData,
  CityData,
} from "./types";
import { readPlaces, readStreets, type Place, type PlaceFile, type StreetFile, type Streets } from "../lib/city";
import { moved, taskCounts } from "../lib/tasks";

const MIN = 60_000;

type Keys = readonly QueryKey[];

/** Query keys of every view derived from the Firefly cache; refreshed together after a sync or override. */
const FIREFLY_KEYS: Keys = [
  ["finance"],
  ["transactions"],
  ["cards"],
  ["benefits"],
  ["unclassified"],
  ["recurring"],
  ["goals"],
  ["paycheck"],
  ["year"],
  ["attention"],
];
/** Query keys refreshed after a fitness settings or muscle map change. */
const FITNESS_KEYS: Keys = [["fitness"], ["fitness-settings"], ["muscle-map"]];

const refresh = (qc: QueryClient, keys: Keys) => keys.forEach((queryKey) => void qc.invalidateQueries({ queryKey }));

/**
 * A mutation that sends one request and then refetches `keys`. A fixed `url` gets the variables as its JSON body;
 * a `url` built from the variables (an id) gets no body.
 */
function useSend<V = void, R = { ok: boolean }>(method: "POST" | "PUT" | "DELETE", url: string | ((variables: V) => string), keys: Keys) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (variables: V) => (typeof url === "string" ? sendJson<R>(url, method, variables) : sendJson<R>(url(variables), method)),
    onSuccess: () => refresh(qc, keys),
  });
}

const WARMUP_INTERVAL = 5_000;

/** Right after the backend starts, a module answers with an error envelope and no fetched_at until its first refresh lands. */
export const awaitingFirstRefresh = (env: Envelope<unknown> | undefined): boolean => !!env && env.status === "error" && env.fetched_at === null;

/** Polls one module envelope. */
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

// How often a page asks. Slow sources are asked a little more often than the backend refreshes them, so their cards stay
// under the age that adds an "Updated" line (lib/freshness.ts). The calendar, trains, subway, attention and brief are polled faster, because they show minutes that count down.
export const useAttention = (location?: string) => useEnvelope<AttentionData>(["attention", location], withLocation("/api/attention", location), MIN);
export const useWeather = (location?: string) => useEnvelope<WeatherData>(["weather", location], withLocation("/api/weather", location), 3 * MIN);
export const useCalendar = (days = 7) => useEnvelope<CalendarData>(["calendar", days], `/api/calendar?days=${days}`, 2 * MIN);
export const useFinance = () => useEnvelope<FinanceSummary>(["finance"], "/api/finance/summary", 5 * MIN);
export const useTransactions = (limit = 15, q = "", cardsOnly = false) =>
  useEnvelope<{ transactions: TransactionRow[] }>(
    ["transactions", limit, q, cardsOnly],
    `/api/finance/transactions?limit=${limit}${q ? `&q=${encodeURIComponent(q)}` : ""}${cardsOnly ? "&cards_only=true" : ""}`,
    5 * MIN,
  );
/** Firefly's own recurring transactions, with their on/off switch. */
export const useRecurrences = () => useEnvelope<{ recurrences: RecurrenceRow[] }>(["recurrences"], "/api/finance/recurrences", 5 * MIN);
export function useRecurrenceActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; active: boolean }) =>
      sendJson<{ ok: boolean; id: string; active: boolean }>(`/api/finance/recurrences/${v.id}`, "POST", { active: v.active }),
    onSuccess: () => refresh(qc, [["recurrences"]]),
  });
}
/** Mark a purchase as paid from savings (account_id), or clear the mark (null). Every money view reads the marks. */
export const useGoals = () => useEnvelope<GoalsData>(["goals"], "/api/finance/goals", 5 * MIN);
export const usePaycheck = () => useEnvelope<PaycheckData>(["paycheck"], "/api/finance/paycheck", 5 * MIN);
/** The year card; without a year, this one. Last year can be asked for during the first two weeks of January. */
export const useYear = (year?: number) => useEnvelope<YearData>(["year", year], `/api/finance/year${year ? `?year=${year}` : ""}`, 5 * MIN);
export const useSavePaycheck = () =>
  useSend<PaycheckPlan, { ok: boolean; plan: PaycheckPlan; saved: boolean }>("PUT", "/api/finance/paycheck", [["paycheck"], ["year"]]);
export const useMovePot = () =>
  useSend<{ name: string; month: string; moved: boolean; amount?: string }>("POST", "/api/finance/paycheck/pot", [["paycheck"], ["year"]]);
export const useResetPaycheck = () =>
  useSend<void, { ok: boolean; plan: PaycheckPlan; saved: boolean }>("DELETE", "/api/finance/paycheck", [["paycheck"], ["year"]]);
export const useAddGoal = () =>
  useSend<{ name: string; target: string; account_id: string; target_date: string | null }, { ok: boolean; goal: GoalRow }>("POST", "/api/finance/goals", [
    ["goals"],
  ]);
export const usePaidFrom = () => useSend<{ journal_id: number; account_id: string | null }>("POST", "/api/finance/paid-from", FIREFLY_KEYS);
export const useNetWorth = (days = 90) => useEnvelope<NetWorthData>(["networth", days], `/api/finance/networth?days=${days}`, 15 * MIN);
export const useRecurring = () => useEnvelope<RecurringData>(["recurring"], "/api/finance/recurring", 5 * MIN);
export const useRestock = () => useEnvelope<RestockData>(["restock"], "/api/finance/restock", 5 * MIN);
export const useSubscriptions = () => useEnvelope<SubscriptionsData>(["subscriptions"], "/api/finance/subscriptions", 5 * MIN);
export const useCashback = () => useEnvelope<CashbackData>(["cashback"], "/api/cashback", 15 * MIN);
export const useActivateCashback = () =>
  useSend<{ quarter: string; activated?: boolean }>("POST", "/api/cashback/activate", [["cashback"], ["attention"], ["brief"]]);
export const useCards = () => useEnvelope<{ cards: CardData[] }>(["cards"], "/api/cards", 5 * MIN);
export const useBenefits = (year?: number) => useEnvelope<BenefitsData>(["benefits", year], `/api/benefits${year ? `?year=${year}` : ""}`, 5 * MIN);
export const useBenefitsSummary = () => useEnvelope<BenefitsSummary>(["benefits", "summary"], "/api/benefits?compact=1", 5 * MIN);
export const useUnclassified = (enabled = true) => useEnvelope<UnclassifiedData>(["unclassified"], "/api/benefits/unclassified", 5 * MIN, enabled);
export const usePlex = () => useEnvelope<PlexData>(["plex"], "/api/plex", 30_000);
export const useTraining = () => useEnvelope<TrainingData>(["lockin"], "/api/lockin", 3 * MIN);
export const useFitness = () => useEnvelope<FitnessData>(["fitness"], "/api/fitness", 3 * MIN);
export const useFitnessSettings = () =>
  useQuery<FitnessSettings>({ queryKey: ["fitness-settings"], queryFn: () => getJson<FitnessSettings>("/api/fitness/settings") });
export const useMuscleMap = () => useQuery<MuscleMap>({ queryKey: ["muscle-map"], queryFn: () => getJson<MuscleMap>("/api/fitness/muscle-map") });
export const useVault = () => useEnvelope<VaultData>(["vault"], "/api/vault", MIN);
export const useContainers = () => useEnvelope<ContainersData>(["containers"], "/api/containers", 15_000);
export const useBucket = () => useEnvelope<BucketData>(["bucket"], "/api/bucket", 5 * MIN);
export const useRenewals = () => useEnvelope<RenewalsData>(["renewals"], "/api/renewals", 5 * MIN);
export const useTasks = () => useEnvelope<TasksData>(["tasks"], "/api/tasks", MIN);
export const useMilestones = () => useEnvelope<MilestonesData>(["milestones"], "/api/milestones", 15 * MIN);
export const useMilestoneSeen = () => useSend<{ id: string }>("POST", "/api/milestones/seen", [["milestones"]]);
export const useCharacter = () => useEnvelope<CharacterData>(["character"], "/api/character", 5 * MIN);
export const useSwear = () => useSend<{ year: number; kind: string; size: OathSize | null }>("PUT", "/api/character/oath", [["character"]]);
export const useLetters = (enabled = true) => useEnvelope<LettersData>(["letters"], "/api/character/letters", 15 * MIN, enabled);
export const useWriteLetter = () => useSend<{ text: string; kind: SealKind; target: string }>("POST", "/api/character/letters", [["letters"]]);
export const useOpenLetter = () => useSend<number>("POST", (id) => `/api/character/letters/${id}/open`, [["letters"]]);
export const useBurnLetter = () => useSend<number>("DELETE", (id) => `/api/character/letters/${id}`, [["letters"]]);
export const useWeekly = () => useEnvelope<WeeklyData>(["weekly"], "/api/weekly", 5 * MIN);
export const usePlans = () => useEnvelope<PlansData>(["plans"], "/api/plans", 10 * MIN);
export const useHomelab = () => useEnvelope<HomelabData>(["homelab"], "/api/homelab", 60 * MIN);
export const useSmartHome = (preview = false, enabled = true) =>
  useEnvelope<SmartHomeData>(["smart-home", preview], `/api/smart-home${preview ? "?preview=1" : ""}`, 15_000, enabled);
export const useEnergy = (enabled = true) => useEnvelope<EnergyData>(["energy"], "/api/smart-home/energy", 15_000, enabled);
export const useSmartHomeSetup = () => useEnvelope<SmartHomeSetup>(["smart-home-setup"], "/api/smart-home/setup", 5 * MIN);
/** Press a control. The page flips at once; a device takes a moment to report back, so the truth is read a little later. */
export function useHomePress(preview: boolean) {
  const qc = useQueryClient();
  const key = ["smart-home", preview];
  return useMutation({
    mutationKey: ["smart-home-press"],
    mutationFn: (press: HomePress) => sendJson<{ ok: boolean }>("/api/smart-home/control", "POST", { ...press, preview }),
    onMutate: async (press) => {
      const flip = () => qc.setQueryData<Envelope<SmartHomeData>>(key, (old) => (old?.data ? { ...old, data: applyPress(old.data, press) } : old));
      flip(); // at once, and again below: canceling a read in flight puts back what was there before it
      await qc.cancelQueries({ queryKey: key });
      flip();
    },
    onError: () => refresh(qc, [key]),
    onSuccess: () => {
      setTimeout(() => {
        // a press made since then will do its own reading
        if (qc.isMutating({ mutationKey: ["smart-home-press"] }) === 0) refresh(qc, [key]);
      }, 1_500);
    },
  });
}
export const useMusic = (preview = false) => useEnvelope<MusicData>(["music", preview], `/api/music${preview ? "?preview=1" : ""}`, 15_000);
/** The account's playlists by name. Asked for only while the form is open: Spotify answers this slowly. */
export const usePlaylists = (preview: boolean) =>
  useQuery<Envelope<{ name: string; link: string }[]>>({
    queryKey: ["music-playlists", preview],
    queryFn: () => getJson(`/api/music/playlists${preview ? "?preview=1" : ""}`),
    staleTime: 5 * MIN,
    retry: false,
  });
/** Drive the player: flips at once like a light, and reads the truth once Spotify has caught up. */
export function useMusicPress(preview: boolean) {
  const qc = useQueryClient();
  const key = ["music", preview];
  return useMutation({
    mutationKey: ["music-press"],
    mutationFn: (press: MusicPress) => sendJson<{ ok: boolean }>("/api/music/control", "POST", { ...press, preview }),
    onMutate: async (press) => {
      const flip = () => qc.setQueryData<Envelope<MusicData>>(key, (old) => (old?.data ? { ...old, data: applyMusicPress(old.data, press) } : old));
      flip(); // twice, for the same reason as useHomePress
      await qc.cancelQueries({ queryKey: key });
      flip();
    },
    onError: () => refresh(qc, [key]),
    onSuccess: () => {
      setTimeout(() => {
        if (qc.isMutating({ mutationKey: ["music-press"] }) === 0) refresh(qc, [key]);
      }, 1_500);
    },
  });
}
export function usePlayAlarm(preview: boolean) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/music/alarms/${id}/play${preview ? "?preview=1" : ""}`, "POST"),
    onSuccess: () => {
      refresh(qc, [["music"]]);
      setTimeout(() => refresh(qc, [["music"]]), 2_000);
    },
  });
}
/** Add one (no id) or change one. */
export function useSaveAlarm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, alarm }: { id?: number; alarm: MusicAlarmDraft }) =>
      sendJson<{ ok: boolean }>(`/api/music/alarms${id === undefined ? "" : `/${id}`}`, id === undefined ? "POST" : "PUT", alarm),
    onSuccess: () => refresh(qc, [["music"]]),
  });
}
export const useDeleteAlarm = () => useSend<number>("DELETE", (id) => `/api/music/alarms/${id}`, [["music"]]);
/** Not on the kiosk: where someone has walked needs the full session. */
export const useCity = (enabled = true) => useEnvelope<CityData>(["city"], "/api/city", MIN, enabled);
export const useStreets = (version?: string) =>
  useQuery<Streets>({
    queryKey: ["city-streets", version],
    queryFn: async () => readStreets(await getJson<StreetFile>(`/api/city/map?v=${version}`)),
    enabled: version !== undefined,
    staleTime: Infinity,
    structuralSharing: false,
  });
export const usePlaces = (version?: string) =>
  useQuery<Place[]>({
    queryKey: ["city-places", version],
    queryFn: async () => readPlaces(await getJson<PlaceFile>(`/api/city/places?v=${version}`)),
    enabled: version !== undefined,
    staleTime: Infinity,
    structuralSharing: false,
  });
/** Light or darken one block by hand. The answer is the whole page's data, so the counts follow at once. */
export function useLightBlock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { block: number; lit: boolean }) => sendJson<Envelope<CityData>>("/api/city/block", "POST", body),
    onSuccess: (env) => qc.setQueryData(["city"], env),
  });
}
export function useTrackerToken() {
  const create = useSend<void, { token: string }>("POST", "/api/city/token", [["city"]]);
  const revoke = useSend<void, { ok: boolean }>("DELETE", "/api/city/token", [["city"]]);
  return { create, revoke };
}
export const useSalary = () => useEnvelope<SalaryData>(["salary"], "/api/salary", 10 * MIN);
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
export const useWithings = () => useEnvelope<WithingsData>(["withings"], "/api/withings", 10 * MIN);
/** The services with a sign-in in Settings. */
export type Provider = "oura" | "withings";
export const useProviderAuth = (provider: Provider) =>
  useQuery<AuthStatus>({
    queryKey: [`${provider}-auth`],
    queryFn: () => getJson<AuthStatus>(`/api/${provider}/auth/status`),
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
      // only a pinned card account changes the money views; the rest can change the weather, the brief and what needs attention
      const money = Object.keys(values).some((key) => key.startsWith("card_account:"));
      refresh(qc, [["settings"], ["config"], ...(money ? FIREFLY_KEYS : [["weather"], ["attention"], ["brief"]])]);
    },
  });
}

export const useSaveOverride = () =>
  useSend<{ journal_id: number; classification: string; benefit_id?: string | null; period_key?: string | null; note?: string | null }>(
    "POST",
    "/api/benefits/overrides",
    FIREFLY_KEYS,
  );
export const useDeleteOverride = () => useSend<number>("DELETE", (id) => `/api/benefits/overrides/${id}`, FIREFLY_KEYS);
export const useManualUsage = () =>
  useSend<{ benefit_id: string; period_key: string; amount?: string | null; used: boolean; note?: string | null }>(
    "POST",
    "/api/benefits/manual",
    FIREFLY_KEYS,
  );
export const useSaveFitnessSettings = () => useSend<Partial<FitnessSettings>, FitnessSettings>("PUT", "/api/fitness/settings", FITNESS_KEYS);
export const useSaveMuscleEntry = () => useSend<MuscleMapInput, MuscleMap>("PUT", "/api/fitness/muscle-map", FITNESS_KEYS);
export const useRestartContainer = () => useSend<string>("POST", (id) => `/api/containers/${id}/restart`, [["containers"]]);
export const useRecurringIgnore = () => useSend<{ key: string; ignore: boolean }>("POST", "/api/finance/recurring/ignore", [["recurring"], ["attention"]]);
export const useRestockBought = () => useSend<{ key: string; bought: boolean }>("POST", "/api/finance/restock/bought", [["restock"], ["attention"], ["brief"]]);
export const useSubscriptionDecide = () =>
  useSend<{ key: string; decision: "keep" | "cancel" | null; by?: string | null; note?: string | null }>("POST", "/api/finance/subscriptions/decide", [
    ["subscriptions"],
    ["attention"],
    ["brief"],
  ]);
export const useRestockIgnore = () => useSend<{ key: string; ignore: boolean }>("POST", "/api/finance/restock/ignore", [["restock"], ["attention"]]);
/** "Got it": hide one attention chip until it says something new. The brief reads the same list, so it refetches too. */
export const useDismissAttention = () => useSend<{ id: string; location?: string }>("POST", "/api/attention/dismiss", [["attention"], ["brief"]]);
export const useRestoreAttention = () => useSend("POST", "/api/attention/restore", [["attention"], ["brief"]]);

export function useFinanceSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => sendJson<{ ok: boolean; refresh_in_seconds?: number }>("/api/finance/sync", "POST"),
    // the backend re-reads Firefly 90 s after the importer is triggered; refresh every Firefly view just after
    onSuccess: (result) => setTimeout(() => refresh(qc, FIREFLY_KEYS), ((result.refresh_in_seconds ?? 90) + 5) * 1000),
  });
}

export function useBriefSend() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => sendJson<{ ok: boolean; error: string | null }>("/api/brief/send", "POST"),
    onSettled: () => refresh(qc, [["brief"]]),
  });
}

export const useMode = () =>
  useQuery<Envelope<ModeData>>({ queryKey: ["mode"], queryFn: () => getJson<Envelope<ModeData>>("/api/mode"), refetchInterval: 60_000 });

export function useModeOverride() {
  const qc = useQueryClient();
  const onSuccess = (env: Envelope<ModeData>) => {
    qc.setQueryData(["mode"], env);
    refresh(qc, [["mode"], ["attention"], ["brief"]]);
  };
  const set = useMutation({
    mutationFn: (body: { mode: ModeName; until?: OverrideUntil; date?: string }) => sendJson<Envelope<ModeData>>("/api/mode/override", "POST", body),
    onSuccess,
  });
  const clear = useMutation({ mutationFn: () => sendJson<Envelope<ModeData>>("/api/mode/override", "DELETE"), onSuccess });
  return { set, clear };
}

export function useLocationToken() {
  const qc = useQueryClient();
  const create = useSend<void, LocationTokenReply>("POST", "/api/mode/location-token", [["mode"]]);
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

/** Edits the cached rows of a list module in place, so a change shows at once (Doherty); `count` updates its totals. */
function patchRows<T extends { id: number }>(qc: QueryClient, module: string, field: string, count: (rows: T[]) => object, fn: (rows: T[]) => T[]) {
  qc.setQueryData<Envelope<Record<string, unknown>>>([module], (old) => {
    if (!old?.data) return old;
    const rows = fn(old.data[field] as T[]);
    return { ...old, data: { ...old.data, [field]: rows, ...count(rows) } };
  });
}

/** Add, edit, move or delete a task. The reminders are built from the same list, so they refresh with it. */
export function useTaskMutations() {
  const qc = useQueryClient();
  const patch = (fn: (tasks: Task[]) => Task[]) => patchRows<Task>(qc, "tasks", "tasks", taskCounts, fn);
  const onSettled = () => refresh(qc, [["tasks"], ["attention"], ["brief"]]);
  const move = useMutation({
    mutationFn: ({ id, status }: { id: number; status: TaskStatus }) => sendJson<{ ok: boolean; task: Task }>(`/api/tasks/${id}`, "PATCH", { status }),
    onMutate: ({ id, status }) => patch((tasks) => tasks.map((t) => (t.id === id ? moved(t, status) : t))),
    onSettled,
  });
  const add = useMutation({
    mutationFn: (task: Partial<TaskInput> & { title: string; status?: TaskStatus }) => sendJson<{ ok: boolean; task: Task }>("/api/tasks", "POST", task),
    onSettled,
  });
  const edit = useMutation({
    mutationFn: ({ id, ...task }: TaskInput & { id: number }) => sendJson<{ ok: boolean; task: Task }>(`/api/tasks/${id}`, "PATCH", task),
    onSuccess: ({ task }) => patch((tasks) => tasks.map((t) => (t.id === task.id ? task : t))),
    onSettled,
  });
  const remove = useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/tasks/${id}`, "DELETE"),
    onMutate: (id) => patch((tasks) => tasks.filter((t) => t.id !== id)),
    onSettled,
  });
  return { move, add, edit, remove };
}

/** Make, take back or answer the week's decision. The choice shows at once; the server's count of it follows. */
/** Put something on, or take it off. The figure changes at once; a refusal puts it back. */
export function useWear() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (g: { slot: GearSlot; item: string | null }) => sendJson<{ ok: boolean }>("/api/character/gear", "PUT", g),
    onMutate: ({ slot, item }) =>
      qc.setQueryData<Envelope<CharacterData>>(["character"], (old) =>
        old?.data ? { ...old, data: { ...old.data, gear: { ...old.data.gear, worn: { ...old.data.gear.worn, [slot]: item } } } } : old,
      ),
    onSettled: () => refresh(qc, [["character"]]),
  });
}
export function useDecision(data: WeeklyData) {
  const qc = useQueryClient();
  const url = `/api/weekly/${data.next_week}/decision`;
  const show = (decision: WeeklyData["decision"]) =>
    qc.setQueryData<Envelope<WeeklyData>>(["weekly"], (old) => (old?.data ? { ...old, data: { ...old.data, decision } } : old));
  const onSettled = () => refresh(qc, [["weekly"], ["character"]]);
  const decide = useMutation({
    mutationFn: (d: DecisionInput) => sendJson<{ ok: boolean }>(url, "PUT", d),
    onMutate: (d) => show({ week: data.next_week, kind: d.kind, target: d.target, text: d.text ?? "", done: null, status: "upcoming" }),
    onSettled,
  });
  const clear = useMutation({ mutationFn: () => sendJson<{ ok: boolean }>(url, "DELETE"), onMutate: () => show(null), onSettled });
  const answer = useMutation({
    mutationFn: (kept: boolean) => sendJson<{ ok: boolean }>(`/api/weekly/${data.week}/answer`, "POST", { kept }),
    onMutate: (kept) =>
      qc.setQueryData<Envelope<WeeklyData>>(["weekly"], (old) =>
        old?.data?.last ? { ...old, data: { ...old.data, last: { ...old.data.last, status: kept ? "kept" : "missed" } } } : old,
      ),
    onSettled,
  });
  return { decide, clear, answer };
}

/** Check off, add or delete a bucket list item. */
export function useBucketMutations() {
  const qc = useQueryClient();
  const patch = (fn: (items: BucketItem[]) => BucketItem[]) =>
    patchRows<BucketItem>(qc, "bucket", "items", (items) => ({ total: items.length, done: items.filter((i) => i.done).length }), fn);
  const onSettled = () => refresh(qc, [["bucket"]]);
  const toggle = useMutation({
    mutationFn: ({ id, done }: { id: number; done: boolean }) => sendJson<{ ok: boolean; item: BucketItem }>(`/api/bucket/${id}`, "PATCH", { done }),
    onMutate: ({ id, done }) => patch((items) => items.map((i) => (i.id === id ? { ...i, done, done_at: done ? new Date().toISOString() : null } : i))),
    onSettled,
  });
  const add = useMutation({
    mutationFn: (title: string) => sendJson<{ ok: boolean; item: BucketItem }>("/api/bucket", "POST", { title }),
    onSettled,
  });
  const remove = useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/bucket/${id}`, "DELETE"),
    onMutate: (id) => patch((items) => items.filter((i) => i.id !== id)),
    onSettled,
  });
  return { toggle, add, remove };
}

/** Add, change, delete, or mark renewed a document or renewal. */
export function useRenewalMutations() {
  const qc = useQueryClient();
  const onSettled = () => refresh(qc, [["renewals"], ["attention"], ["brief"]]);
  const add = useMutation({ mutationFn: (body: RenewalInput) => sendJson<{ ok: boolean; item: Renewal }>("/api/renewals", "POST", body), onSettled });
  const edit = useMutation({
    mutationFn: ({ id, ...body }: Partial<RenewalInput> & { id: number }) => sendJson<{ ok: boolean; item: Renewal }>(`/api/renewals/${id}`, "PATCH", body),
    onSettled,
  });
  const remove = useMutation({ mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/renewals/${id}`, "DELETE"), onSettled });
  const renew = useMutation({ mutationFn: (id: number) => sendJson<{ ok: boolean; item: Renewal }>(`/api/renewals/${id}/renew`, "POST"), onSettled });
  const reopen = useMutation({ mutationFn: (id: number) => sendJson<{ ok: boolean; item: Renewal }>(`/api/renewals/${id}/reopen`, "POST"), onSettled });
  return { add, edit, remove, renew, reopen };
}

/** Forgets the Oura or Withings sign-in. */
export const useDisconnect = (provider: Provider) => useSend("POST", `/api/${provider}/auth/disconnect`, [[`${provider}-auth`], [provider], ["status"]]);

/** Add, edit or delete a visited place. */
/** Add, edit or delete a salary entry. */
export function useSalaryMutations() {
  const qc = useQueryClient();
  const onSettled = () => refresh(qc, [["salary"]]);
  const add = useMutation({
    mutationFn: (body: SalaryInput) => sendJson<{ ok: boolean; entry: SalaryEntry }>("/api/salary", "POST", body),
    onSettled,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: SalaryInput & { id: number }) => sendJson<{ ok: boolean; entry: SalaryEntry }>(`/api/salary/${id}`, "PATCH", body),
    onSettled,
  });
  const remove = useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/salary/${id}`, "DELETE"),
    onMutate: (id) =>
      qc.setQueryData<Envelope<SalaryData>>(["salary"], (old) =>
        old?.data ? { ...old, data: { ...old.data, entries: old.data.entries.filter((e) => e.id !== id) } } : old,
      ),
    onSettled,
  });
  return { add, update, remove };
}

export function usePlanMutations() {
  const qc = useQueryClient();
  const onSettled = () => refresh(qc, [["plans"], ["mode"], ["attention"], ["brief"]]);
  const patchItem = (id: number, packed: boolean) =>
    qc.setQueryData<Envelope<PlansData>>(["plans"], (env) => {
      if (!env?.data) return env;
      const fix = <T extends PlannedTrip>(t: T): T => {
        const items = t.items.map((i) => (i.id === id ? { ...i, packed } : i));
        return { ...t, items, packing: { total: items.length, packed: items.filter((i) => i.packed).length } };
      };
      return { ...env, data: { trips: env.data.trips.map(fix), next: env.data.next ? fix(env.data.next) : null } };
    });
  const add = useMutation({ mutationFn: (body: TripInput) => sendJson<{ ok: boolean; trip: PlannedTrip }>("/api/plans", "POST", body), onSettled });
  const update = useMutation({
    mutationFn: ({ id, ...body }: Partial<TripInput> & { id: number }) => sendJson<{ ok: boolean; trip: PlannedTrip }>(`/api/plans/${id}`, "PATCH", body),
    onSettled,
  });
  const remove = useMutation({ mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/plans/${id}`, "DELETE"), onSettled });
  const setPacked = useMutation({
    mutationFn: ({ id, packed }: { id: number; packed: boolean }) => sendJson<{ ok: boolean; item: TripItem }>(`/api/plans/items/${id}`, "PATCH", { packed }),
    onMutate: ({ id, packed }) => patchItem(id, packed),
    onSettled: () => refresh(qc, [["plans"], ["attention"], ["brief"]]),
  });
  const addItem = useMutation({
    mutationFn: ({ tripId, item }: { tripId: number; item: string }) =>
      sendJson<{ ok: boolean; item: TripItem }>(`/api/plans/${tripId}/items`, "POST", { item }),
    onSettled: () => refresh(qc, [["plans"]]),
  });
  const removeItem = useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/plans/items/${id}`, "DELETE"),
    onSettled: () => refresh(qc, [["plans"]]),
  });
  return { add, update, remove, setPacked, addItem, removeItem };
}

export function useTripMutations() {
  const qc = useQueryClient();
  const patch = (fn: (visits: Visit[]) => Visit[]) =>
    patchRows<Visit>(qc, "trips", "visits", (visits) => ({ places: visits.length, countries: [...new Set(visits.map((v) => v.country))].sort() }), fn);
  const onSettled = () => refresh(qc, [["trips"]]);
  const add = useMutation({
    mutationFn: (body: VisitInput) => sendJson<{ ok: boolean; visit: Visit }>("/api/trips", "POST", body),
    onSettled,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: Partial<VisitInput> & { id: number }) => sendJson<{ ok: boolean; visit: Visit }>(`/api/trips/${id}`, "PATCH", body),
    onSuccess: (res) => patch((visits) => visits.map((v) => (v.id === res.visit.id ? res.visit : v))),
    onSettled,
  });
  const remove = useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/trips/${id}`, "DELETE"),
    onMutate: (id) => patch((visits) => visits.filter((v) => v.id !== id)),
    onSettled,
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
      refresh(qc, [["mode"], ["mode-history"], ["attention"], ["brief"]]);
    },
  });
}
export const useSimulateMode = () => useMutation({ mutationFn: (body: SimulateBody) => sendJson<SimulateResult>("/api/mode/simulate", "POST", body) });
