import React from "react";
import { ScanText, Loader2, RefreshCw, ChevronDown, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/use-toast";
import { useScanSettings, ENGINES } from "@/lib/extract/settings";
import { pendingPhotos, isNameplatePhoto, engineProblem } from "@/lib/nameplate/scan";
import { useSiteData, useScanner } from "@/hooks/useEquipmentList";
import { openSettings } from "@/components/SettingsDialog";

/**
 * "Read nameplates" button for a set of photos (a whole site, one type, or one
 * piece of equipment). Reads only photos not yet read with the current engine,
 * unless "Read all again" is chosen.
 */
export default function ScanControl({ assessmentId, photos, size = "default" }) {
  const { toast } = useToast();
  const { engine } = useScanSettings();
  const { data: siteData } = useSiteData(assessmentId);
  const { run, progress } = useScanner(assessmentId);

  const nameplates = (photos || []).filter(isNameplatePhoto);
  const pending = siteData ? pendingPhotos(nameplates, siteData.scans, engine) : [];
  const busy = !!progress;

  const start = async (list) => {
    const problem = engineProblem(engine);
    if (problem) {
      toast({ title: "Can't read nameplates yet", description: problem, variant: "destructive" });
      openSettings();
      return;
    }
    try {
      const { scanned, failures } = await run(list);
      if (failures.length) {
        toast({
          title: `${failures.length} of ${list.length} photo${list.length === 1 ? "" : "s"} couldn't be read`,
          description: failures[0].error,
          variant: "destructive",
        });
      } else {
        toast({ title: `Read ${scanned} nameplate photo${scanned === 1 ? "" : "s"}`, description: `Engine: ${ENGINES[engine].label}` });
      }
    } catch (e) {
      toast({ title: "Reading stopped", description: e.message, variant: "destructive" });
    }
  };

  if (!nameplates.length) return null;

  return (
    <div className="inline-flex items-center">
      <Button
        onClick={() => start(pending)}
        disabled={busy || !siteData || !pending.length}
        size={size}
        className="rounded-l-full rounded-r-none"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanText className="h-4 w-4" />}
        {busy
          ? `Reading ${progress.done} of ${progress.total}…`
          : pending.length
            ? `Read ${pending.length} nameplate${pending.length === 1 ? "" : "s"}`
            : "All nameplates read"}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size={size} disabled={busy} className="rounded-r-full rounded-l-none border-l border-white/20 px-2.5" aria-label="More read options">
            <ChevronDown className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => start(nameplates)}>
            <RefreshCw className="h-4 w-4" /> Read all {nameplates.length} again
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openSettings()}>
            <Settings className="h-4 w-4" /> Engine: {ENGINES[engine].label}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
