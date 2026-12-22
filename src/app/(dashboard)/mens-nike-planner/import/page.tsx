"use client";

import StockImport from "@/components/planner/StockImport";
import { MENS_NIKE } from "@/lib/planner/profiles";

export default function Page() {
  return <StockImport profile={MENS_NIKE} />;
}
