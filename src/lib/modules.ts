// Module registry — the single source of truth for all modules.
// Adding a new module: add one entry to this array.
// The home page and sidebar update automatically.

import { HR_OWNER_UIDS } from "@/lib/hr/access";

export interface NavItem {
  label: string;
  href: string;
  icon: string; // Lucide icon name — must exist in sidebar's ICON_MAP
}

export interface AppModule {
  id: string;
  name: string;
  description: string;
  firestoreModule: string; // value stored in Firestore reports.module field
  navItems: NavItem[];
  importRoute: string;
  reportRoutes: { label: string; href: string }[];
  /**
   * Owner-only modules (e.g. HR). When set, access is gated PURELY by this
   * list of Firebase Auth uids — admin role does NOT grant access, and an
   * empty list means nobody. Leave undefined for normal role-gated modules.
   */
  ownerUids?: string[];
}

export const appModules: AppModule[] = [
  {
    id: "perk-tracker",
    name: "Perk Tracker",
    description:
      "Outlet sales and employee perk payouts from the RICS Sales Journal.",
    firestoreModule: "perk-tracker",
    navItems: [
      {
        label: "Outlet Sales",
        href: "/perk-tracker/outlet-sales",
        icon: "ShoppingBag",
      },
      {
        label: "Perk Payout",
        href: "/perk-tracker/perk-payout",
        icon: "Gift",
      },
      { label: "Import", href: "/perk-tracker/import", icon: "Upload" },
    ],
    importRoute: "/perk-tracker/import",
    reportRoutes: [
      { label: "Outlet Sales →", href: "/perk-tracker/outlet-sales" },
      { label: "Perk Payout →", href: "/perk-tracker/perk-payout" },
    ],
  },
  {
    id: "team-performance",
    name: "Team Performance",
    description:
      "Salesperson and cashier performance metrics from the RICS Sales Journal.",
    firestoreModule: "team-performance",
    navItems: [
      {
        label: "Salesperson",
        href: "/team-performance/salesperson",
        icon: "Users",
      },
      {
        label: "Cashier",
        href: "/team-performance/cashier",
        icon: "BarChart3",
      },
      { label: "Import", href: "/team-performance/import", icon: "Upload" },
    ],
    importRoute: "/team-performance/import",
    reportRoutes: [
      { label: "Salesperson →", href: "/team-performance/salesperson" },
      { label: "Cashier →", href: "/team-performance/cashier" },
    ],
  },
  {
    id: "shoe-clubs",
    name: "Shoe Clubs",
    description:
      "Captain payment status from the RICS Captains List — who's on pace, behind, or done.",
    firestoreModule: "shoe-clubs",
    navItems: [
      {
        label: "Club Status",
        href: "/shoe-clubs/club-status",
        icon: "Users",
      },
      { label: "Import", href: "/shoe-clubs/import", icon: "Upload" },
    ],
    importRoute: "/shoe-clubs/import",
    reportRoutes: [
      { label: "Club Status →", href: "/shoe-clubs/club-status" },
    ],
  },
  {
    id: "special-orders",
    name: "Special Orders",
    description:
      "Outstanding customer special orders from the RICS Customer List — Special Orders report.",
    firestoreModule: "special-orders",
    navItems: [
      {
        label: "Current Orders",
        href: "/special-orders/current-orders",
        icon: "ClipboardList",
      },
      { label: "Import", href: "/special-orders/import", icon: "Upload" },
    ],
    importRoute: "/special-orders/import",
    reportRoutes: [
      { label: "Current Orders →", href: "/special-orders/current-orders" },
    ],
  },
  {
    id: "senior-discount",
    name: "Senior Discount",
    description:
      "Estimated senior citizen discount dollars from the RICS Sales Journal — perked items and non-10% markdowns excluded.",
    firestoreModule: "senior-discount",
    navItems: [
      {
        label: "Discount Summary",
        href: "/senior-discount/summary",
        icon: "Percent",
      },
      { label: "Import", href: "/senior-discount/import", icon: "Upload" },
    ],
    importRoute: "/senior-discount/import",
    reportRoutes: [
      { label: "Discount Summary →", href: "/senior-discount/summary" },
    ],
  },
  {
    id: "nike-planner",
    name: "Nike Planner",
    description:
      "Kids Nike stock organized by size run and style, with reorder signals — from the RICS Stock Status.",
    firestoreModule: "nike-planner",
    navItems: [
      { label: "Planner", href: "/nike-planner/planner", icon: "Footprints" },
      { label: "Import Stock", href: "/nike-planner/import", icon: "Upload" },
      {
        label: "Import On-Order",
        href: "/nike-planner/import-on-order",
        icon: "Upload",
      },
    ],
    importRoute: "/nike-planner/import",
    reportRoutes: [
      { label: "Planner →", href: "/nike-planner/planner" },
    ],
  },
  {
    id: "mens-nike-planner",
    name: "Men's Nike Planner",
    description:
      "Men's Nike by model family — annual sell-through vs. on hand and on order, with buy-more / cool-off signals, from the RICS Stock Status.",
    firestoreModule: "mens-nike-planner",
    navItems: [
      { label: "Planner", href: "/mens-nike-planner/planner", icon: "Boxes" },
      {
        label: "Import Stock",
        href: "/mens-nike-planner/import",
        icon: "Upload",
      },
      {
        label: "Import On-Order",
        href: "/mens-nike-planner/import-on-order",
        icon: "Upload",
      },
    ],
    importRoute: "/mens-nike-planner/import",
    reportRoutes: [{ label: "Planner →", href: "/mens-nike-planner/planner" }],
  },
  {
    id: "womens-nike-planner",
    name: "Women's Nike Planner",
    description:
      "Women's Nike by model family — annual sell-through vs. on hand and on order, with buy-more / cool-off signals, from the RICS Stock Status.",
    firestoreModule: "womens-nike-planner",
    navItems: [
      { label: "Planner", href: "/womens-nike-planner/planner", icon: "Boxes" },
      {
        label: "Import Stock",
        href: "/womens-nike-planner/import",
        icon: "Upload",
      },
      {
        label: "Import On-Order",
        href: "/womens-nike-planner/import-on-order",
        icon: "Upload",
      },
    ],
    importRoute: "/womens-nike-planner/import",
    reportRoutes: [
      { label: "Planner →", href: "/womens-nike-planner/planner" },
    ],
  },
  {
    id: "mens-hoka-planner",
    name: "Men's Hoka Planner",
    description:
      "Men's Hoka by model version (Clifton 10 vs 11 kept apart) — annual sell-through vs. on hand and on order, with buy-more / cool-off signals, from the RICS Stock Status.",
    firestoreModule: "mens-hoka-planner",
    navItems: [
      { label: "Planner", href: "/mens-hoka-planner/planner", icon: "Boxes" },
      {
        label: "Import Stock",
        href: "/mens-hoka-planner/import",
        icon: "Upload",
      },
      {
        label: "Import On-Order",
        href: "/mens-hoka-planner/import-on-order",
        icon: "Upload",
      },
    ],
    importRoute: "/mens-hoka-planner/import",
    reportRoutes: [{ label: "Planner →", href: "/mens-hoka-planner/planner" }],
  },
  {
    id: "womens-hoka-planner",
    name: "Women's Hoka Planner",
    description:
      "Women's Hoka by model version (Clifton 10 vs 11 kept apart) — annual sell-through vs. on hand and on order, with buy-more / cool-off signals, from the RICS Stock Status.",
    firestoreModule: "womens-hoka-planner",
    navItems: [
      { label: "Planner", href: "/womens-hoka-planner/planner", icon: "Boxes" },
      {
        label: "Import Stock",
        href: "/womens-hoka-planner/import",
        icon: "Upload",
      },
      {
        label: "Import On-Order",
        href: "/womens-hoka-planner/import-on-order",
        icon: "Upload",
      },
    ],
    importRoute: "/womens-hoka-planner/import",
    reportRoutes: [
      { label: "Planner →", href: "/womens-hoka-planner/planner" },
    ],
  },
  {
    id: "perk-inventory",
    name: "Perk Inventory",
    description:
      "Current payable perk SKUs organized by gender and category — printable staff reference.",
    firestoreModule: "perk-inventory",
    navItems: [
      {
        label: "Active Incentives",
        href: "/perk-inventory/active-incentives",
        icon: "Tag",
      },
      { label: "Import", href: "/perk-inventory/import", icon: "Upload" },
    ],
    importRoute: "/perk-inventory/import",
    reportRoutes: [
      {
        label: "Active Incentives →",
        href: "/perk-inventory/active-incentives",
      },
    ],
  },
  {
    // Owner-only HR module — gated purely by uid (see ownerUids). Admin role
    // does NOT grant access. Data lives in hrEmployees / hrYearEnd, locked by
    // firestore.rules to the same uids.
    id: "employee-review",
    name: "Employee Review",
    description:
      "Year-end per-employee overview — compensation, performance, and recognition.",
    firestoreModule: "employee-review",
    ownerUids: HR_OWNER_UIDS,
    navItems: [
      {
        label: "Overview",
        href: "/employee-review/overview",
        icon: "Award",
      },
      { label: "Team", href: "/employee-review/team", icon: "BarChart3" },
      { label: "Roster", href: "/employee-review/roster", icon: "Users" },
      {
        label: "Import Sales",
        href: "/employee-review/import",
        icon: "Upload",
      },
    ],
    importRoute: "/employee-review/import",
    reportRoutes: [
      { label: "Overview →", href: "/employee-review/overview" },
    ],
  },
];
