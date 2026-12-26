"use client";

import { useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import { isHrOwner } from "@/lib/hr/access";

export default function ImportSalesPage() {
  const { user, loading } = useAuth();
  const owner = isHrOwner(user?.uid);

  useEffect(() => {
    document.title = "Import Sales · Employee Review";
  }, []);

  if (loading) {
    return <p className="text-brand-text/50 font-body">Loading…</p>;
  }
  if (!owner) {
    return (
      <div className="bg-white border-l-[3px] border-red-500 rounded p-6 max-w-lg">
        <h1 className="font-heading text-lg font-bold text-brand-green mb-1">
          Access denied
        </h1>
        <p className="font-body text-sm text-brand-text/60">
          This area is restricted to the store owners.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <h1 className="font-heading text-brand-green text-2xl font-bold mb-1">
        Import Sales
      </h1>
      <p className="text-brand-text/50 font-body text-sm mb-6">
        A yearly RICS Sales Journal feeds each person&apos;s Selling metrics —
        units sold, cashiering tickets, returns, biggest sale, standout month.
      </p>

      <div className="bg-white border-l-[3px] border-brand-green rounded p-6">
        <p className="font-body text-sm text-brand-text/60">
          Coming next: upload the annual Sales Journal, match salespeople to the
          roster, and aggregate per-employee totals for the year (only the
          aggregates are stored, never the raw journal).
        </p>
      </div>
    </div>
  );
}
