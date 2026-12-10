import { useMemo, useRef, useState, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { loadAssessmentTree, loadSiteData } from "@/api/db";
import { buildEquipmentList } from "@/lib/nameplate/equipmentList";
import { scanPhotos, engineProblem } from "@/lib/nameplate/scan";
import { getScanSettings } from "@/lib/extract/settings";
import { useToast } from "@/components/ui/use-toast";

// The site's folders + photos. Keyed under ["photos", id] so anything that
// refreshes the photo list (uploads, retags, deletes) refreshes this too.
export const treeKey = (assessmentId) => ["photos", assessmentId, "tree"];
export const siteDataKey = (assessmentId) => ["siteData", assessmentId];

export function useSiteTree(assessmentId) {
  return useQuery({
    queryKey: treeKey(assessmentId),
    queryFn: () => loadAssessmentTree(assessmentId),
    enabled: !!assessmentId,
  });
}

export function useSiteData(assessmentId) {
  return useQuery({
    queryKey: siteDataKey(assessmentId),
    queryFn: () => loadSiteData(assessmentId),
    enabled: !!assessmentId,
  });
}

/** Equipment-list rows for a site, plus the raw pieces they were built from. */
export function useEquipmentList(assessmentId) {
  const tree = useSiteTree(assessmentId);
  const data = useSiteData(assessmentId);
  const rows = useMemo(
    () => (tree.data && data.data ? buildEquipmentList({ ...tree.data, ...data.data }) : null),
    [tree.data, data.data]
  );
  return {
    rows,
    tree: tree.data,
    siteData: data.data,
    isLoading: tree.isLoading || data.isLoading,
    error: tree.error || data.error,
  };
}

/**
 * Runs nameplate scans for a site and refreshes the saved results afterwards.
 * progress = { done, total } while running, else null.
 */
export function useScanner(assessmentId) {
  const qc = useQueryClient();
  const [progress, setProgress] = useState(null);
  const running = useRef(0);

  const run = useCallback(
    async (photos, { types } = {}) => {
      if (!photos?.length) return { scanned: 0, failures: [] };
      const tree = qc.getQueryData(treeKey(assessmentId)) || (await loadAssessmentTree(assessmentId));
      const scans = qc.getQueryData(siteDataKey(assessmentId))?.scans || {};
      running.current++;
      setProgress({ done: 0, total: photos.length });
      try {
        return await scanPhotos({
          assessmentId,
          photos,
          types: types || tree.types,
          scans,
          onProgress: (done, total) => setProgress({ done, total }),
        });
      } finally {
        running.current--;
        if (!running.current) setProgress(null);
        qc.invalidateQueries({ queryKey: siteDataKey(assessmentId) });
      }
    },
    [assessmentId, qc]
  );

  return { run, progress, busy: !!progress };
}

/**
 * Returns an `onUploaded(files, tag)` handler for PhotoUploadBar that reads new
 * NAMEPLATE photos right away when "read automatically" is on in Settings.
 */
export function useAutoScan(assessmentId, { typeId, equipmentId = null }) {
  const { run, progress } = useScanner(assessmentId);
  const { toast } = useToast();
  const onUploaded = useCallback(
    async (files, tag) => {
      const { engine, autoScan } = getScanSettings();
      if (!autoScan || tag !== "NAMEPLATE" || engineProblem(engine)) return;
      const photos = files.map((f) => ({
        id: f.id,
        name: f.name,
        equipment_type_id: typeId,
        equipment_id: equipmentId,
        photo_type: "NAMEPLATE",
      }));
      try {
        const { failures } = await run(photos);
        if (failures.length) {
          toast({ title: "Couldn't read a nameplate", description: failures[0].error, variant: "destructive" });
        }
      } catch (e) {
        toast({ title: "Couldn't read nameplates", description: e.message, variant: "destructive" });
      }
    },
    [run, toast, typeId, equipmentId]
  );
  return { onUploaded, progress };
}
