import React, { useEffect, useRef, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ChevronRight, Layers, Images, Trash2, Pencil, MoreHorizontal, ExternalLink, ListChecks } from "lucide-react";
import { getAssessment, listTypes, updateType, deleteType } from "@/api/db";
import { Button } from "@/components/ui/button";
import Breadcrumb from "@/components/Breadcrumb";
import NewEquipmentTypeDialog from "@/components/NewEquipmentTypeDialog";
import ScanControl from "@/components/ScanControl";
import ExportButton from "@/components/ExportButton";
import { useEquipmentList } from "@/hooks/useEquipmentList";
import RenameDialog from "@/components/RenameDialog";
import DeleteAssessmentDialog from "@/components/DeleteAssessmentDialog";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/use-toast";
import { ensureStandardStructure, needsStructure } from "@/lib/ensureStandardStructure";
import { sortEquipmentTypes } from "@/lib/sortOrder";

export default function AssessmentDetail() {
  const { assessmentId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const handleRenameType = async (newName) => {
    if (!renameTarget) return;
    await updateType(renameTarget.id, { name: newName });
    qc.invalidateQueries({ queryKey: ["equipmentTypes", assessmentId] });
    setRenameTarget(null);
  };

  const handleDeleteType = async (t) => {
    if (!window.confirm(`Delete "${t.name}" and all its photos? The folder moves to Google Drive trash.`)) return;
    try {
      await deleteType(t.id);
    } catch (e) {
      toast({ title: "Couldn't delete", description: e.message, variant: "destructive" });
    }
    qc.invalidateQueries({ queryKey: ["equipmentTypes", assessmentId] });
    qc.invalidateQueries({ queryKey: ["photos", assessmentId] });
  };

  const { data: assessment } = useQuery({
    queryKey: ["assessment", assessmentId],
    queryFn: () => getAssessment(assessmentId)
  });

  const ensuredRef = useRef({});
  useEffect(() => {
    if (!needsStructure(assessment)) return;
    if (ensuredRef.current[assessment.id]) return;
    ensuredRef.current[assessment.id] = true;
    ensureStandardStructure(assessment.id).then((changed) => {
      if (changed) qc.invalidateQueries({ queryKey: ["equipmentTypes", assessmentId] });
      qc.invalidateQueries({ queryKey: ["assessment", assessmentId] });
    });
  }, [assessment?.id]);
  const { data: types, isLoading } = useQuery({
    queryKey: ["equipmentTypes", assessmentId],
    queryFn: () => listTypes(assessmentId)
  });
  const { rows, tree } = useEquipmentList(assessmentId);
  const photos = tree?.photos;

  const countFor = (typeId) =>
  (photos || []).filter((p) => p.equipment_type_id === typeId).length;
  const rowsFor = (typeId) => (rows || []).filter((r) => r.type_id === typeId);
  const reviewCount = (rows || []).filter((r) => r.needs_review).length;

  return (
    <div className="space-y-4">
      <Breadcrumb
        items={[
        { label: "Sites", to: "/" },
        { label: assessment?.name || "…" }]
        } />
      

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 truncate">
            {assessment?.name || "…"}
          </h1>
          {assessment?.site_location &&
          <p className="text-sm text-neutral-500 mt-0.5 truncate">{assessment.site_location}</p>
          }
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="grid h-9 w-9 place-items-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 transition-colors"
                aria-label="Site actions"
              >
                <MoreHorizontal className="h-5 w-5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <a href={assessment?.drive_url} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-4 w-4" /> Open in Google Drive
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-red-600 focus:text-red-600 focus:bg-red-50"
                onSelect={() => setDeleteTarget(assessment)}
              >
                <Trash2 className="h-4 w-4" /> Delete site
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button onClick={() => setDialogOpen(true)} className="rounded-full">
            <Plus className="h-4 w-4" /> New
          </Button>
        </div>
      </div>

      {assessment &&
      <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" className="rounded-full">
            <Link to={`/assessment/${assessmentId}/list`}>
              <ListChecks className="h-4 w-4" /> Equipment list
              {rows && <span className="text-neutral-400">{rows.length}{reviewCount ? ` · ${reviewCount} to review` : ""}</span>}
            </Link>
          </Button>
          {photos && <ScanControl assessmentId={assessmentId} photos={photos} />}
          <ExportButton assessment={assessment} rows={rows} />
        </div>
      }

      {isLoading ?
      <div className="space-y-3">
          {[0, 1, 2].map((i) =>
        <div key={i} className="h-20 rounded-2xl bg-neutral-100 animate-pulse" />
        )}
        </div> :
      !types || types.length === 0 ?
      <div className="rounded-2xl border border-dashed border-neutral-200 py-12 text-center text-sm text-neutral-400">
          No equipment types yet.
        </div> :

      <div className="space-y-3">
          {sortEquipmentTypes(types).map((t) => {
          const std = !!t.is_standard;
          const trows = rowsFor(t.id);
          const nReview = trows.filter((r) => r.needs_review).length;
          return (
            <div
              key={t.id}
              className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm transition-all hover:border-neutral-300 hover:shadow">
              
                <div className="flex items-center justify-between gap-3">
                  <Link
                  to={`/assessment/${assessmentId}/type/${t.id}`}
                  className="flex items-center gap-3 min-w-0 flex-1">
                  
                    <span className="grid h-10 w-10 place-items-center rounded-xl shrink-0 bg-neutral-100 text-neutral-600">
                      <Layers className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-neutral-900 truncate">{t.name}</h3>
                      <p className="text-xs text-neutral-400 mt-0.5 flex items-center gap-1">
                        <Images className="h-3.5 w-3.5" />
                        {countFor(t.id)} {countFor(t.id) === 1 ? "photo" : "photos"}
                        {trows.length > 0 && <span>· {trows.length} in list</span>}
                        {nReview > 0 && <span className="text-amber-600">· {nReview} to review</span>}
                      </p>
                    </div>
                  </Link>
                  <div className="flex items-center gap-1 shrink-0">
                    {!std &&
                  <>
                        <button
                      onClick={() => setRenameTarget(t)}
                      className="grid h-8 w-8 place-items-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                      aria-label="Rename equipment type">
                      
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                      onClick={() => handleDeleteType(t)}
                      className="grid h-8 w-8 place-items-center rounded-lg text-neutral-400 hover:bg-red-50 hover:text-red-600"
                      aria-label="Delete equipment type">
                      
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                  }
                    <ChevronRight className="h-5 w-5 text-neutral-300 shrink-0" />
                  </div>
                </div>
              </div>);

        })}
        </div>
      }

      <NewEquipmentTypeDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        assessmentId={assessmentId}
        onCreated={() => {
          setDialogOpen(false);
          qc.invalidateQueries({ queryKey: ["equipmentTypes", assessmentId] });
        }} />
      

      <RenameDialog
        open={!!renameTarget}
        onClose={() => setRenameTarget(null)}
        onConfirm={handleRenameType}
        title="Rename equipment type"
        initialName={renameTarget?.name || ""} />

      <DeleteAssessmentDialog
        open={!!deleteTarget}
        assessment={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => {
          setDeleteTarget(null);
          qc.invalidateQueries({ queryKey: ["assessments"] });
          toast({ title: "Site deleted" });
          navigate("/");
        }}
      />
      
    </div>);

}