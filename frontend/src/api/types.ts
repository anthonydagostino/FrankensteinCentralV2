export type ModuleStatus = "ok" | "degraded" | "error" | "disabled";

export interface Envelope<T> {
  module: string;
  status: ModuleStatus;
  configured: boolean;
  fetched_at: string | null;
  stale: boolean;
  error: string | null;
  data: T | null;
  setup_hint?: string[] | null;
}

// ---- weather
export interface WeatherCurrent {
  temp: number | null;
  feels_like: number | null;
  humidity: number | null;
  code: number | null;
  label: string;
  icon: string;
  is_day: boolean;
  wind_mph: number | null;
  gust_mph: number | null;
  precip_in: number;
}
export interface WeatherHour {
  time: string;
  temp: number | null;
  feels_like?: number | null;
  pop: number;
  code: number | null;
  icon: string;
  wind_mph: number | null;
}
export interface WeatherDay {
  date: string;
  hi: number | null;
  lo: number | null;
  pop: number;
  precip: number;
  code: number | null;
  label: string;
  icon: string;
  sunrise: string | null;
  sunset: string | null;
  uv: number | null;
  wind_max: number | null;
}
export interface WeatherAlert {
  id: string | null;
  event: string;
  severity: string;
  urgency: string | null;
  headline: string | null;
  description: string | null;
  instruction: string | null;
  effective: string | null;
  expires: string | null;
  area: string | null;
}
export interface WeatherForecast {
  current: WeatherCurrent;
  next_12h: WeatherHour[];
  daily: WeatherDay[];
  badges: string[];
}
/** The forecast fields are absent when Open-Meteo failed for this location; its alerts still arrive. */
export interface WeatherData extends Partial<WeatherForecast> {
  location: string;
  forecast_error?: string;
  alerts: WeatherAlert[];
  alerts_error?: string;
  aqi: number | null;
  available: string[];
  units: "imperial" | "metric";
}

// ---- calendar
export interface CalEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  all_day: boolean;
  multi_day: boolean;
  calendar: string;
  color: string;
  location: string | null;
  description: string | null;
  join_url: string | null;
  tentative: boolean;
  in_progress: boolean;
}
export interface CalDay {
  date: string;
  label: string;
  events: CalEvent[];
}
export interface NextEvent {
  title: string;
  start: string;
  end: string;
  minutes_until: number;
  in_progress: boolean;
  calendar: string;
  color: string;
  join_url: string | null;
  location: string | null;
}
export interface CalendarData {
  now: string;
  next_event: NextEvent | null;
  days: CalDay[];
  month_density: Record<string, number>;
  feeds: { name: string; color: string }[];
}

// ---- finance
export interface AccountRow {
  id: string;
  name: string;
  type: string;
  role: string | null;
  balance: string;
  owed?: string;
  balance_date: string | null;
  url: string | null;
}
export interface FinanceSummary {
  currency: string;
  firefly_version: string | null;
  net_worth: string;
  mtd_spend: string;
  last_month_same_day: string;
  pace: "ahead" | "behind" | null;
  pace_pct: number | null;
  left_to_spend: string | null;
  earned_mtd: string | null;
  bills_unpaid: string | null;
  daily_spend: { date: string; amount: string }[];
  categories: { name: string; amount: string; share: number }[];
  budgets: { id: string; name: string; limit: string; spent: string; pct: number | null; level: "ok" | "warn" | "over" }[];
  bills: { id: string; name: string; amount: string; due: string; days: number; paid: boolean }[];
  accounts: { assets: AccountRow[]; credit_cards: AccountRow[]; liabilities: AccountRow[] };
  cash: CashPosition;
  freshness: {
    newest_transaction: string | null;
    hours_since: number | null;
    stale: boolean;
    stale_after_hours: number;
    per_account: { account_id: string; account: string; newest: string }[];
  };
  links: Record<string, string>;
  privacy_default: boolean;
}
/** A purchase marked as paid from savings: open until the matching transfer out of savings lands in Firefly. */
export interface SavingsMark {
  journal_id: number;
  known: boolean;
  description: string;
  amount: string | null;
  date: string | null;
  account: string | null;
  settled: boolean | null;
  settled_on?: string | null;
}
/** The cards are paid from checking, never from savings: "checking after cards" may go negative and the next paycheck covers it. */
export interface CashPosition {
  checking: { id: string; name: string; balance: string } | null;
  savings: { id: string; name: string; balance: string } | null;
  cards: { id: string; name: string; owed: string }[];
  cards_owed: string;
  from_savings: string;
  cards_on_checking: string;
  /** card payments Firefly booked on the card only: taken off checking here, so paying a card never moves what is left */
  payments_due: string;
  payments: { journal_id: number; date: string; amount: string; card: string }[];
  checking_after_cards: string | null;
  /** checking after the cards, floored at zero: it is emptied into them as far as it reaches */
  checking_left: string | null;
  /** what the cards still carry once checking is used up */
  cards_after_checking: string | null;
  savings_after: string | null;
  marks: SavingsMark[];
  open_marks: number;
  words: string;
  as_of: string;
}
/** One of Firefly's own recurring transactions (it creates the rows itself on the schedule). */
export interface RecurrenceRow {
  id: string;
  title: string;
  description: string;
  type: string;
  active: boolean;
  amount: string;
  source_name: string;
  destination_name: string;
  frequency: string;
  first_date: string | null;
  latest_date: string | null;
  repeat_until: string | null;
  next_date: string | null;
  notes: string;
}
/** A savings goal: a Firefly piggy bank with what went in since the month started. */
export interface GoalRow {
  id: string;
  name: string;
  account_id: string | null;
  account_name: string;
  target: string;
  saved: string;
  left: string;
  pct: number | null;
  this_month: string;
  start_date: string | null;
  target_date: string | null;
  notes: string;
  order: number;
}
export interface PlanLineRow {
  name: string;
  group: "fixed" | "envelope" | "sinking";
  monthly: string;
  spent: string;
  left: string;
  pct: number | null;
  count: number;
  status: "paid" | "due" | "ok" | "warn" | "over" | "short";
  note: string;
  /** set-asides only: the pot */
  since?: string | null;
  funded?: string;
  months_moved?: number;
  moved_this_month?: boolean;
  moved_amount?: string | null;
  drawn?: string;
  balance?: string;
  /** set-asides only: every charge the pot paid for, newest first, and the months put in */
  paid?: { date: string | null; description: string; amount: string }[];
  moves?: { month: string; amount: string }[];
}

export type PayEvery = "weekly" | "biweekly" | "semimonthly" | "monthly";
export interface PlanLineEdit {
  name: string;
  group: "fixed" | "envelope" | "sinking";
  monthly: string;
  match: string;
  note: string;
  /** set-asides only: when the pot started filling (the first pay date when null) and what was already in it */
  since?: string | null;
  opening?: string;
}
export interface PlanTransferEdit {
  name: string;
  amount: string;
  note: string;
  /** the Firefly account the money goes to, so the year's card can count real transfers */
  account?: string;
}
/** The plan as edited: the same shape as the `paycheck` block in dashboard.yaml. */
export interface PaycheckPlan {
  every: PayEvery;
  anchor: string | null;
  /** the expected take-home of one check; a check not landed yet is counted at this */
  check?: string | null;
  match: string;
  lines: PlanLineEdit[];
  savings: PlanTransferEdit[];
  quarterly: PlanTransferEdit[];
  quarterly_note: string;
  /** what the quarterly deposit looks like in Firefly; empty means lumps are not tracked */
  quarterly_match?: string;
}

/** One month of a savings row: moved, skipped, still open (this month), ahead, or before the plan had started. */
export type YearDot = "moved" | "skipped" | "open" | "ahead" | "before";
export interface YearPlace {
  name: string;
  kind: "savings" | "pot";
  tracked: boolean;
  reason: string | null;
  /** the pots sit in this account; its total is what went there on top of them */
  holds_pots: boolean;
  total: string | null;
  projected: string | null;
  months_moved: number | null;
  months_skipped: number | null;
  dots: YearDot[];
}
/** Running totals at the end of a month. `earned` and `kept` stop at today, the projected ones start there. */
export interface YearMonth {
  month: string;
  end: string;
  earned: string | null;
  kept: string | null;
  earned_projected: string | null;
  kept_projected: string | null;
  checks: number;
  checks_ahead: number;
}
interface YearShare {
  amount: string;
  pct: number | null;
}
/** The year so far, and the plan carried to December 31. Null means unknown, never zero. */
export interface YearData {
  year: number;
  years: number[];
  as_of: string;
  closed: boolean;
  just_started: boolean;
  first_pay: string | null;
  earned: {
    total: string;
    checks: number;
    lumps: number;
    lumps_total: string;
    lumps_tracked: boolean;
    projected: string | null;
    checks_ahead: number;
    lumps_ahead: number;
    check: string | null;
  };
  kept: { total: string; pct: number | null; projected: string | null; not_tracked: string[] };
  net_worth: { change: string | null; since: string | null; from_start: boolean; projected: string | null };
  months: YearMonth[];
  where: Record<"bills" | "spend" | "set_aside" | "savings" | "unmatched", YearShare> & { unmatched_count: number; from_pots: string };
  places: YearPlace[];
  pots_unbacked: string;
  accounts: string[];
}

export interface CheckRow {
  n: number;
  expected: string | null;
  landed: boolean;
  date: string | null;
  amount: string | null;
  assumed: boolean;
  job: string;
  job_amount: string | null;
}

/** The month's plan funded by the paychecks: the lines month to date, the checks expected and landed, where the rest goes. */
export interface PaycheckData {
  plan: PaycheckPlan;
  saved: boolean;
  configured: boolean;
  every: PayEvery;
  month: { start: string; end: string; days_left: number; name: string; key: string };
  checks: {
    rows: CheckRow[];
    expected: number;
    landed: number;
    income: string;
    projected_income: string | null;
    first_pay: string | null;
    before_start: boolean;
    next_pay: string | null;
  };
  lines: PlanLineRow[];
  totals: {
    bills: string;
    set_aside: string;
    set_aside_moved: string;
    planned: string;
    spent: string;
    left: string;
    unplanned: string;
    unplanned_count: number;
    to_savings: string | null;
    projected: boolean;
  };
  savings: { name: string; amount: string; note: string; rest?: boolean; no_checks?: boolean }[];
  quarterly: { lines: { name: string; amount: string; note: string }[]; total: string; quarter_ends: string; note: string };
  words: string;
  as_of: string;
}

export interface GoalsData {
  goals: GoalRow[];
  total_saved: string;
  accounts: { id: string; name: string; role: string | null }[];
}
export interface NetWorthPoint {
  date: string;
  net_worth: string;
  assets: string;
  liabilities: string;
}
export interface Milestone {
  kind: "net_worth" | "lifting" | "pots";
  id: string;
  title: string;
  detail: string;
  /** The day it was crossed (reached), the day the pace gets there (next), or null. */
  date: string | null;
  value?: number | string;
  to_go?: number | string;
  /** Reached in the last week and not yet seen: one small celebration. */
  new?: boolean;
}
export interface MilestonesData {
  reached: Milestone[];
  next: Milestone[];
  streaks: Milestone[];
  new_count: number;
  today: string;
}
/** Net worth per day: today's balances walked back through the transactions, plus the daily snapshots the box keeps. */
export interface NetWorthData {
  days: number;
  series: NetWorthPoint[];
  change_7d: string | null;
  change_30d: string | null;
  change_mtd: string | null;
  snapshot_days: number;
}
export interface TransactionRow {
  journal_id: number;
  group_id: string;
  date: string;
  description: string;
  amount: string;
  sign: number;
  type: string;
  account: string;
  counterparty: string | null;
  category: string | null;
  url: string | null;
  paid_from?: { account_id: string; account: string } | null;
}

// ---- cards
export interface CardData {
  id: string;
  label: string;
  annual_fee: string;
  account: { id: string; name: string; pinned: boolean } | null;
  configured: boolean;
  message?: string;
  balance?: string | null;
  balance_date?: string | null;
  credit_limit?: string | null;
  spend_month?: string;
  spend_30d?: string;
  back_month?: string;
  largest_purchase?: { description: string; amount: string; date: string } | null;
  last_credit?: { description: string; amount: string; date: string; benefit_id: string | null } | null;
  captured_ytd?: string;
  fee_offset?: number | null;
  still_available?: string | null;
  url?: string | null;
}

// ---- Discover 5% calendar
export interface CashbackQuarter {
  key: string;
  label: string;
  start: string;
  end: string;
  days_left: number;
  known: boolean;
  categories: { name: string; on_card: string; elsewhere: string }[];
  activation: { opens: string; deadline: string; open: boolean; days_to_deadline: number; activated: boolean; activated_at: string | null };
  spent?: string;
  cap?: string;
  cap_left?: string;
  cashback?: string;
  elsewhere?: string;
  elsewhere_missed?: string;
  tip?: string;
}
export interface CashbackData {
  configured: boolean;
  message?: string;
  card: { id: string; name: string } | null;
  rate?: string;
  quarter?: CashbackQuarter;
  next?: CashbackQuarter;
}

// ---- benefits
export type BenefitStatus = "used" | "partial" | "pending" | "unused" | "expired_unused" | "expired_partial" | "manual";
export interface PeriodResult {
  period_key: string;
  label: string;
  start: string | null;
  end: string | null;
  days_left: number;
  ended: boolean;
  cap: string;
  used: string;
  pending: string;
  remaining: string;
  status: BenefitStatus;
  expiring_soon: boolean;
  missing_credit: string | null;
  missing_credit_age_days: number | null;
  manual_entry: string | null;
  last_used?: string | null;
  next_eligible?: string | null;
}
export interface Evidence {
  journal_id: number;
  date: string;
  kind: string;
  amount: string;
  description: string;
  period_key: string | null;
  confidence: string | null;
  matched_purchase: number | null;
  attribution: string | null;
  override: boolean;
  over_cap: boolean;
  note: string | null;
  refunded?: string;
  credited?: string;
}
export interface BenefitOut {
  id: string;
  name: string;
  tracking: "matched" | "credits_only" | "manual" | "inferred";
  period: string;
  cap: string;
  enrollment_required: boolean;
  active_from: string | null;
  active_until: string | null;
  notes: string;
  current: PeriodResult | null;
  history: PeriodResult[];
  evidence: Evidence[];
}
export interface BenefitCard {
  card: string;
  label: string;
  annual_fee: string;
  account: { id: string; name: string } | null;
  captured_ytd: string;
  fee_offset: number | null;
  left_on_table_ytd: string;
  still_available: string;
  benefits: BenefitOut[];
}
/** What `?compact=1` answers with: the dashboard and the kiosk read neither the history nor the evidence. */
export type BenefitSummaryRow = Omit<BenefitOut, "history" | "evidence">;
export type BenefitSummaryCard = Omit<BenefitCard, "benefits"> & { benefits: BenefitSummaryRow[] };
export type BenefitsSummary = Omit<BenefitsData, "cards"> & { cards: BenefitSummaryCard[] };
export interface BenefitsData {
  year: number;
  today: string;
  catalog_last_verified: string;
  cards: BenefitCard[];
  expiring_soon: { card: string; card_label: string; id: string; name: string; remaining: string; days_left: number }[];
  missing_credits: { card: string; card_label: string; id: string; name: string; message: string }[];
}
export interface UnclassifiedItem {
  card: string;
  journal_id: number;
  group_id: string;
  date: string;
  amount: string;
  description: string;
  account: string;
  kind: string;
  benefit_id: string | null;
  confidence: string | null;
  note: string | null;
  suggested_pattern: string;
}
export interface OverrideRow {
  id: number;
  firefly_journal_id: number;
  classification: string;
  benefit_id: string | null;
  period_key: string | null;
  note: string | null;
  created_at: string;
}
export interface UnclassifiedData {
  items: UnclassifiedItem[];
  overrides: OverrideRow[];
  benefits: { id: string; name: string; card: string }[];
}

// ---- plex
export interface PlexSession {
  session_key: string | null;
  rating_key: string;
  type: string;
  title: string;
  subtitle: string | null;
  thumb: string | null;
  user: string | null;
  player: string | null;
  state: string;
  progress: number;
  transcoding: boolean;
}
export interface PlexItem {
  rating_key: string;
  type: string;
  title: string;
  subtitle: string | null;
  year: number | null;
  thumb: string | null;
  added_at: string | null;
  progress: number | null;
}
export interface PlexData {
  /** Which app the links open: Plex Web (default) or the Plezy client through plezy:// links. */
  client?: "web" | "plezy";
  server: {
    online: boolean;
    version: string | null;
    machine_id: string | null;
    name: string | null;
    owned?: boolean | null;
    shared_by?: string | null;
    via?: "direct" | "relay";
  };
  sessions: PlexSession[];
  /** false on a shared server: only the owner can see what is playing */
  sessions_available?: boolean;
  recently_added: PlexItem[];
  on_deck: PlexItem[];
  libraries: { key: string; title: string; type: string; count: number | null }[];
  links: { server: string; item_template: string };
}

// ---- vault
export interface VaultData {
  online: boolean;
  latency_ms: number | null;
  version: string | null;
  error: string | null;
  checked_at: string;
  backup: { available: boolean; newest_file?: string | null; age_hours?: number | null; error?: string } | null;
  public_url: string | null;
  admin_url: string | null;
}

// ---- transit (NJ Transit rail)
export type TransitState = "on_time" | "delayed" | "boarding" | "cancelled" | "departed";
export interface TransitDeparture {
  train_id: string;
  line: string;
  destination: string;
  scheduled: string;
  departs: string;
  delay_min: number;
  status: string | null;
  state: TransitState;
  track: string | null;
  direct: boolean;
  via: string | null;
}
export interface TransitStation {
  code: string;
  name: string;
}
export interface TransitData {
  from: TransitStation;
  to: TransitStation;
  via: TransitStation | null;
  outbound: TransitDeparture[];
  inbound: TransitDeparture[];
  messages: string[];
  generated_at: string;
}

// ---- oura
export interface OuraNight {
  day: string | null;
  type: string | null;
  bedtime_start: string | null;
  bedtime_end: string | null;
  total_sleep_min: number | null;
  time_in_bed_min: number | null;
  deep_min: number | null;
  rem_min: number | null;
  light_min: number | null;
  awake_min: number | null;
  latency_min: number | null;
  efficiency: number | null;
  average_hrv: number | null;
  average_heart_rate: number | null;
  lowest_heart_rate: number | null;
  average_breath: number | null;
  restless_periods: number | null;
}
export interface OuraSeriesPoint {
  day: string;
  sleep_score: number | null;
  readiness_score: number | null;
  activity_score: number | null;
  steps: number | null;
  total_sleep_min: number | null;
  average_hrv: number | null;
  lowest_heart_rate: number | null;
  average_breath?: number | null;
  temperature_deviation: number | null;
}
export interface OuraWorkout {
  activity: string | null;
  label: string | null;
  day: string | null;
  start: string | null;
  end: string | null;
  calories: number | null;
  distance_m: number | null;
  intensity: "easy" | "moderate" | "hard" | null;
  source: string | null;
}
export interface TrainingLoad {
  days_in_a_row: number;
  sessions_7d: number;
  planned: number;
  /** Tonnage (weight times reps) of the last three seven-day windows, newest last. */
  tonnage_weeks: number[];
  rising: boolean;
}
export interface OuraVerdict {
  verdict: "go" | "light" | "rest" | "unknown";
  title: string;
  reason: string;
  factors: string[];
  session: string | null;
  trained_today: boolean;
  /** The last weeks of lifting from Lock-In's export; null without it. */
  load?: TrainingLoad | null;
  hrv_trend?: { week: number; last_week: number; change_pct: number } | null;
  deload_due?: boolean;
}
export interface OuraHealth {
  status: "clear" | "watch" | "alert" | "stale" | "unknown";
  signals: { key: string; label: string; detail: string }[];
  advice: string | null;
}
export interface OuraData {
  today: string;
  latest_day: string;
  synced_today: boolean;
  nights_in_window: number;
  has_data: boolean;
  sleep: { score: number | null; contributors: Record<string, number | null>; night: OuraNight | null } | null;
  readiness: {
    score: number | null;
    contributors: Record<string, number | null>;
    temperature_deviation: number | null;
    temperature_trend_deviation: number | null;
  } | null;
  activity: {
    day: string | null;
    score: number | null;
    steps: number | null;
    active_calories: number | null;
    total_calories: number | null;
    target_calories: number | null;
    walking_km: number;
    high_min: number | null;
    medium_min: number | null;
    low_min: number | null;
    sedentary_min: number | null;
    inactivity_alerts: number | null;
    contributors: Record<string, number | null>;
  } | null;
  stress: { day_summary: "restored" | "normal" | "stressful" | null; stress_min: number | null; recovery_min: number | null } | null;
  spo2: { average: number | null; breathing_disturbance_index: number | null } | null;
  resilience: { level: "limited" | "adequate" | "solid" | "strong" | "exceptional" | null; contributors: Record<string, number> } | null;
  vo2_max: { value: number | null; day: string | null } | null;
  cardio_age: { vascular_age: number | null; day: string | null } | null;
  battery: { level: number | null; charging: boolean; at: string | null } | null;
  workouts: OuraWorkout[];
  series: OuraSeriesPoint[];
  generated_at: string;
  /** Computed by the dashboard on the way out: today's lift verdict and the health signals. */
  verdict?: OuraVerdict;
  health?: OuraHealth;
}
/** The sign-in state of an OAuth integration (Oura, Withings). */
export interface AuthStatus {
  configured: boolean;
  connected: boolean;
  connected_at: string | null;
  expires_at: string | null;
  mocked: boolean;
  redirect_uri: string;
}

// ---- withings
export interface WithingsPoint {
  date: string;
  at: string | null;
  device: string | null;
  weight_lb: number | null;
  weight_kg: number | null;
  trend_lb: number | null;
  fat_pct: number | null;
  fat_mass_lb: number | null;
  lean_mass_lb: number | null;
  muscle_mass_lb: number | null;
  water_mass_lb: number | null;
  water_pct: number | null;
  bone_mass_lb: number | null;
  heart_rate: number | null;
  visceral_fat: number | null;
  pulse_wave_velocity: number | null;
  vascular_age: number | null;
  basal_metabolic_rate: number | null;
  metabolic_age: number | null;
  extracellular_water_lb: number | null;
  intracellular_water_lb: number | null;
  period: "morning" | "afternoon" | "evening" | null;
  outlier: boolean;
}
export type PaceBand = "in" | "below" | "above" | "wrong_direction";
export type CompositionQuality = "steady" | "fat_loss" | "muscle_loss" | "mixed_loss" | "lean_gain" | "fat_gain" | "mixed_gain";
export type SignalSeverity = "info" | "warn" | "bad";
export interface ScaleSignal {
  key: string;
  severity: SignalSeverity;
  title: string;
  detail: string | null;
}
export interface ScaleInsights {
  pace: {
    lb_per_week: number;
    pct_per_month: number;
    direction: "losing" | "gaining" | "flat";
    window_days: number;
    points: number;
    band: PaceBand | null;
  } | null;
  target: { lb_per_week: number | null; goal_date: string | null } | null;
  projection: { goal_date: string | null; goal_lb: number | null; milestone_lb: number | null; milestone_date: string | null } | null;
  composition: {
    window_days: number;
    from: string;
    to: string;
    weight_change_lb: number;
    fat_change_lb: number;
    lean_change_lb: number;
    quality: CompositionQuality;
    summary: string;
  } | null;
  consistency: { days_per_week: number | null; morning_share: number | null; daily_swing_lb: number | null };
  signals: ScaleSignal[];
  headline: string;
}
export interface WithingsData {
  today: string;
  has_data: boolean;
  latest: WithingsPoint | null;
  latest_day: string | null;
  weighed_today: boolean;
  days_since_weigh_in: number | null;
  weigh_ins: number;
  avg7_lb: number | null;
  avg7_prev_lb: number | null;
  weekly_change_lb: number | null;
  fat_avg7_pct: number | null;
  fat_weekly_change_pct: number | null;
  change_30d_lb: number | null;
  change_90d_lb: number | null;
  series: WithingsPoint[];
  series_days: number;
  height_m: number | null;
  bmi: number | null;
  daily_swing_lb: number | null;
  outliers: number;
  periods: { morning: number; afternoon: number; evening: number };
  insights?: ScaleInsights;
}

// ---- the task board
export type TaskStatus = "todo" | "doing" | "done";
export type TaskPriority = "high" | "medium" | "low";
export type TaskCategory = "home" | "errands" | "money" | "health" | "work" | "people";
export type TaskRepeat = "weekly" | "monthly" | "yearly";
export interface TaskInput {
  title: string;
  notes: string;
  priority: TaskPriority;
  /** YYYY-MM-DD in New York, or null for no date. */
  due_date: string | null;
  /** HH:MM on that day, or null for any time. */
  due_time: string | null;
  category: TaskCategory | null;
  /** Finishing the task puts the next one on the board. Needs a due date. */
  repeat: TaskRepeat | null;
}
export interface Task extends TaskInput {
  id: number;
  status: TaskStatus;
  created_at: string;
  done_at: string | null;
  due_state: "none" | "overdue" | "today" | "soon" | "later";
  /** "2 days overdue", "Due today, 5 PM", "Due Friday": worked out by the server on every read. */
  due_label: string | null;
  days_until: number | null;
}
export interface TasksData {
  /** Open tasks soonest due first, then the finished ones, newest first. */
  tasks: Task[];
  open: number;
  overdue: number;
  due_today: number;
  today: string;
}

// ---- bucket list
export type RenewalStatus = "ok" | "soon" | "urgent" | "overdue" | "done";
export interface RenewalInput {
  name: string;
  /** YYYY-MM-DD, a day in New York. */
  due: string;
  /** 0 means once. */
  every_months: number;
  note: string;
  url?: string | null;
  /** A placeholder date: the card says so and the attention strip stays quiet until it is set. */
  unsure: boolean;
}
export interface Renewal extends RenewalInput {
  id: number;
  key: string | null;
  done: boolean;
  renewed_at: string | null;
  days_until: number;
  status: RenewalStatus;
}
export interface RenewalsData {
  /** Soonest first, done ones last. */
  items: Renewal[];
  counts: { overdue: number; urgent: number; soon: number; unsure: number };
  today: string;
}
export interface BucketItem {
  id: number;
  title: string;
  done: boolean;
  done_at: string | null;
  created_at: string;
  position: number;
}
export interface BucketData {
  items: BucketItem[];
  total: number;
  done: number;
}

// ---- the character sheet and the Sunday reset (services/character.py, services/weekly.py)
export type StatKey = "strength" | "recovery" | "stamina" | "gold" | "discipline" | "adventure";
export interface Level {
  level: number;
  xp: number;
  into: number;
  needs: number;
}
export interface BossFight {
  month: string;
  month_name: string;
  name: string;
  line: string;
  hp: number;
  hp_max: number;
  /** 1 the first time; one more for every year it was beaten. Missing on fights judged before this existed. */
  rank?: number;
  weak_to: string;
  /** `weak` is what this boss takes double damage from. */
  hits: { kind: string; words: string; one: string; count: number; each: number; damage: number; weak: boolean }[];
  /** Its health at the end of each day of the month so far. */
  trail: number[];
  last_blow: { day: string; label: string } | null;
  /** What the month's budget has left; null when the plan has nothing for the month. */
  shield: { planned: string; left: string; pct: number } | null;
  status: "fighting" | "boss_down" | "knocked_out" | "won" | "lost";
  days_left: number;
  budget_missing?: boolean;
}
export type BodyRegion = "shoulders" | "chest" | "back" | "arms" | "core" | "legs";
/** What the figure is drawn from (services/avatar.py): muscle from the lifting log, clothes from net worth. */
/** A step on a net worth ladder. */
export interface WorthStep {
  tier: number;
  name: string;
  /** From 0 to 1 on the way to the next one. */
  part: number;
  next: string | null;
  to_next: string | null;
}
/** What the scale says, averaged over four weeks. Size and lean run from 0 to 100; null without a reading. */
export interface Build {
  fat_pct: number | null;
  ffmi: number | null;
  size: number | null;
  lean: number | null;
}
export interface CharacterLook {
  body: { key: BodyRegion; score: number; sets: number; gain_pct: number | null }[];
  build: Build;
  outfit: WorthStep | null;
  ride: WorthStep | null;
  tired: boolean;
}
export interface Trial {
  key: string;
  name: string;
  goal: string;
  have: string | null;
  pct: number;
  done: boolean;
  /** Why it cannot be counted yet. */
  missing: string | null;
  /** The year it is reached at the pace of the last four weeks. */
  around: number | null;
}
export interface Climb {
  pct: number;
  /** From 1; the last one takes every trial. */
  form: number;
  forms: string[];
  trials: Trial[];
  homes: { name: string; need: number; owned: boolean }[];
  outfits: { name: string; need: string | null; owned: boolean }[];
  rides: { name: string; need: string | null; owned: boolean }[];
}
export type GearSlot = "title" | "head" | "face" | "neck" | "hand" | "back" | "pet" | "aura";
export type Worn = Record<GearSlot, string | null>;
export interface GearItem {
  key: string;
  slot: GearSlot;
  name: string;
  line: string;
  have: number;
  need: number;
  words: string;
  owned: boolean;
}
export interface Weapon {
  key: string;
  lift: string;
  weapon: string;
  tier: number;
  rarity: string;
  best_lb: number;
  best_day: string;
  gain_pct: number;
  next: string | null;
  next_lb: number | null;
  sessions: number;
}
export interface Quest {
  key: string;
  words: string;
  have: number;
  need: number;
  done: boolean;
  failed?: boolean;
  xp: number;
}
export interface CharacterHome {
  tier: number;
  name: string;
  next: string | null;
  next_level: number | null;
}
export interface Road {
  steps: number;
  miles: number;
  here: number;
  since: string;
  stops: { miles: number; name: string; line: string; reached: boolean }[];
}
export interface Season {
  key: string;
  season: string;
  name: string;
  theme: string;
  start: string;
  end: string;
  xp: number;
  /** 0 for none, then 1 for Bronze up to 5 for Mythic. */
  cup: number;
  cup_name: string | null;
  deeds: string[];
}
export interface Campaign {
  total: number;
  book: number;
  books: string[];
  /** Chapters in a book. */
  a_book: number;
  xp: number;
  now: {
    number: number;
    title: string;
    opening: string;
    relic: string;
    since: string;
    goals: { kind: string; words: string; have: number; need: number; done: boolean }[];
  } | null;
  past: { number: number; title: string; opening: string; ending: string; relic: string; day: string }[];
}
export type SealKind = "date" | "level" | "form";
export interface Letter {
  id: number;
  kind: SealKind;
  target: string;
  written: string;
  state: "sealed" | "ready" | "open";
  opened: string | null;
  /** Only once it has been opened; the server keeps it until then. */
  text: string | null;
  then: { level: number; form: number; form_name: string; look: CharacterLook; worn: Worn } | null;
}
export interface LettersData {
  letters: Letter[];
  level: number;
  form: number;
  last_level: number;
  last_form: number;
}
export type OathSize = "steady" | "brave" | "heroic";
export interface Oath {
  year: number;
  kind: string;
  size: OathSize;
  name: string;
  words: string;
  have: number;
  need: number;
  xp: number;
  status: "ahead" | "going" | "on_pace" | "behind" | "out_of_reach" | "kept" | "broken";
  day: string | null;
  a_week: number | null;
}
export interface YearPage {
  year: number;
  going: boolean;
  title: string;
  stat: StatKey;
  xp: number;
  level_from: number;
  level_to: number;
  months: number[];
  active_days: number;
  best_day: { day: string; xp: number };
  streak: string | null;
  /** `before` is null when the year before was not tracked from its start. */
  rows: { kind: string; count: number; words: string; before: number | null }[];
}
export interface CharacterData {
  oaths: {
    /** The year oaths can be sworn for right now. */
    open_year: number | null;
    max: number;
    now: Oath[];
    past: Oath[];
    choices: { kind: string; name: string; words: string; last_year: number; sizes: { size: OathSize; need: number; xp: number }[] }[];
  };
  yearbook: YearPage[];
  campaign: Campaign;
  seasons: {
    now: Season & {
      days_left: number;
      next: string | null;
      next_xp: number | null;
      pace: string | null;
      cups: { name: string; xp: number; won: boolean }[];
    };
    past: Season[];
    gold: number;
  };
  climb: Climb;
  bestiary: { month: string; month_name: string; name: string; line: string; weak_to: string; status: BossFight["status"] | null; wins: number }[];
  /** XP a day for half a year, from a Monday to today. */
  calendar: { day: string; xp: number }[];
  /** What comes next at the pace of the last four weeks, soonest first. */
  forecast: { kind: "level" | "home" | "gear"; name: string; day: string }[];
  quests: Quest[];
  bounties: Quest[];
  effects: { key: string; good: boolean; name: string; why: string; tip: string }[];
  streaks: { key: string; words: string; now: number; best: number }[];
  duel: { rounds: { stat: StatKey; you: number; shadow: number }[]; you: number; shadow: number };
  records: { name: string; value: string; day: string }[];
  road: Road | null;
  gear: { items: GearItem[]; worn: Worn; next: string[] };
  arsenal: Weapon[];
  home: CharacterHome;
  skills: { stat: StatKey; skills: { name: string; level: number; learned: boolean }[] }[];
  chronicle: { day: string; kind: string; title: string; line: string }[];
  /** The figure at the end of each month so far, oldest first; the last one is today. */
  then: { day: string; level: number; home: CharacterHome; body: CharacterLook["body"]; build: Build; outfit: WorthStep | null; ride: WorthStep | null }[];
  look: CharacterLook;
  level: Level;
  rank: string;
  class: { name: string; motto: string; stat: StatKey | null };
  last_level_up: { level: number; day: string } | null;
  stats: (Level & { key: StatKey; week: number })[];
  week_xp: number;
  weeks: { week_start: string; xp: number }[];
  badges: { key: string; name: string; words: string; count: number; tier: string | null; next: number | null; next_tier: string | null }[];
  recent: { day: string; kind: string; stat: StatKey; xp: number; label: string }[];
  boss: BossFight;
  past: BossFight[];
  today: string;
}

export type DecisionKind = "workouts" | "sleep" | "steps" | "tasks" | "spend" | "custom";
export interface DecisionInput {
  kind: DecisionKind;
  target: string | null;
  text?: string;
}
export interface Decision {
  week: string;
  kind: DecisionKind;
  target: string | null;
  text: string;
  done: string | null;
  status: "upcoming" | "going" | "kept" | "missed" | "ask";
}
export interface WeekRow {
  key: string;
  label: string;
  value: string | null;
  money?: string;
  detail: string | null;
  tone: "good" | "warn" | "neutral";
}
export interface WeeklyData {
  week: string;
  week_end: string;
  next_week: string;
  rows: WeekRow[];
  wins: string[];
  slips: string[];
  xp: number;
  xp_before: number;
  ahead: { key: string; text: string; day: string }[];
  last: Decision | null;
  decision: Decision | null;
  options: { kind: DecisionKind; target: string; why: string }[];
  due: boolean;
  today: string;
}

// ---- the hardware map (config/homelab.yaml)
export type HomelabNodeKind =
  "internet" | "router" | "patch" | "switch" | "server" | "pc" | "laptop" | "phone" | "monitor" | "adapter" | "audio" | "input" | "console" | "service";
export type HomelabLinkKind = "ethernet" | "display" | "usb" | "audio" | "wifi" | "tailscale" | "power";
export interface HomelabGroup {
  id: string;
  name: string;
  detail: string;
  cells: [number, number, number, number];
}
export interface HomelabNode {
  id: string;
  kind: HomelabNodeKind;
  name: string;
  model: string;
  group: string | null;
  pos: [number, number];
  ip: string | null;
  hostname: string | null;
  port: number | null;
  probe: string | null;
  container: string | null;
  sleep: string | null;
  wake: string | null;
  notes: string;
  ports: string[];
  plugs: { port: string; to: string | null; label: string }[];
  specs: Record<string, string>;
}
export interface HomelabPhoto {
  src: string;
  title: string;
  caption: string;
  hotspots: { node: string; box: [number, number, number, number] }[];
}
export interface HomelabLink {
  from: string;
  to: string;
  kind: HomelabLinkKind;
  label: string;
  from_port: string;
  to_port: string;
}
export interface HomelabData {
  groups: HomelabGroup[];
  nodes: HomelabNode[];
  links: HomelabLink[];
  photos: HomelabPhoto[];
  edit: string;
}

// ---- salary progression
export interface SalaryEntry {
  id: number;
  starts: string;
  base: string;
  bonus: string;
  equity: string;
  stipend: string;
  age: number | null;
  note: string;
  created_at: string;
  total: string;
  change: string | null;
  change_pct: number | null;
}
export interface SalaryInput {
  starts?: string;
  base?: string;
  bonus?: string;
  equity?: string;
  stipend?: string;
  age?: number | null;
  note?: string;
}
export interface SalaryData {
  entries: SalaryEntry[];
  current: SalaryEntry | null;
  next: SalaryEntry | null;
  since_first: { from: string; change_pct: number | null; years: number } | null;
}

// ---- trips (the places globe)
export interface Visit {
  id: number;
  place: string;
  region: string | null;
  country: string;
  country_code: string | null;
  lat: number;
  lon: number;
  started: string | null;
  ended: string | null;
  companions: string;
  notes: string;
  created_at: string;
}
export interface TripsData {
  visits: Visit[];
  places: number;
  countries: string[];
}
/** A city from the place lookup, ready to become a pin. */
export interface PlaceHit {
  name: string;
  region: string | null;
  country: string;
  country_code: string | null;
  lat: number;
  lon: number;
}
export type VisitInput = Omit<Visit, "id" | "created_at">;

// ---- planned trips
export type TripKind = "work" | "weekend" | "vacation";
export interface TripItem {
  id: number;
  trip_id: number;
  item: string;
  packed: boolean;
  position: number;
}
export interface TripWeather {
  current: WeatherCurrent | null;
  daily: WeatherDay[];
  units: string;
  fetched_at: string | null;
}
export interface PlannedTrip {
  id: number;
  name: string;
  place: string;
  region: string | null;
  country: string | null;
  country_code: string | null;
  lat: number;
  lon: number;
  starts: string;
  ends: string;
  kind: TripKind;
  depart: string;
  back: string;
  notes: string;
  created_at: string;
  items: TripItem[];
  packing: { total: number; packed: number };
  status: "upcoming" | "away" | "past";
  days_until: number;
  day_of: number | null;
  days_left: number | null;
  nights: number;
  mode: ModeName;
}
export interface PlansData {
  trips: PlannedTrip[];
  next: (PlannedTrip & { weather: TripWeather | null }) | null;
}
export interface TripInput {
  name?: string;
  place: string;
  region?: string | null;
  country?: string | null;
  country_code?: string | null;
  lat: number;
  lon: number;
  starts: string;
  ends: string;
  kind: TripKind;
  depart?: string;
  back?: string;
  notes?: string;
}

// ---- containers
export interface ContainerRow {
  id: string;
  short_id: string;
  name: string;
  display_name: string;
  image: string | null;
  state: string;
  status: string;
  health: string;
  uptime_seconds: number | null;
  started_at: string | null;
  restart_count: number | null;
  restart_increased: boolean;
  exit_code: number | null;
  url: string | null;
  critical: boolean;
  hidden: boolean;
  project: string | null;
  service: string | null;
  ports: string[];
}
export interface ContainersData {
  summary: {
    total: number;
    running: number;
    stopped: number;
    paused: number;
    restarting: number;
    unhealthy: number;
    server_version: string | null;
    engine_total: number | null;
  };
  groups: { project: string; containers: ContainerRow[] }[];
  restart_allowed: boolean;
  portainer_url: string | null;
  generated_at: string;
}

// ---- subway (MTA)
export interface SubwayArrival {
  route: string;
  minutes: number;
  time: string | null;
  trip: string | null;
}
export interface SubwayDirection {
  label: string;
  arrivals: SubwayArrival[];
}
export interface SubwayStation {
  id: string;
  name: string;
  routes: string[];
  borough: string;
  directions: SubwayDirection[];
}
export interface SubwayAlert {
  routes: string[];
  kind: string | null;
  header: string;
  disruption: boolean;
  updated_at: string | null;
}
export interface SubwayData {
  stations: SubwayStation[];
  alerts: SubwayAlert[];
  disruptions: number;
  feed_errors: string[];
  generated_at: string;
}

// ---- the daily brief
export type BriefTone = "bad" | "warn" | "good" | "info";
/** One thing the brief says: an action ("Wear the heavy coat") with its reason, or a note ("Slept 7h25, readiness 82"). */
export interface BriefItem {
  key: string;
  kind: "action" | "note";
  icon: string;
  tone: BriefTone;
  title: string;
  detail: string | null;
  sources: string[];
}
export interface BriefPush {
  configured: boolean;
  at: string | null;
  last: { at: string; reason: string; ok: boolean; error: string | null; headline?: string } | null;
}
/** The leave-by moment as data: when to be out the door for the first in-person event ahead, and the train that makes it. */
export interface BriefLeave {
  at: string;
  event: string;
  event_at: string;
  location: string | null;
  train: { departs: string; origin: string; via: string | null; delay_min: number } | null;
}
export interface BriefData {
  date: string;
  day_part: "night" | "morning" | "afternoon" | "evening";
  headline: string;
  leave?: BriefLeave | null;
  actions: BriefItem[];
  notes: BriefItem[];
  sources: string[];
  generated_at: string;
  push: BriefPush;
}

// ---- probes and attention
export interface ProbesData {
  probes: { name: string; url: string | null; ok: boolean; status_code: number | null; latency_ms: number | null; error: string | null }[];
  checked_at: string;
}
export interface AttentionItem {
  /** Stable for the same source and title, so a "got it" outlives the next rebuild. */
  id: string;
  severity: "critical" | "warning" | "info";
  icon: string;
  title: string;
  detail: string | null;
  link: string | null;
  source: string;
  time: string | null;
  /** False for a critical item: something broken is fixed, not waved away. */
  dismissable: boolean;
}
export interface AttentionData {
  items: AttentionItem[];
  /** How many chips the user has said "got it" to (Settings brings them back). */
  dismissed: number;
}

// ---- config, status, settings
export interface PublicConfig {
  owner_name: string;
  timezone: string;
  locations: { name: string; default: boolean }[];
  selected_location: string;
  units: string;
  links: { name: string; url: string; icon: string }[];
  cards: { id: string; label: string }[];
  ui: { theme: string; accent: string; kiosk_rotate_seconds: number; backdrop: "smoke" | "black" };
  privacy: { hide_amounts_by_default: boolean; kiosk_hide_amounts: boolean };
  version: string;
  features: { finance_sync: boolean; docker_restart: boolean; writeback_tags: boolean; kiosk: boolean; mock_mode: boolean };
  auth: { password_configured: boolean };
  catalog_last_verified: string;
  currency: string;
}
export interface StatusRow {
  module: string;
  status: ModuleStatus;
  configured: boolean;
  fetched_at: string | null;
  last_attempt: string | null;
  stale: boolean;
  error: string | null;
  interval: number;
  mocked: boolean | null;
  setup_hint: string[];
}
export interface SettingsData {
  values: Record<string, string>;
  card_accounts: Record<string, { id: string; name: string; type: string; role: string | null; pinned: boolean } | null>;
  accounts: { id: string; name: string; type: string; role: string | null }[];
  catalog_last_verified: string;
}
export interface Me {
  authenticated: boolean;
  mode: "session" | "kiosk" | null;
  read_only: boolean;
  password_configured: boolean;
}

// ---- recurring charges
export interface RecurringItem {
  key: string;
  name: string;
  merchant: string | null;
  account: string | null;
  category: string | null;
  cadence: "weekly" | "biweekly" | "monthly" | "bimonthly" | "quarterly" | "semiannual" | "annual";
  interval_days: number;
  amount: string;
  previous_amount: string | null;
  amount_min: string;
  amount_max: string;
  variable: boolean;
  occurrences: number;
  first_seen: string;
  last_seen: string;
  next_expected: string;
  days_until_next: number;
  monthly_cost: string;
  annual_cost: string;
  total_paid?: string;
  price_history?: { date: string; amount: string }[];
  status: "active" | "lapsed";
  new: boolean;
  price_increase: boolean;
  passthrough: boolean;
  ignored: boolean;
  url: string | null;
}
export interface RestockItem {
  key: string;
  name: string;
  merchant: string | null;
  category: string | null;
  interval_days: number;
  interval_words: string;
  steady: boolean;
  occurrences: number;
  last_bought: string;
  /** The last purchase is a tick on the card, not a Firefly row yet. */
  ticked: boolean;
  next_due: string;
  days_until: number;
  amount: string;
  amount_avg: string;
  status: "ok" | "due" | "overdue";
  ignored: boolean;
  url: string | null;
}
export interface RestockData {
  items: RestockItem[];
  totals: { count: number; due_count: number; overdue_count: number; ignored_count: number };
  today: string;
}
export interface SubscriptionItem {
  key: string;
  name: string;
  merchant: string | null;
  category: string | null;
  cadence: RecurringItem["cadence"];
  amount: string;
  annual_cost: string;
  monthly_cost: string;
  total_paid: string | null;
  first_seen: string;
  last_seen: string;
  next_expected: string;
  occurrences: number;
  variable: boolean;
  first_amount: string;
  /** What the price rise since the first charge costs over a year; "0.00" when the price never rose. */
  creep_year: string;
  creep_since: string | null;
  price_history: { date: string; amount: string }[];
  decision: "keep" | "cancel" | null;
  by: string | null;
  days_to: number | null;
  note: string | null;
  /** A charge landed after the cancel day. */
  charged_after: boolean;
  url: string | null;
}
export interface SubscriptionsData {
  items: SubscriptionItem[];
  totals: {
    count: number;
    annual_total: string;
    creep_total: string;
    creep_count: number;
    undecided: number;
    keep: number;
    cancel: number;
    cancel_saves: string;
  };
  today: string;
}
export interface RecurringData {
  items: RecurringItem[];
  totals: {
    monthly_total: string;
    annual_total: string;
    active_count: number;
    new_count: number;
    increased_count: number;
    lapsed_count: number;
    ignored_count: number;
  };
  today: string;
}

// ---- Lock-In training
export interface TrainingData {
  version: string | null;
  today: string;
  phase: { key: string | null; name: string | null; week: number | null; deload: boolean };
  days_until_goal: number;
  goal_date: string;
  sessions_this_week: number;
  sessions_planned: number;
  streak_weeks: number;
  /** Days trained and logged; one rest day at a time keeps it, two in a row reset it. Null from older Lock-In servers. */
  day_streak: { days: number; last_trained: string | null; at_risk: boolean; rest_days_allowed: number } | null;
  /** Heaviest weight and the most reps at it, per headline lift. Empty from older Lock-In servers. */
  top_lifts: { key: string; label: string; weight: number; reps: number; date: string }[];
  streak_min_sessions: number;
  streak_risk: "safe" | "ok" | "at_risk" | "lost";
  sessions_needed_for_streak: number;
  days_left_in_week: number;
  last_session: { date: string; template_key: string; name: string } | null;
  next_session: { template_key: string; name: string } | null;
  trained_today: boolean;
  weighed_today: boolean;
  weight: {
    latest: { date: string; lb: number } | null;
    avg7: number | null;
    avg7_prev: number | null;
    weekly_change: number | null;
    target_weekly_change: number | null;
    on_track: boolean | null;
  };
  week: { date: string; label: string; done: boolean; today: boolean; future: boolean }[] | null;
  weight_series: { date: string; weight: number }[] | null;
  public_url: string | null;
  generated_at: string;
}

// ---- fitness
export type Muscle = "chest" | "back" | "shoulders" | "biceps" | "triceps" | "quads" | "hamstrings" | "glutes" | "calves" | "abs";
export type VolumeZone = "below_minimum" | "building" | "target" | "high";
export type WeightBand = "below" | "in" | "above";
export type BulkState = "on_track" | "gaining_without_strength" | "recomping" | "under_eating";
export interface FitnessZones {
  below_minimum_max: number;
  building_max: number;
  target_max: number;
}
export interface FitnessSettings {
  alpha: number;
  band_low_pct: number;
  band_high_pct: number;
  target_sessions: number;
  zones: FitnessZones;
  plateau_weeks: number;
  flat_pct: number;
  units: string;
}
export interface MuscleMapEntry {
  name: string;
  primary: Muscle[];
  secondary: Muscle[];
}
export interface MuscleMap {
  map: Record<string, MuscleMapEntry>;
  muscles: Muscle[];
  unmapped: string[];
}
export interface MuscleMapInput {
  exercise_key: string;
  name?: string;
  primary: Muscle[];
  secondary: Muscle[];
}
export interface FitnessWeightPoint {
  date: string;
  raw: number | null;
  trend: number;
}
export interface FitnessCorridorPoint {
  date: string;
  low: number;
  high: number;
}
export interface FitnessWeight {
  status: "ok" | "collecting";
  days_of_data: number;
  trend: { date: string; lb: number } | null;
  rate: { lb_per_week: number; pct_per_month: number; band: WeightBand } | null;
  change_30d_lb: number | null;
  change_90d_lb: number | null;
  series: FitnessWeightPoint[];
  corridor: FitnessCorridorPoint[];
}
export interface FitnessConsistency {
  week_start: string;
  this_week: number;
  target: number;
  weeks: { week_start: string; sessions: number }[];
  heatmap: { date: string; sessions: number }[];
  days_since_muscle: { muscle: Muscle; days: number | null }[];
}
export interface VolumeExercise {
  exercise_key: string;
  name: string;
  sets: number;
}
export interface VolumeMuscle {
  muscle: Muscle;
  sets: number;
  zone: VolumeZone;
  exercises: VolumeExercise[];
}
export interface FitnessVolume {
  week_start: string;
  muscles: VolumeMuscle[];
  weeks: { week_start: string; sets: Partial<Record<Muscle, number>> }[];
  unmapped: { exercise_key: string; sets: number }[];
  zones: FitnessZones;
}
export interface StrengthPoint {
  date: string;
  e1rm: number;
  pr: boolean;
}
export interface StrengthExercise {
  exercise_key: string;
  name: string;
  best_e1rm: number;
  sessions: number;
  points: StrengthPoint[];
  rep_prs: { weight: number; reps: number; date: string }[];
}
export interface RecentPr {
  date: string;
  exercise_key: string;
  name: string;
  kind: "rep" | "e1rm";
  weight: number;
  reps: number;
  e1rm: number | null;
}
export interface FitnessStrength {
  prs_this_week: number;
  exercises: StrengthExercise[];
  recent_prs: RecentPr[];
}
export interface StalledItem {
  exercise_key: string;
  name: string;
  pct_change: number;
  sessions: number;
  sparkline: { date: string; e1rm: number }[];
}
export interface FitnessStalled {
  count: number;
  window_weeks: number;
  items: StalledItem[];
}
export interface BulkQuality {
  state: BulkState;
  label: string;
  weight_change_pct: number;
  strength_change_pct: number;
  weeks: { week_start: string; trend_lb: number; strength_index: number }[];
}
export interface FitnessData {
  as_of: string;
  units: string;
  settings: FitnessSettings;
  weight: FitnessWeight;
  consistency: FitnessConsistency;
  volume: FitnessVolume;
  strength: FitnessStrength;
  stalled: FitnessStalled;
  bulk_quality: BulkQuality | null;
  muscle_map: Record<string, MuscleMapEntry>;
}

// ---- local LLM chat
export interface LlmData {
  model: string;
  models: string[];
  mocked: boolean;
}

// ---- life modes
export type ModeName = "HOME" | "OFFICE" | "WFH" | "WORK_TRAVEL" | "WEEKEND_AWAY" | "VACATION" | "SICK";
export type ModeSource = "manual" | "calendar" | "location" | "schedule" | "default";
export type OverrideUntil = "4h" | "end_of_day" | "date" | "until_cleared";
export interface ModeOverride {
  mode: ModeName;
  set_at: string;
  expires_at: string | null;
  until: OverrideUntil;
}
export interface ModeSettings {
  timezone: string;
  travel_timezone: string | null;
  work_start_date: string;
  holidays: string[];
  workdays: number[];
  office_start: string;
  office_end: string;
  wfh_check: string;
  leave_office_until: string;
  weekend_from_weekday: number;
  weekend_from: string;
  weekend_until_weekday: number;
  weekend_until: string;
  location_expiry_hours: number;
  location_min_gap_minutes: number;
  override_hours: number;
  location_retention_days: number;
  zones: { home: string; office: string; weekend: string };
  tags: { worktrip: string; vacation: string; away: string; office: string; wfh: string };
}
export interface ModeSuggestion {
  id: string;
  title: string;
  start: string;
  end: string;
  all_day: boolean;
  mode: ModeName;
  through: string;
}
export interface ModeLocationStatus {
  token_set: boolean;
  token_since: string | null;
  last_event: { zone: string; event: "arrive" | "leave"; at: string } | null;
  retention_days: number;
  zones: string[];
}
export interface LocationTokenReply {
  token: string;
  since: string;
  path: string;
}
export type NotificationLevel = "all" | "important" | "urgent";
export type WorkoutHint = "normal" | "evening" | "midday" | "hotel" | "paused";
export interface ModeReaction {
  mode: ModeName;
  tiles: string[];
  hidden: string[];
  missing: string[];
  notification_level: NotificationLevel;
  brief_first: string[];
  brief_drop: string[];
  workout_hint: WorkoutHint;
}
export interface ModeHistoryRow {
  id: number;
  mode: ModeName;
  reason: string;
  source: ModeSource;
  started_at: string;
  expires_at: string | null;
  trigger: string;
  details: Record<string, unknown>;
}
export interface ModeHistory {
  days: number;
  items: ModeHistoryRow[];
}
export interface SimLocation {
  zone: string;
  event: "arrive" | "leave";
  at: string;
}
export interface SimCalendar {
  mode: ModeName;
  title: string;
  start: string;
  end: string;
  all_day: boolean;
}
export interface SimulateBody {
  at?: string;
  override?: { mode: ModeName; until?: OverrideUntil; date?: string; set_at?: string };
  no_override?: boolean;
  calendar?: SimCalendar[];
  calendar_stale?: boolean;
  locations?: SimLocation[];
}
export interface SimTraceStep {
  step: "override" | "calendar" | "location" | "schedule" | "default";
  mode: ModeName | null;
  reason: string | null;
  won: boolean;
}
export interface SimulateResult {
  at: string;
  inputs: { override: ModeOverride | null; calendar: SimCalendar[]; calendar_stale: boolean; locations: SimLocation[] };
  mode: ModeName;
  reason: string;
  source: ModeSource;
  expires_at: string | null;
  next_change_at: string | null;
  details: Record<string, unknown>;
  trace: SimTraceStep[];
}
export interface ModeData {
  mode: ModeName;
  reason: string;
  source: ModeSource;
  expires_at: string | null;
  next_change_at: string | null;
  details: Record<string, unknown>;
  since: string | null;
  evaluated_at: string | null;
  trigger: string;
  override: ModeOverride | null;
  suggestions: ModeSuggestion[];
  location: ModeLocationStatus;
  reactions: ModeReaction;
  modes: ModeName[];
  manual_only: ModeName[];
  settings: ModeSettings;
}

// ---- the Smart home page (Home Assistant)
export interface HomeDevice {
  id: string;
  name: string;
  room: string | null;
  available: boolean;
  changed: string | null;
}
export interface HomeLight extends HomeDevice {
  on: boolean;
  dimmable: boolean;
  /** 1 to 100, or null when the light is off or does not say. */
  brightness: number | null;
}
export interface HomeSwitch extends HomeDevice {
  on: boolean;
}
export interface HomeClimate extends HomeDevice {
  mode: string;
  modes: string[];
  action: string | null;
  current: number | null;
  target: number | null;
  low: number | null;
  high: number | null;
  min: number | null;
  max: number | null;
  step: number;
  humidity: number | null;
}
export type VacuumState = "cleaning" | "docked" | "idle" | "paused" | "returning" | "error";
export interface HomeVacuum extends HomeDevice {
  state: VacuumState;
  battery: number | null;
  progress: number | null;
  last_clean: string | null;
  error: string | null;
}
export interface HomeActivity {
  id: string;
  kind: string;
  text: string;
  at: string;
}
export interface SmartHomeData {
  /** True when the devices are made up (mock mode or the preview). */
  sample: boolean;
  url: string | null;
  lights: HomeLight[];
  switches: HomeSwitch[];
  climate: HomeClimate[];
  vacuums: HomeVacuum[];
  locks: (HomeDevice & { locked: boolean; state: string })[];
  /** `live`: the webcam on the box, which has real video; any other camera gives single frames. */
  cameras: (HomeDevice & { live?: boolean })[];
  scenes: { id: string; name: string }[];
  sensors: (HomeDevice & { kind: "temperature" | "humidity"; value: number; unit: string | null })[];
  openings: (HomeDevice & { open: boolean })[];
  hazards: (HomeDevice & { on: boolean; label: string })[];
  low_batteries: { id: string; name: string; level: number }[];
  activity: HomeActivity[];
  summary: { temperature: number | null; humidity: number | null; lights_on: number; lights_total: number; open: string[]; unlocked: string[] };
  /** Power sensors (watts) and energy meters (kWh) as Home Assistant reports them. */
  power?: (HomeDevice & { watts: number })[];
  meters?: (HomeDevice & { kwh: number; daily: boolean; last_reset: string | null })[];
  energy?: { watts_now: number | null; main: string | null; top: { id: string; name: string; room: string | null; watts: number }[] };
}
/** GET /api/music: the Spotify player as Home Assistant has it, and the music that starts by itself. */
export interface MusicPlayer {
  id: string;
  available: boolean;
  state: "playing" | "paused" | "idle";
  title: string | null;
  artist: string | null;
  playlist: string | null;
  volume: number | null;
  source: string | null;
  sources: string[];
}
export interface MusicAlarm {
  id: number;
  label: string;
  /** A Spotify link or uri, or "liked" for the liked songs. */
  link: string;
  /** "07:00", New York time. */
  at: string;
  /** 0 is Monday. */
  days: number[];
  volume: number;
  /** null: the speaker on this machine. */
  speaker: string | null;
  minutes: number | null;
  shuffle: boolean;
  fade: boolean;
  enabled: boolean;
  next: string | null;
  last_at: string | null;
  last_result: string | null;
}
export type MusicAlarmDraft = Omit<MusicAlarm, "id" | "next" | "last_at" | "last_result">;
export interface MusicData {
  player: MusicPlayer | null;
  speaker: string;
  alarms: MusicAlarm[];
  stops_at: string | null;
}
export interface MusicPress {
  action: "play" | "pause" | "next" | "previous" | "volume" | "speaker";
  value?: number | string;
}
/** GET /api/smart-home/energy: what the apartment draws now, what it used today, what is on while nobody is home. */
export interface EnergyData {
  watts_now: number | null;
  top: { id: string; name: string; room: string | null; watts: number }[];
  kwh_today: number | null;
  cost_today: number | null;
  rate_per_kwh: number | null;
  days: { day: string; kwh: number | null }[];
  away: boolean;
  lights_on: string[];
  switches_on: string[];
  /** False when Home Assistant reports no power sensor and no meter. */
  measured: boolean;
}
export type HomeKind = "light" | "switch" | "vacuum" | "camera" | "climate" | "sensor" | "lock";
export interface PlannedDevice {
  kind: HomeKind;
  name: string;
  owned: boolean;
  how: string;
  ready: boolean;
}
export interface CameraView {
  name: string;
  /** Left, top and size as fractions of the picture. */
  zoom: [number, number, number];
  camera: string | null;
}
export interface SmartHomeSetup {
  configured: boolean;
  sample: boolean;
  planned: PlannedDevice[];
  views: CameraView[];
  edit: string;
}
export type HomeAction = "on" | "off" | "brightness" | "temperature" | "mode" | "start" | "pause" | "dock" | "locate" | "scene" | "lights_off";
export interface HomePress {
  entity_id: string;
  action: HomeAction;
  value?: number | string;
}

export interface CityHood {
  name: string;
  lit: number;
  blocks: number;
}
/** The blocks walked. The streets themselves come once from /api/city/map and are kept by the browser. */
export interface CityData {
  map: string;
  blocks: number;
  lit_total: number;
  lit_week: number;
  /** day -> the blocks that lit up on it */
  lit: Record<string, number[]>;
  hoods: CityHood[];
  tracker: { token_set: boolean; since: string | null; last_heard: string | null };
}
