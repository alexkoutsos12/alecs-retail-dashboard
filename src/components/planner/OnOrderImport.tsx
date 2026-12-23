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
import { parsePurchaseOrders } from "@/lib/planner/parsePurchaseOrders";
import type { PlannerProfile, OnOrderSku } from "@/lib/planner/types";

const KIND = "on-order";

interface SuccessData {
  filename: string;
  skus: number;
  pos: number;
  units: number;
}
interface ReportDoc {
  id: string;
  filename: string;
  totalSkus: number;
  poCount: number;
  totalOnOrder: number;
  uploadedByName: string;
  uploadedAt: { toDate: () => Date } | null;
  storagePath: string;
  kind?: string;
}

export default function OnOrderImport({
  profile,
}: {
  profile: PlannerProfile;
}) {
  const MODULE = profile.firestoreModule;
  const { user, userData } = useAuth();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [importState, setImportState] = useState<
    "idle" | "parsing" | "success" | "error"
  >("idle");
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
      const onOrder = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as ReportDoc))
        .filter((r) => r.kind === KIND);
      setCurrent(onOrder[0] ?? null);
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
    document.title = `Import On-Order · ${profile.name} Planner`;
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
      toast.success("On-order import deleted.");
      fetchCurrent();
    } catch {
      toast.error("Failed to delete import.");
    }
  };

  const handleImport = async () => {
    if (!selectedFile || !user) return;
    setImportState("parsing");
    try {
      const buffer = await selectedFile.arrayBuffer();
      const docRef = doc(collection(db, "reports"));
      const skus: OnOrderSku[] = await parsePurchaseOrders(buffer, profile);
      if (skus.length === 0) {
        throw new Error(
          "No open purchase orders found. Make sure this is a RICS Purchase Orders CSV export."
        );
      }
      const poSet = new Set<string>();
      for (const k of skus) for (const p of k.pos) poSet.add(p.poNumber);
      const units = skus.reduce((a, k) => a + k.onOrder, 0);

      // Replace any previous on-order import for this module.
      const prev = await getDocs(
        query(collection(db, "reports"), where("module", "==", MODULE))
      );
      for (const d of prev.docs) {
        if (d.data().kind !== KIND) continue;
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

      const storagePath = `reports/${docRef.id}/on-order.json`;
      await uploadBytes(
        storageRef(storage, storagePath),
        new Blob([JSON.stringify(skus)], { type: "application/json" })
      );
      await setDoc(docRef, {
        module: MODULE,
        kind: KIND,
        filename: selectedFile.name,
        totalSkus: skus.length,
        poCount: poSet.size,
        totalOnOrder: units,
        uploadedBy: user.uid,
        uploadedByName: user.displayName || user.email || "Unknown",
        uploadedAt: serverTimestamp(),
        storagePath,
      });

      setSuccess({
        filename: selectedFile.name,
        skus: skus.length,
        pos: poSet.size,
        units,
      });
      setImportState("success");
      toast.success("On-order imported.");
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
        Import On-Order — {profile.name} Planner
      </h1>
      <p className="text-brand-text/50 font-body text-sm mb-6">
        Upload a RICS Purchase Orders export (.csv). It merges into the planner
        by SKU to show what&apos;s coming in and when.
      </p>

      <div className="bg-brand-cream/40 border border-brand-cream-dark rounded p-5 mb-6">
        <div className="flex items-center gap-2 mb-3">
          <FileText className="w-4 h-4 text-brand-green shrink-0" />
          <h2 className="font-heading text-brand-green text-sm font-bold">
            How to run this report in RICS
          </h2>
        </div>
        <ol className="list-decimal pl-5 space-y-1.5 font-body text-sm text-brand-text/80">
          <li>
            Open the <strong>Purchase Orders</strong> report.
          </li>
          <li>
            Change the format to <strong>CSV</strong>.
          </li>
          <li>
            Choose <strong>On Order at Once</strong> and{" "}
            <strong>On Order Future</strong>.
          </li>
          <li>
            Select the same supplier and shoe classes you use for this
            planner&apos;s stock import.
          </li>
          <li>
            Select <strong>Open POs only</strong>.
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
                Drag &amp; drop the Purchase Orders (.csv) here, or click to
                browse
              </p>
            )}
          </div>
          <div className="mt-4 flex justify-end">
            <button
              onClick={handleImport}
              disabled={!selectedFile}
              className="bg-brand-green text-brand-cream font-body text-sm px-5 py-2 rounded hover:bg-brand-green-mid transition-colors disabled:opacity-40"
            >
              Import
            </button>
          </div>
        </div>
      )}

      {importState === "parsing" && (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 mb-6">
          <p className="font-body text-sm text-brand-text/70">
            Parsing &amp; saving…
          </p>
        </div>
      )}

      {importState === "success" && success && (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 mb-6">
          <div className="flex items-center gap-2 mb-3">
            <CheckCircle className="w-5 h-5 text-brand-green shrink-0" />
            <h2 className="font-heading text-brand-green text-lg font-bold">
              On-Order Imported
            </h2>
          </div>
          <p className="font-body text-sm text-brand-text/70 mb-4">
            {success.skus} SKUs · {success.units.toLocaleString()} pairs on order
            · {success.pos} purchase orders.
          </p>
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
          Current On-Order Import
        </h2>
        {loadingCurrent ? (
          <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center text-brand-text/40 font-body text-sm">
            Loading…
          </div>
        ) : !current ? (
          <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center text-brand-text/40 font-body text-sm">
            No on-order imported yet.
          </div>
        ) : (
          <div className="bg-white border-l-[3px] border-brand-green rounded overflow-hidden overflow-x-auto">
            <table className="w-full text-sm font-body min-w-[560px]">
              <thead>
                <tr className="border-b border-brand-cream-dark text-left text-brand-text/50">
                  <th className="px-4 py-2 font-normal">Filename</th>
                  <th className="px-4 py-2 font-normal">SKUs</th>
                  <th className="px-4 py-2 font-normal">POs</th>
                  <th className="px-4 py-2 font-normal">Pairs</th>
                  <th className="px-4 py-2 font-normal">Uploaded</th>
                  <th className="px-4 py-2 font-normal w-8"></th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="px-4 py-2 max-w-[180px] truncate">
                    {current.filename}
                  </td>
                  <td className="px-4 py-2">{current.totalSkus}</td>
                  <td className="px-4 py-2">{current.poCount}</td>
                  <td className="px-4 py-2">{current.totalOnOrder}</td>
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
