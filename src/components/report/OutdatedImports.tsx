import Link from "next/link";
import { PERFORMANCE_PARSER_VERSION } from "@/lib/parsers/parseSalesJournalPerformance";
import type { ReportMeta } from "./ImportSelector";

/** Names the loaded Team Performance imports that predate the current parser. */
export default function OutdatedImports({ reports }: { reports: ReportMeta[] }) {
  const old = reports.filter(
    (r) => (r.parserVersion ?? 1) < PERFORMANCE_PARSER_VERSION
  );
  if (old.length === 0) return null;
  return (
    <div className="bg-white border-l-[3px] border-amber-500 rounded p-4 mb-5 font-body text-sm text-brand-text/70">
      These numbers still include voided tickets and count multi-pair lines as
      one pair, because of older imports:{" "}
      <span className="text-brand-text">
        {old.map((r) => r.filename).join(", ")}
      </span>
      .{" "}
      <Link
        href="/team-performance/import"
        className="text-brand-green underline"
      >
        Re-import them
      </Link>{" "}
      to correct this.
    </div>
  );
}
