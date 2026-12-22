"use client";

import PlannerView from "@/components/planner/PlannerView";
import { MENS_NIKE } from "@/lib/planner/profiles";

export default function Page() {
  return <PlannerView profile={MENS_NIKE} />;
}
