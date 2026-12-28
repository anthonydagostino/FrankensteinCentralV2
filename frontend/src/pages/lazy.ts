import { lazy } from "react";

// Each page is its own download, shared by both interfaces, so the login page and the kiosk never fetch the charts,
// chat or settings code. Import pages from here, not from their files, or they end up back in the first download.
export const BenefitsPage = lazy(() => import("./Benefits").then((m) => ({ default: m.BenefitsPage })));
export const CharacterPage = lazy(() => import("./Character").then((m) => ({ default: m.CharacterPage })));
export const WeeklyPage = lazy(() => import("./Weekly").then((m) => ({ default: m.WeeklyPage })));
export const ChatPage = lazy(() => import("./Chat").then((m) => ({ default: m.ChatPage })));
export const Dashboard = lazy(() => import("./Dashboard").then((m) => ({ default: m.Dashboard })));
export const GlancePage = lazy(() => import("./Glance").then((m) => ({ default: m.GlancePage })));
export const FitnessPage = lazy(() => import("./Fitness").then((m) => ({ default: m.FitnessPage })));
export const ModesPage = lazy(() => import("./Modes").then((m) => ({ default: m.ModesPage })));
export const TasksPage = lazy(() => import("./Tasks").then((m) => ({ default: m.TasksPage })));
export const SmartHomePage = lazy(() => import("./SmartHome").then((m) => ({ default: m.SmartHomePage })));
export const CityPage = lazy(() => import("./City").then((m) => ({ default: m.CityPage })));
export const SettingsPage = lazy(() => import("./Settings").then((m) => ({ default: m.SettingsPage })));
