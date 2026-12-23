"use client";

import StockImport from "@/components/planner/StockImport";
import { MENS_HOKA } from "@/lib/planner/profiles";

export default function Page() {
  return <StockImport profile={MENS_HOKA} />;
}
