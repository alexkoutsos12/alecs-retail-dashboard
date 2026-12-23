"use client";

import {
  useState,
  useRef,
  useCallback,
  useEffect,
  DragEvent,
  ChangeEvent,
} from "react";
import Link from "next/link";
import {
  Upload,
  CheckCircle,
  AlertCircle,
  Trash2,
  FileText,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { canDeleteReport } from "@/lib/permissions";
import { db, storage } from "@/lib/firebase";
import {
  collection,
  query,
  where,
  orderBy,
  getDocs,
  doc,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from "firebase/firestore";
import toast from "react-hot-toast";
import {
  ref as storageRef,
  uploadBytes,
  deleteObject,
} from "firebase/storage";
import { parseStockStatus } from "@/lib/planner/parseStock";
import type { PlannerSku, PlannerProfile } from "@/lib/planner/types";

type ImportState = "idle" | "parsing" | "uploading" | "success" | "error";

interface SuccessData {
  filename: string;
  families: number;
  colorways: number;
  sold: number;
  onHand: number;
  onOrder: number;
  buy: number;
  cool: number;
  dead: number;
}

interface ReportDoc {
  id: string;
  filename: string;
  families: number;
  colorways: number;
  totalSold: number;
  totalOnHand: number;
  totalOnOrder: number;
  uploadedByName: string;
  uploadedAt: { toDate: () => Date } | null;
  storagePath: string;
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-3 text-sm font-body py-1 border-b border-brand-cream last:border-0">
      <span className="text-brand-text/50 w-56 shrink-0">{label}</span>
      <span className="text-brand-text">{value}</span>
    </div>
  );
}

export default function StockImport({
  profile,
}: {
  profile: PlannerProfile;
}) {
  const MODULE = profile.firestoreModule;
  const { user, userData } = useAuth();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [importState, setImportState] = useState<ImportState>("idle");
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [errorMessage, setErrorMessage] = useState("");
  const [success, setSuccess] = useState<SuccessData | null>(null);

  const [current, setCurrent] = useState<ReportDoc | null>(null);
  const [loadingCurrent, setLoadingCurrent] = useState(true);
  const [deleteDialog, setDeleteDialog] = useState(false);

  const fetchCurrent = useCallback(async () => {
    setLoadingCurrent(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, "reports"),
          where("module", "==", MODULE),
          orderBy("uploadedAt", "desc")
        )
      );
      const stock = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as ReportDoc & { kind?: string }))
        .filter((r) => (r as { kind?: string }).kind !== "on-order");
      setCurrent(stock[0] ?? null);
    } catch (err) {
      console.error("fetchCurrent error:", err);
    } finally {
      setLoadingCurrent(false);
    }
  }, [MODULE]);

  useEffect(() => {
    fetchCurrent();
  }, [fetchCurrent]);
  useEffect(() => {
    document.title = `Import · ${profile.name} Planner`;
  }, [profile.name]);

  const handleFile = (f: File) => {
    if (!f.name.toLowerCase().endsWith(".csv")) return;
    setSelectedFile(f);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  };
  const onInput = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) handleFile(f);
  };
  const reset = () => {
    setImportState("idle");
    setSelectedFile(null);
    setSuccess(null);
    setErrorMessage("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDelete = async () => {
    if (!current) return;
    try {
      try {
        await deleteObject(storageRef(storage, current.storagePath));
      } catch {
        // may not exist
      }
      await deleteDoc(doc(db, "reports", current.id));
      setDeleteDialog(false);
      toast.success("Import deleted.");
      fetchCurrent();
    } catch {
      toast.error("Failed to delete import.");
    }
  };

  const handleImport = async () => {
    if (!selectedFile || !user) return;
    setImportState("parsing");
    setProgress({ current: 0, total: 0 });
    try {
      const buffer = await selectedFile.arrayBuffer();
      const docRef = doc(collection(db, "reports"));
      const skus: PlannerSku[] = await parseStockStatus(
        buffer,
        profile,
        (c, t) => setProgress({ current: c, total: t })
      );
      if (skus.length === 0) {
        throw new Error(
          "No styles found. Make sure this is a RICS Stock Status CSV export (with size rows)."
        );
      }

      const families = new Set(skus.map((s) => s.styleFamily)).size;
      const sold = skus.reduce((a, s) => a + s.sold, 0);
      const onHand = skus.reduce((a, s) => a + s.onHand, 0);
      const onOrder = skus.reduce((a, s) => a + s.onOrder, 0);
      const buy = skus.filter((s) => s.signal === "buy").length;
      const cool = skus.filter((s) => s.signal === "cool").length;
      const dead = skus.filter((s) => s.signal === "dead").length;

      setImportState("uploading");

      // Replace the previous STOCK import — the planner shows the latest
      // snapshot. The on-order import is a separate report and is kept.
      const prev = await getDocs(
        query(collection(db, "reports"), where("module", "==", MODULE))
      );
      for (const d of prev.docs) {
        if (d.data().kind === "on-order") continue;
        const sp = d.data().storagePath as string | undefined;
        if (sp) {
          try {
            await deleteObject(storageRef(storage, sp));
          } catch {
            // may not exist
          }
        }
        try {
          await deleteDoc(doc(db, "reports", d.id));
        } catch {
          // best effort
        }
      }

      const storagePath = `reports/${docRef.id}/${profile.storageName}`;
      await uploadBytes(
        storageRef(storage, storagePath),
        new Blob([JSON.stringify(skus)], { type: "application/json" })
      );
      await setDoc(docRef, {
        module: MODULE,
        kind: "stock",
        filename: selectedFile.name,
        families,
        colorways: skus.length,
        totalSold: sold,
        totalOnHand: onHand,
        totalOnOrder: onOrder,
        buyCount: buy,
        coolCount: cool,
        deadCount: dead,
        uploadedBy: user.uid,
        uploadedByName: user.displayName || user.email || "Unknown",
        uploadedAt: serverTimestamp(),
        storagePath,
      });

      setSuccess({
        filename: selectedFile.name,
        families,
        colorways: skus.length,
        sold,
        onHand,
        onOrder,
        buy,
        cool,
        dead,
      });
      setImportState("success");
      toast.success(`${profile.name} stock imported.`);
      fetchCurrent();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
      setImportState("error");
    }
  };

  return (
    <div>
      <h1 className="font-heading text-brand-green text-2xl font-bold mb-1">
        Import — {profile.name} Planner
      </h1>
      <p className="text-brand-text/50 font-body text-sm mb-6">
        Upload a RICS Stock Status export (.csv) for {profile.name}. Sold, on
        hand and on order all come from this one report.
      </p>

      {/* How to run the report */}
      <div className="bg-brand-cream/40 border border-brand-cream-dark rounded p-5 mb-6">
        <div className="flex items-center gap-2 mb-3">
          <FileText className="w-4 h-4 text-brand-green shrink-0" />
          <h2 className="font-heading text-brand-green text-sm font-bold">
            How to run this report in RICS
          </h2>
        </div>
        <ol className="list-decimal pl-5 space-y-1.5 font-body text-sm text-brand-text/80">
          <li>
            Open the <strong>Stock Status</strong> report.
          </li>
          <li>
            Change the format to <strong>CSV</strong>.
          </li>
          <li>
            Under <strong>Report Criteria</strong>, select <strong>NIKE</strong>{" "}
            as the supplier, and under <strong>By Class</strong> select the
            shoe classes for this planner.
          </li>
          <li>Include or omit outlet stock — your choice.</li>
          <li>
            Under <strong>Printing Options</strong>, select{" "}
            <strong>On Hand</strong>, <strong>On Order</strong>,{" "}
            <strong>Costs</strong>, and <strong>Age</strong>.
          </li>
          <li>
            Include <strong>Sell-Through</strong> for the{" "}
            <strong>full year</strong> — that becomes the annual demand the
            planner buys against.
          </li>
        </ol>
      </div>

      {deleteDialog && current && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 max-w-sm w-full shadow-xl">
            <h2 className="font-heading text-brand-green text-lg font-bold mb-2">
              Delete Import
            </h2>
            <p className="font-body text-sm text-brand-text/70 mb-5">
              Delete <strong>{current.filename}</strong>?
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setDeleteDialog(false)}
                className="px-4 py-2 rounded font-body text-sm text-brand-text/70 border border-brand-cream-dark hover:bg-brand-cream"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                className="px-4 py-2 rounded font-body text-sm bg-red-600 text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {importState === "idle" && (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 mb-6">
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDragging(false);
            }}
            onDrop={onDrop}
            className={`border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-colors ${
              isDragging
                ? "border-brand-green bg-brand-green/5"
                : "border-brand-cream-dark hover:border-brand-green/40"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              onChange={onInput}
              className="hidden"
            />
            <Upload
              className={`w-8 h-8 mx-auto mb-3 ${
                isDragging ? "text-brand-green" : "text-brand-cream-dark"
              }`}
            />
            {selectedFile ? (
              <p className="font-body text-sm text-brand-text">
                <span className="font-semibold break-all">
                  {selectedFile.name}
                </span>
                <span className="text-brand-text/40 text-xs mt-1 block">
                  Click to change file
                </span>
              </p>
            ) : (
              <p className="font-body text-sm text-brand-text/50">
                Drag &amp; drop the Stock Status (.csv) here, or click to browse
              </p>
            )}
          </div>
          <div className="mt-4 flex justify-end">
            <button
              onClick={handleImport}
              disabled={!selectedFile}
              className="bg-brand-green text-brand-cream font-body text-sm px-5 py-2 rounded hover:bg-brand-green-mid transition-colors disabled:opacity-40"
            >
              Import Report
            </button>
          </div>
        </div>
      )}

      {importState === "parsing" && (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 mb-6">
          <p className="font-body text-sm text-brand-text/70 mb-3">
            Parsing… row {progress.current} of {progress.total}
          </p>
          <div className="w-full bg-brand-cream-dark rounded-full h-2">
            <div
              className="bg-brand-green h-2 rounded-full transition-all"
              style={{
                width:
                  progress.total > 0
                    ? `${Math.min(
                        100,
                        Math.round((progress.current / progress.total) * 100)
                      )}%`
                    : "2%",
              }}
            />
          </div>
        </div>
      )}

      {importState === "uploading" && (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 mb-6">
          <p className="font-body text-sm text-brand-text/70 mb-3">
            Saving to cloud…
          </p>
          <div className="w-full bg-brand-cream-dark rounded-full h-2 overflow-hidden">
            <div className="bg-brand-green h-2 rounded-full w-2/3 animate-pulse" />
          </div>
        </div>
      )}

      {importState === "success" && success && (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 mb-6">
          <div className="flex items-center gap-2 mb-4">
            <CheckCircle className="w-5 h-5 text-brand-green shrink-0" />
            <h2 className="font-heading text-brand-green text-lg font-bold">
              Import Successful
            </h2>
          </div>
          <div className="mb-5">
            <SummaryRow label="File" value={success.filename} />
            <SummaryRow
              label="Model families"
              value={success.families.toLocaleString()}
            />
            <SummaryRow
              label="Colorways (SKUs)"
              value={success.colorways.toLocaleString()}
            />
            <SummaryRow
              label="Units sold (year)"
              value={success.sold.toLocaleString()}
            />
            <SummaryRow
              label="On hand / On order"
              value={`${success.onHand.toLocaleString()} / ${success.onOrder.toLocaleString()}`}
            />
            <SummaryRow
              label="Buy / Cool / Dead"
              value={`${success.buy} buy more · ${success.cool} cool off · ${success.dead} dead stock`}
            />
          </div>
          <div className="flex gap-3 items-center">
            <Link
              href={`${profile.basePath}/planner`}
              className="bg-brand-green text-brand-cream font-body text-sm px-4 py-2 rounded hover:bg-brand-green-mid"
            >
              Open Planner →
            </Link>
            <button
              onClick={reset}
              className="ml-auto font-body text-sm text-brand-text/40 hover:text-brand-text/70"
            >
              Import Another
            </button>
          </div>
        </div>
      )}

      {importState === "error" && (
        <div className="bg-red-50 border-l-[3px] border-red-500 rounded p-6 mb-6">
          <div className="flex items-center gap-2 mb-2">
            <AlertCircle className="w-5 h-5 text-red-500 shrink-0" />
            <h2 className="font-heading text-red-700 text-lg font-bold">
              Import Failed
            </h2>
          </div>
          <p className="font-body text-sm text-red-600 mb-4">{errorMessage}</p>
          <button
            onClick={reset}
            className="bg-red-600 text-white font-body text-sm px-4 py-2 rounded hover:bg-red-700"
          >
            Try Again
          </button>
        </div>
      )}

      <div>
        <h2 className="font-heading text-brand-green text-lg font-bold mb-3">
          Current Import
        </h2>
        {loadingCurrent ? (
          <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center text-brand-text/40 font-body text-sm">
            Loading…
          </div>
        ) : !current ? (
          <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center text-brand-text/40 font-body text-sm">
            No stock imported yet.
          </div>
        ) : (
          <div className="bg-white border-l-[3px] border-brand-green rounded overflow-hidden overflow-x-auto">
            <table className="w-full text-sm font-body min-w-[640px]">
              <thead>
                <tr className="border-b border-brand-cream-dark text-left text-brand-text/50">
                  <th className="px-4 py-2 font-normal">Filename</th>
                  <th className="px-4 py-2 font-normal">Families</th>
                  <th className="px-4 py-2 font-normal">Colorways</th>
                  <th className="px-4 py-2 font-normal">Sold</th>
                  <th className="px-4 py-2 font-normal">On Hand</th>
                  <th className="px-4 py-2 font-normal">Uploaded</th>
                  <th className="px-4 py-2 font-normal w-8"></th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="px-4 py-2 max-w-[180px] truncate">
                    {current.filename}
                  </td>
                  <td className="px-4 py-2">{current.families}</td>
                  <td className="px-4 py-2">{current.colorways}</td>
                  <td className="px-4 py-2">{current.totalSold}</td>
                  <td className="px-4 py-2">{current.totalOnHand}</td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {current.uploadedAt
                      ? current.uploadedAt.toDate().toLocaleDateString()
                      : "—"}
                  </td>
                  <td className="px-4 py-2">
                    {canDeleteReport(userData, MODULE) && (
                      <button
                        onClick={() => setDeleteDialog(true)}
                        className="text-brand-text/30 hover:text-red-500"
                        title="Delete import"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
