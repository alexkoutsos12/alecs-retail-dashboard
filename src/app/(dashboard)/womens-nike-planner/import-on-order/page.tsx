"use client";

import OnOrderImport from "@/components/planner/OnOrderImport";
import { WOMENS_NIKE } from "@/lib/planner/profiles";

export default function Page() {
  return <OnOrderImport profile={WOMENS_NIKE} />;
}
