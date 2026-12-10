import React, { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Eye, EyeOff, AlertTriangle, KeyRound } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ENGINES, useScanSettings, setEngine, setAutoScan } from "@/lib/extract/settings";
import { AI_VENDOR_CONNECTED, AI_VENDOR_LABEL, getApiKey, setApiKey } from "@/lib/extract/providers/byok";
import { cn } from "@/lib/utils";

// Tiny global open/close store so any screen can call openSettings().
let isOpen = false;
const listeners = new Set();
const setOpen = (v) => {
  isOpen = v;
  listeners.forEach((l) => l());
};
export const openSettings = () => setOpen(true);
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export default function SettingsDialog() {
  const open = useSyncExternalStore(subscribe, () => isOpen);
  const { engine, autoScan } = useScanSettings();
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (open) {
      setKey(getApiKey());
      setShow(false);
      setSaved(false);
    }
  }, [open]);

  const saveKey = () => {
    setApiKey(key);
    setSaved(true);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => setOpen(o)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>These settings are saved in this browser only.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-2">
            <h3 className="text-sm font-medium text-neutral-900">How nameplates are read</h3>
            <div className="space-y-2">
              {Object.entries(ENGINES).map(([id, e]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setEngine(id)}
                  className={cn(
                    "w-full text-left rounded-xl border p-3 transition-colors",
                    engine === id ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 hover:border-neutral-300"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-neutral-900">{e.label}</span>
                    {engine === id && <Check className="h-4 w-4 text-neutral-900" />}
                  </div>
                  <p className="text-xs text-neutral-500 mt-0.5">{e.description}</p>
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <Label htmlFor="ai-key" className="flex items-center gap-1.5">
              <KeyRound className="h-4 w-4" /> {AI_VENDOR_LABEL}
            </Label>
            {!AI_VENDOR_CONNECTED && (
              <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                No AI service is connected in this copy of EnergyScan yet, so AI vision can&rsquo;t run.
                Whoever runs this deployment can connect one (see the README). Demo and OCR work now.
              </p>
            )}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  id="ai-key"
                  type={show ? "text" : "password"}
                  value={key}
                  onChange={(e) => {
                    setKey(e.target.value);
                    setSaved(false);
                  }}
                  placeholder="Paste your API key"
                  autoComplete="off"
                  spellCheck={false}
                  className="pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                  aria-label={show ? "Hide key" : "Show key"}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <Button type="button" variant="outline" onClick={saveKey}>
                {saved ? <Check className="h-4 w-4" /> : null}
                {saved ? "Saved" : "Save"}
              </Button>
            </div>
            <p className="text-xs text-neutral-500">
              Your key stays in this browser and is sent only to the AI service. Use your own key, and clear it on a
              shared computer.{" "}
              {getApiKey() && (
                <button
                  type="button"
                  className="underline hover:text-neutral-800"
                  onClick={() => {
                    setApiKey("");
                    setKey("");
                    setSaved(false);
                  }}
                >
                  Clear key
                </button>
              )}
            </p>
          </section>

          <section className="flex items-start justify-between gap-4">
            <div>
              <Label htmlFor="auto-scan">Read new nameplate photos automatically</Label>
              <p className="text-xs text-neutral-500 mt-0.5">
                Photos tagged NAMEPLATE are read as soon as they finish uploading.
              </p>
            </div>
            <Switch id="auto-scan" checked={autoScan} onCheckedChange={setAutoScan} />
          </section>
        </div>

        <DialogFooter>
          <Button onClick={() => setOpen(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
