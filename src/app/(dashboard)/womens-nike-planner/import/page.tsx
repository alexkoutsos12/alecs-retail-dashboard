"use client";

import StockImport from "@/components/planner/StockImport";
import { WOMENS_NIKE } from "@/lib/planner/profiles";

export default function Page() {
  return <StockImport profile={WOMENS_NIKE} />;
}
