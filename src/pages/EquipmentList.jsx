import React, { useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Search, ChevronRight } from "lucide-react";
import { getAssessment } from "@/api/db";
import Breadcrumb from "@/components/Breadcrumb";
import ScanControl from "@/components/ScanControl";
import ExportButton from "@/components/ExportButton";
import { Input } from "@/components/ui/input";
import { useEquipmentList } from "@/hooks/useEquipmentList";
import { ratingSummary } from "@/lib/nameplate/equipmentList";
import { cn } from "@/lib/utils";

const v = (row, k) => row.values[k]?.value || "";

function ReviewCell({ row }) {
  return row.needs_review ? (
    <span className="inline-flex items-start gap-1 text-amber-700" title={row.review_text}>
      <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
      <span className="line-clamp-2">{row.review_text}</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-emerald-700">
      <CheckCircle2 className="h-3.5 w-3.5" /> OK
    </span>
  );
}

export default function EquipmentList() {
  const { assessmentId } = useParams();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const { data: assessment } = useQuery({
    queryKey: ["assessment", assessmentId],
    queryFn: () => getAssessment(assessmentId),
  });
  const { rows, tree, isLoading, error } = useEquipmentList(assessmentId);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows || []).filter((r) => {
      if (filter === "review" && !r.needs_review) return false;
      if (filter === "nophoto" && r.status !== "no_photo") return false;
      if (!q) return true;
      const hay = [r.equipment_name, r.type_name, r.parent_equipment, ...Object.values(r.values).map((x) => x.value), ...Object.values(r.notes || {})]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rows, filter, query]);

  const counts = {
    all: rows?.length || 0,
    review: (rows || []).filter((r) => r.needs_review).length,
    nophoto: (rows || []).filter((r) => r.status === "no_photo").length,
  };
  const link = (r) => `/assessment/${assessmentId}/${r.link}`;

  return (
    <div className="space-y-4">
      <Breadcrumb
        items={[
          { label: "Sites", to: "/" },
          { label: assessment?.name || "…", to: `/assessment/${assessmentId}` },
          { label: "Equipment list" },
        ]}
      />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Equipment list</h1>
          <p className="text-sm text-neutral-500 mt-0.5">
            {assessment?.name}
            {rows ? ` · ${rows.length} item${rows.length === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tree && <ScanControl assessmentId={assessmentId} photos={tree.photos} />}
          {assessment && <ExportButton assessment={assessment} rows={rows} />}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[
          ["all", "All"],
          ["review", "Needs review"],
          ["nophoto", "No nameplate photo"],
        ].map(([id, label]) => (
          <button
            key={id}
            onClick={() => setFilter(id)}
            className={cn(
              "h-8 px-3 rounded-full text-xs font-medium border transition-colors",
              filter === id ? "bg-neutral-900 text-white border-neutral-900" : "bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300"
            )}
          >
            {label} ({counts[id]})
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search equipment, model, notes…" className="pl-8 h-9" />
        </div>
      </div>

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
          Couldn&rsquo;t load the equipment list from Google Drive: {error.message}
        </p>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-xl bg-neutral-100 animate-pulse" />
          ))}
        </div>
      ) : !shown.length ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 py-12 text-center text-sm text-neutral-400">
          {rows?.length ? "Nothing matches this filter." : "No equipment yet. Add equipment and nameplate photos under each equipment type."}
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
                <tr>
                  {["Equipment", "Type", "Manufacturer", "Model #", "Serial #", "Key ratings", "Location", "Conf.", "Review"].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {shown.map((r) => (
                  <tr key={r.key} className="hover:bg-neutral-50 align-top">
                    <td className="px-3 py-2">
                      <Link to={link(r)} className="font-medium text-neutral-900 hover:underline">
                        {r.equipment_name}
                      </Link>
                      {r.parent_equipment && <p className="text-xs text-neutral-400">on {r.parent_equipment}</p>}
                    </td>
                    <td className="px-3 py-2 text-neutral-600 whitespace-nowrap">{r.type_name}</td>
                    <td className="px-3 py-2">{v(r, "manufacturer")}</td>
                    <td className="px-3 py-2 font-mono text-xs">{v(r, "model_number") || v(r, "catalog_number")}</td>
                    <td className="px-3 py-2 font-mono text-xs">{v(r, "serial_number")}</td>
                    <td className="px-3 py-2 text-neutral-700">{ratingSummary(r)}</td>
                    <td className="px-3 py-2 text-neutral-600">{r.notes?.location || ""}</td>
                    <td className="px-3 py-2 text-neutral-600">{r.confidence ? `${r.confidence}%` : ""}</td>
                    <td className="px-3 py-2 text-xs max-w-[16rem]">
                      <ReviewCell row={r} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone cards */}
          <div className="md:hidden space-y-2">
            {shown.map((r) => (
              <Link
                key={r.key}
                to={link(r)}
                className="block rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm hover:border-neutral-300"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-neutral-900 truncate">{r.equipment_name}</p>
                    <p className="text-xs text-neutral-500">
                      {r.type_name}
                      {r.parent_equipment ? ` · on ${r.parent_equipment}` : ""}
                    </p>
                    {(v(r, "manufacturer") || v(r, "model_number")) && (
                      <p className="text-sm text-neutral-700 mt-1 truncate">
                        {[v(r, "manufacturer"), v(r, "model_number")].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    {ratingSummary(r) && <p className="text-xs text-neutral-500 mt-0.5">{ratingSummary(r)}</p>}
                    <div className="text-xs mt-1.5">
                      <ReviewCell row={r} />
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-neutral-300 shrink-0" />
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
