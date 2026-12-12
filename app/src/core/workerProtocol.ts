import type { DashboardOptions, DashboardState } from "@shared/dashboard";

/** What the main process tells the dashboard's thread. */
export type ToDashboard = { type: "options"; options: DashboardOptions };

/** What the dashboard's thread posts back. */
export type FromDashboard = { type: "state"; state: DashboardState };
