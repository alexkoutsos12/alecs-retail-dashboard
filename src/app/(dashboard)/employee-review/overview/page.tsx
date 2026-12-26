"use client";

import { useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import { isHrOwner } from "@/lib/hr/access";

export default function OverviewPage() {
  const { user, loading } = useAuth();
  const owner = isHrOwner(user?.uid);

  useEffect(() => {
    document.title = "Overview · Employee Review";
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
        Employee Review
      </h1>
      <p className="text-brand-text/50 font-body text-sm mb-6">
        Year-end per-employee overviews — compensation, performance, and
        recognition.
      </p>

      <div className="bg-white border-l-[3px] border-brand-green rounded p-6">
        <p className="font-body text-sm text-brand-text/70 mb-2">
          The foundation is in place. Next steps we&apos;ll build here:
        </p>
        <ul className="font-body text-sm text-brand-text/60 list-disc pl-5 space-y-1">
          <li>Pick an employee and year to edit their year-end record</li>
          <li>Enter compensation, retirement, goals, and your note</li>
          <li>Generate and print the one-page sheet</li>
        </ul>
        <p className="font-body text-sm text-brand-text/50 mt-4">
          Start by building your{" "}
          <a href="/employee-review/roster" className="text-brand-green underline">
            Roster
          </a>
          .
        </p>
      </div>
    </div>
  );
}
