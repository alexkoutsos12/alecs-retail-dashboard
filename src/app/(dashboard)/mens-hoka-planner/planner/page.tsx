"use client";

import PlannerView from "@/components/planner/PlannerView";
import { MENS_HOKA } from "@/lib/planner/profiles";

export default function Page() {
  return <PlannerView profile={MENS_HOKA} />;
}
