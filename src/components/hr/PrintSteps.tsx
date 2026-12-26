/** What to set in Chrome's print window. Never printed itself. */
export default function PrintSteps({ everyone }: { everyone?: boolean }) {
  return (
    <div className="print:hidden bg-white border border-brand-cream-dark rounded-lg p-4 mb-5 font-body text-sm text-brand-text/70">
      <p className="font-semibold text-brand-text mb-2">Before you print</p>
      <ol className="list-decimal pl-5 space-y-1">
        <li>
          Click Print, then open <b>More settings</b> in the print window.
        </li>
        <li>
          Turn off <b>Headers and footers</b>, so the web address and date
          don&apos;t show on the pages.
        </li>
        {everyone && (
          <li>
            Turn off <b>Print on both sides</b>. Otherwise one person&apos;s pay
            can end up on the back of someone else&apos;s sheet.
          </li>
        )}
        {everyone && (
          <li>Print one person first to check the colors, then the rest.</li>
        )}
        <li>
          To keep a copy, print again with <b>Save as PDF</b> as the
          destination. It shows pay, so store it somewhere private.
        </li>
      </ol>
    </div>
  );
}
