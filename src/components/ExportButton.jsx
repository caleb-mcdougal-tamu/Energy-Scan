import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Loader2, ChevronDown, FileSpreadsheet, FileText, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/use-toast";
import { saveExport, exportStamp } from "@/api/db";
import { buildWorkbook, buildCsv } from "@/lib/nameplate/exportList";
import { ENGINE_LABEL } from "@/lib/nameplate/equipmentList";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

const safe = (s) => String(s || "Site").replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "_") || "Site";

/** Exports the equipment list as Excel or CSV: downloads it and saves a copy to the site's Exports folder in Drive. */
export default function ExportButton({ assessment, rows }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(null);

  const run = async (kind) => {
    if (!rows?.length) {
      toast({ title: "Nothing to export yet", description: "Add equipment or nameplate photos first." });
      return;
    }
    setBusy(kind);
    try {
      const engines = [...new Set(rows.flatMap((r) => [...r.engines]))].map((e) => ENGINE_LABEL[e] || e);
      const meta = {
        Site: assessment.name,
        Location: assessment.site_location || "",
        "Survey Date": assessment.assessment_date || "",
        "Exported At": new Date().toLocaleString(),
        "Read By": engines.join(", "),
      };
      const base = `${safe(assessment.name)}_equipment-list_${exportStamp()}`;
      const file =
        kind === "xlsx"
          ? { blob: await buildWorkbook(rows, meta), filename: `${base}.xlsx`, mimeType: XLSX_MIME }
          : { blob: new Blob([buildCsv(rows, meta)], { type: "text/csv;charset=utf-8" }), filename: `${base}.csv`, mimeType: "text/csv" };
      download(file.blob, file.filename);
      try {
        await saveExport(assessment, file.blob, {
          filename: file.filename,
          mimeType: file.mimeType,
          latestKey: kind === "xlsx" ? "list_file_id" : undefined,
        });
        qc.invalidateQueries({ queryKey: ["assessment", assessment.id] });
        toast({ title: "Equipment list exported", description: `Downloaded and saved to the site's Exports folder in Drive.` });
      } catch (e) {
        toast({ title: "Downloaded, but not saved to Drive", description: e.message, variant: "destructive" });
      }
    } catch (e) {
      toast({ title: "Export failed", description: e.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="rounded-full" disabled={!!busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          Export <ChevronDown className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => run("xlsx")}>
          <FileSpreadsheet className="h-4 w-4" /> Excel workbook (.xlsx)
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => run("csv")}>
          <FileText className="h-4 w-4" /> CSV file
        </DropdownMenuItem>
        {assessment.list_file_url && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <a href={assessment.list_file_url} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" /> Last Excel export in Drive
              </a>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
