"use client";

import PlannerView from "@/components/planner/PlannerView";
import { WOMENS_NIKE } from "@/lib/planner/profiles";

export default function Page() {
  return <PlannerView profile={WOMENS_NIKE} />;
}
