"use client";

import OnOrderImport from "@/components/planner/OnOrderImport";
import { MENS_NIKE } from "@/lib/planner/profiles";

export default function Page() {
  return <OnOrderImport profile={MENS_NIKE} />;
}
