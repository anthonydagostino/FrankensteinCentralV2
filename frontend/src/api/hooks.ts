import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { applyPress } from "../lib/smarthome";
import { getJson, sendJson } from "./client";
import type {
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
  RestockItem,
  SalaryData,
  SalaryEntry,
  SalaryInput,
  SettingsData,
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
} from "./types";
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
  ["attention"],
  ["recurrences"],
  ["networth"],
  ["cashback"],
  ["year"],
  ["brief"],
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

/** After a change in Firefly the backend reads it again by itself; asked at once, it would still answer with the old list. */
const FIREFLY_REREAD = 10_000;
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
  useQuery<Me>({
    queryKey: ["me"],
    queryFn: () => getJson<Me>("/api/auth/me"),
    staleTime: 30_000,
    retry: 2,
    refetchInterval: (query) => (query.state.status === "error" ? WARMUP_INTERVAL : (options.refetchInterval ?? false)),
  });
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
    onSuccess: ({ id, active }) => {
      qc.setQueryData<Envelope<{ recurrences: RecurrenceRow[] }>>(["recurrences"], (old) =>
        old?.data ? { ...old, data: { recurrences: old.data.recurrences.map((r) => (r.id === id ? { ...r, active } : r)) } } : old,
      );
      setTimeout(() => refresh(qc, [["recurrences"]]), FIREFLY_REREAD);
    },
  });
}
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
export function useAddGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (goal: { name: string; target: string; account_id: string; target_date: string | null }) =>
      sendJson<{ ok: boolean; goal: GoalRow }>("/api/finance/goals", "POST", goal),
    onSuccess: ({ goal }) => {
      qc.setQueryData<Envelope<GoalsData>>(["goals"], (old) =>
        old?.data && goal ? { ...old, data: { ...old.data, goals: [...old.data.goals.filter((g) => g.id !== goal.id), goal] } } : old,
      );
      setTimeout(() => refresh(qc, [["goals"]]), FIREFLY_REREAD);
    },
  });
}
/** Mark a purchase as paid from savings (account_id), or clear the mark (null). Every money view reads the marks. */
export const usePaidFrom = () => useSend<{ journal_id: number; account_id: string | null }>("POST", "/api/finance/paid-from", FIREFLY_KEYS);
export const useNetWorth = (days = 90) => useEnvelope<NetWorthData>(["networth", days], `/api/finance/networth?days=${days}`, 15 * MIN);
export const useRecurring = () => useEnvelope<RecurringData>(["recurring"], "/api/finance/recurring", 5 * MIN);
export const useRestock = () => useEnvelope<RestockData>(["restock"], "/api/finance/restock", 5 * MIN);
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
export const usePlans = () => useEnvelope<PlansData>(["plans"], "/api/plans", 10 * MIN);
export const useHomelab = () => useEnvelope<HomelabData>(["homelab"], "/api/homelab", 60 * MIN);
export const useSmartHome = (preview = false, enabled = true) =>
  useEnvelope<SmartHomeData>(["smart-home", preview], `/api/smart-home${preview ? "?preview=1" : ""}`, 15_000, enabled);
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
export const useRecurringIgnore = () =>
  useSend<{ key: string; ignore: boolean }>("POST", "/api/finance/recurring/ignore", [["recurring"], ["attention"], ["brief"]]);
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
  return useMutation({
    mutationFn: () => sendJson<{ ok: boolean }>("/api/auth/logout", "POST"),
    onSuccess: () => {
      // the page listens to "me": telling it brings the login page up, and nothing private stays in memory behind it
      qc.setQueryData<Me>(["me"], (old) => (old ? { ...old, authenticated: false } : old));
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    },
  });
}

/**
 * Shows a change before the server has it. `flip` runs at once, and again after a read already on its way is canceled:
 * that read left before the change and would put the old rows back. `undo` is for a request that failed.
 */
async function optimistic(qc: QueryClient, queryKey: QueryKey, flip: () => void) {
  const before = qc.getQueryData(queryKey);
  flip();
  await qc.cancelQueries({ queryKey });
  flip();
  return { undo: () => void (before !== undefined && qc.setQueryData(queryKey, before)) };
}
const undo = (_error: Error, _variables: unknown, context: { undo: () => void } | undefined) => context?.undo();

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
    onMutate: ({ id, status }) => optimistic(qc, ["tasks"], () => patch((tasks) => tasks.map((t) => (t.id === id ? moved(t, status) : t)))),
    onError: undo,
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
    onMutate: (id) => optimistic(qc, ["tasks"], () => patch((tasks) => tasks.filter((t) => t.id !== id))),
    onError: undo,
    onSettled,
  });
  return { move, add, edit, remove };
}

/** Check off, add or delete a bucket list item. */
export function useBucketMutations() {
  const qc = useQueryClient();
  const patch = (fn: (items: BucketItem[]) => BucketItem[]) =>
    patchRows<BucketItem>(qc, "bucket", "items", (items) => ({ total: items.length, done: items.filter((i) => i.done).length }), fn);
  const onSettled = () => refresh(qc, [["bucket"]]);
  const toggle = useMutation({
    mutationFn: ({ id, done }: { id: number; done: boolean }) => sendJson<{ ok: boolean; item: BucketItem }>(`/api/bucket/${id}`, "PATCH", { done }),
    onMutate: ({ id, done }) =>
      optimistic(qc, ["bucket"], () => patch((items) => items.map((i) => (i.id === id ? { ...i, done, done_at: done ? new Date().toISOString() : null } : i)))),
    onError: undo,
    onSettled,
  });
  const add = useMutation({
    mutationFn: (title: string) => sendJson<{ ok: boolean; item: BucketItem }>("/api/bucket", "POST", { title }),
    onSettled,
  });
  const remove = useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/bucket/${id}`, "DELETE"),
    onMutate: (id) => optimistic(qc, ["bucket"], () => patch((items) => items.filter((i) => i.id !== id))),
    onError: undo,
    onSettled,
  });
  return { toggle, add, remove };
}

/** One change to one restock, shown at once; the refetch brings the exact dates. */
function useRestockChange<V extends { key: string }>(url: string, change: (item: RestockItem, variables: V, today: string) => RestockItem) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (variables: V) => sendJson<{ ok: boolean }>(url, "POST", variables),
    onMutate: (variables: V) =>
      optimistic(qc, ["restock"], () =>
        qc.setQueryData<Envelope<RestockData>>(["restock"], (old) =>
          old?.data
            ? { ...old, data: { ...old.data, items: old.data.items.map((i) => (i.key === variables.key ? change(i, variables, old.data!.today) : i)) } }
            : old,
        ),
      ),
    onError: undo,
    onSettled: () => refresh(qc, [["restock"], ["attention"], ["brief"]]),
  });
}
export const useRestockBought = () =>
  useRestockChange<{ key: string; bought: boolean }>("/api/finance/restock/bought", (i, { bought }, today) =>
    bought
      ? {
          ...i,
          ticked: true,
          status: "ok",
          last_bought: today,
          next_due: format(addDays(parseISO(today), i.interval_days), "yyyy-MM-dd"),
          days_until: i.interval_days,
        }
      : { ...i, ticked: false },
  );
export const useRestockIgnore = () =>
  useRestockChange<{ key: string; ignore: boolean }>("/api/finance/restock/ignore", (i, { ignore }) => ({ ...i, ignored: ignore }));

/** Add, change, delete, or mark renewed a document or renewal. */
export function useRenewalMutations() {
  const qc = useQueryClient();
  const onSettled = () => refresh(qc, [["renewals"], ["attention"], ["brief"]]);
  const add = useMutation({ mutationFn: (body: RenewalInput) => sendJson<{ ok: boolean; item: Renewal }>("/api/renewals", "POST", body), onSettled });
  const edit = useMutation({
    mutationFn: ({ id, ...body }: Partial<RenewalInput> & { id: number }) => sendJson<{ ok: boolean; item: Renewal }>(`/api/renewals/${id}`, "PATCH", body),
    onSettled,
  });
  const remove = useMutation({
    mutationFn: (id: number) => sendJson<{ ok: boolean }>(`/api/renewals/${id}`, "DELETE"),
    onMutate: (id) =>
      optimistic(qc, ["renewals"], () =>
        qc.setQueryData<Envelope<RenewalsData>>(["renewals"], (old) =>
          old?.data ? { ...old, data: { ...old.data, items: old.data.items.filter((i) => i.id !== id) } } : old,
        ),
      ),
    onError: undo,
    onSettled,
  });
  const renew = useMutation({ mutationFn: (id: number) => sendJson<{ ok: boolean; item: Renewal }>(`/api/renewals/${id}/renew`, "POST"), onSettled });
  const reopen = useMutation({ mutationFn: (id: number) => sendJson<{ ok: boolean; item: Renewal }>(`/api/renewals/${id}/reopen`, "POST"), onSettled });
  return { add, edit, remove, renew, reopen };
}

/** Forgets the Oura or Withings sign-in. */
export const useDisconnect = (provider: Provider) => useSend("POST", `/api/${provider}/auth/disconnect`, [[`${provider}-auth`], [provider], ["status"]]);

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
      optimistic(
        qc,
        ["salary"],
        () =>
          void qc.setQueryData<Envelope<SalaryData>>(["salary"], (old) =>
            old?.data ? { ...old, data: { ...old.data, entries: old.data.entries.filter((e) => e.id !== id) } } : old,
          ),
      ),
    onError: undo,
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
    onMutate: ({ id, packed }) => optimistic(qc, ["plans"], () => void patchItem(id, packed)),
    onError: undo,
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

/** Add, edit or delete a visited place. */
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
    onMutate: (id) => optimistic(qc, ["trips"], () => patch((visits) => visits.filter((v) => v.id !== id))),
    onError: undo,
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
