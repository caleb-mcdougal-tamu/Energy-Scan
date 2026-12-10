import React from "react";
import { Loader2 } from "lucide-react";
import { useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAssessment, getType, getEquipment, listPhotos, deletePhoto } from "@/api/db";
import { useToast } from "@/components/ui/use-toast";
import Breadcrumb from "@/components/Breadcrumb";
import PhotoGrid from "@/components/PhotoGrid";
import PhotoUploadBar from "@/components/PhotoUploadBar";
import NameplatePanel from "@/components/NameplatePanel";
import ScanControl from "@/components/ScanControl";
import { useEquipmentList, useAutoScan } from "@/hooks/useEquipmentList";
import { motorKey } from "@/lib/nameplate/equipmentList";

export default function EquipmentDetail() {
  const { assessmentId, typeId, equipmentId } = useParams();
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data: assessment } = useQuery({
    queryKey: ["assessment", assessmentId],
    queryFn: () => getAssessment(assessmentId),
  });
  const { data: type } = useQuery({
    queryKey: ["equipmentType", typeId],
    queryFn: () => getType(typeId),
  });
  const { data: equipment } = useQuery({
    queryKey: ["equipmentItem", equipmentId],
    queryFn: () => getEquipment(equipmentId),
  });
  const { data: photos } = useQuery({
    queryKey: ["photos", assessmentId],
    queryFn: () => listPhotos(assessmentId),
  });

  const eqPhotos = (photos || []).filter((p) => p.equipment_id === equipmentId);
  const { rows } = useEquipmentList(assessmentId);
  const { onUploaded, progress } = useAutoScan(assessmentId, { typeId, equipmentId });

  const handleDelete = async (photo) => {
    try {
      await deletePhoto(photo.id);
    } catch (e) {
      toast({ title: "Couldn't delete photo", description: e.message, variant: "destructive" });
    }
    qc.invalidateQueries({ queryKey: ["photos", assessmentId] });
  };

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[
          { label: "Sites", to: "/" },
          { label: assessment?.name || "…", to: `/assessment/${assessmentId}` },
          { label: type?.name || "…", to: `/assessment/${assessmentId}/type/${typeId}` },
          { label: equipment?.name || "…" },
        ]}
      />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
            {equipment?.name || "…"}
          </h1>
          <p className="text-sm text-neutral-500 mt-0.5">{type?.name || "Equipment"}</p>
        </div>
        <ScanControl assessmentId={assessmentId} photos={eqPhotos} size="sm" />
      </div>

      {progress && (
        <p className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-700">
          <Loader2 className="h-4 w-4 animate-spin" /> Reading nameplate {Math.min(progress.done + 1, progress.total)} of {progress.total}…
        </p>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-neutral-500 uppercase tracking-wide">Nameplate data</h2>
        <NameplatePanel
          assessmentId={assessmentId}
          rows={rows}
          keys={[equipmentId, motorKey(equipmentId)]}
          emptyText="Take or upload a photo of the nameplate (tag NAMEPLATE) to fill this in."
        />
      </section>

      <h2 className="text-sm font-medium text-neutral-500 uppercase tracking-wide">Photos</h2>
      <PhotoGrid
        photos={eqPhotos}
        onDelete={handleDelete}
        photosQueryKey={["photos", assessmentId]}
      />

      <PhotoUploadBar
        assessmentId={assessmentId}
        equipmentTypeId={typeId}
        equipmentId={equipmentId}
        photosQueryKey={["photos", assessmentId]}
        onUploaded={onUploaded}
      />
      <div className="h-28" />
    </div>
  );
}