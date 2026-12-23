"use client";

import OnOrderImport from "@/components/planner/OnOrderImport";
import { WOMENS_HOKA } from "@/lib/planner/profiles";

export default function Page() {
  return <OnOrderImport profile={WOMENS_HOKA} />;
}
