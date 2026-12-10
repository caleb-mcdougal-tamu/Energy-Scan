import React, { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Loader2, AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/components/ui/use-toast";
import { saveRecord } from "@/api/db";
import { useAuth } from "@/lib/AuthContext";
import { schemaFields, schemaTitle } from "@/lib/nameplate/schema";
import { NOTE_FIELDS, ENGINE_LABEL, ratingSummary } from "@/lib/nameplate/equipmentList";
import { siteDataKey } from "@/hooks/useEquipmentList";
import { cn } from "@/lib/utils";

const methodBadge = (v) => {
  if (!v) return null;
  if (v.method === "manual") return { text: "edited", cls: "bg-sky-50 text-sky-700" };
  const pct = Math.round((v.confidence || 0) * 100);
  return { text: `${pct}%`, cls: pct >= 85 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700" };
};

function StatusLine({ row }) {
  if (row.needs_review) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-amber-700">
        <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
        <span>{row.review_text}</span>
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-xs text-emerald-700">
      <CheckCircle2 className="h-3.5 w-3.5" /> {row.reviewed ? "Reviewed" : "Looks complete"}
    </p>
  );
}

function RowView({ row, showAll }) {
  const fields = schemaFields(row.schema).filter((f) => showAll || row.values[f.key]);
  const notes = NOTE_FIELDS.filter((n) => row.notes?.[n.key]);
  return (
    <div className="space-y-3">
      {fields.length ? (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
          {fields.map((f) => {
            const v = row.values[f.key];
            const b = methodBadge(v);
            return (
              <div key={f.key} className="flex items-baseline justify-between gap-2 border-b border-neutral-100 py-1">
                <dt className="text-neutral-500 truncate">{f.label}</dt>
                <dd className="text-right text-neutral-900 font-medium flex items-baseline gap-1.5 min-w-0">
                  <span className="truncate">{v ? `${v.value}${v.unit ? ` ${v.unit}` : ""}` : "—"}</span>
                  {b && <span className={cn("text-[10px] font-medium rounded px-1 py-0.5 shrink-0", b.cls)}>{b.text}</span>}
                </dd>
              </div>
            );
          })}
        </dl>
      ) : (
        <p className="text-sm text-neutral-400">No nameplate values yet.</p>
      )}
      {notes.length > 0 && (
        <dl className="rounded-xl bg-neutral-50 p-3 space-y-1 text-sm">
          {notes.map((n) => (
            <div key={n.key} className="flex gap-2">
              <dt className="text-neutral-500 shrink-0">{n.label}:</dt>
              <dd className="text-neutral-900 whitespace-pre-wrap">{row.notes[n.key]}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function RowEditor({ row, onCancel, onSave, saving }) {
  const fields = schemaFields(row.schema);
  const [values, setValues] = useState(() =>
    Object.fromEntries(fields.map((f) => [f.key, { value: row.values[f.key]?.value ?? "", unit: row.values[f.key]?.unit ?? "" }]))
  );
  const [notes, setNotes] = useState(() => ({ ...row.notes }));
  const [reviewed, setReviewed] = useState(!!row.reviewed);
  const set = (k, part, val) => setValues((s) => ({ ...s, [k]: { ...s[k], [part]: val } }));

  const submit = (e) => {
    e.preventDefault();
    // Store only what differs from what was read, plus earlier hand edits.
    const overrides = { ...(row.record?.values || {}) };
    for (const f of fields) {
      const cur = row.values[f.key];
      const d = values[f.key];
      const same = (cur?.value ?? "") === d.value.trim() && (cur?.unit ?? "") === d.unit.trim();
      if (!same) overrides[f.key] = { value: d.value.trim(), unit: f.unit ? d.unit.trim() : "" };
    }
    const cleanNotes = Object.fromEntries(Object.entries(notes).map(([k, v]) => [k, String(v ?? "").trim()]).filter(([, v]) => v));
    onSave({ values: overrides, notes: cleanNotes, reviewed });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {fields.map((f) => (
          <div key={f.key} className="space-y-1">
            <Label htmlFor={`f-${row.key}-${f.key}`} className="text-xs text-neutral-600">
              {f.label}
            </Label>
            <div className="flex gap-1.5">
              <Input
                id={`f-${row.key}-${f.key}`}
                value={values[f.key].value}
                onChange={(e) => set(f.key, "value", e.target.value)}
                className="h-9"
                title={f.hint || ""}
              />
              {f.unit && (
                <>
                  <Input
                    value={values[f.key].unit}
                    onChange={(e) => set(f.key, "unit", e.target.value)}
                    list={`units-${f.key}`}
                    placeholder="unit"
                    className="h-9 w-24"
                    aria-label={`${f.label} unit`}
                  />
                  <datalist id={`units-${f.key}`}>
                    {(f.units || []).map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-medium text-neutral-900">Notes for the equipment list (optional)</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {NOTE_FIELDS.map((n) => (
            <div key={n.key} className={cn("space-y-1", n.multiline && "sm:col-span-2")}>
              <Label htmlFor={`n-${row.key}-${n.key}`} className="text-xs text-neutral-600">
                {n.label}
              </Label>
              {n.multiline ? (
                <Textarea
                  id={`n-${row.key}-${n.key}`}
                  value={notes[n.key] || ""}
                  onChange={(e) => setNotes((s) => ({ ...s, [n.key]: e.target.value }))}
                  rows={3}
                />
              ) : (
                <Input
                  id={`n-${row.key}-${n.key}`}
                  value={notes[n.key] || ""}
                  inputMode={n.inputMode}
                  placeholder={n.placeholder}
                  onChange={(e) => setNotes((s) => ({ ...s, [n.key]: e.target.value }))}
                  className="h-9"
                />
              )}
            </div>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm text-neutral-700">
        <Checkbox checked={reviewed} onCheckedChange={(v) => setReviewed(!!v)} />
        Mark as reviewed (clears the &ldquo;needs review&rdquo; flag)
      </label>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save
        </Button>
      </div>
    </form>
  );
}

function SourceList({ row }) {
  const [open, setOpen] = useState(false);
  if (!row.sources.length) return null;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-800"
      >
        <FileText className="h-3.5 w-3.5" /> What was read ({row.sources.length})
        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {row.sources.map((s) => (
            <div key={`${s.photo.id}-${s.index}`} className="rounded-lg bg-neutral-50 p-2.5 text-xs">
              <p className="text-neutral-500">
                <a href={s.photo.drive_url} target="_blank" rel="noreferrer" className="underline">
                  {s.photo.name}
                </a>{" "}
                · {ENGINE_LABEL[s.scan.engine] || s.scan.engine} · {String(s.scan.scanned_at).slice(0, 16).replace("T", " ")}
              </p>
              {s.result.raw_text ? (
                <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-neutral-700">{s.result.raw_text}</pre>
              ) : (
                <p className="mt-1 text-neutral-400">No raw text returned.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RowCard({ assessmentId, row }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async (patch) => {
    setSaving(true);
    try {
      await saveRecord(
        assessmentId,
        row.key,
        { key: row.key, ...patch, updated_at: new Date().toISOString(), updated_by: user?.email || "" },
        row.record?.file_id
      );
      await qc.invalidateQueries({ queryKey: siteDataKey(assessmentId) });
      setEditing(false);
      toast({ title: "Saved" });
    } catch (e) {
      toast({ title: "Couldn't save", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const summary = ratingSummary(row);
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-neutral-900 truncate">
            {row.equipment_name}
            {row.parent_equipment && <span className="ml-1.5 text-xs font-normal text-neutral-400">on {row.parent_equipment}</span>}
          </h3>
          <p className="text-xs text-neutral-500 mt-0.5">
            {schemaTitle(row.schema)} nameplate
            {row.confidence ? ` · ${row.confidence}% confidence` : ""}
            {row.engine_text ? ` · ${row.engine_text}` : ""}
          </p>
          {summary && <p className="text-sm text-neutral-700 mt-1">{summary}</p>}
        </div>
        {!editing && (
          <Button variant="outline" size="sm" className="rounded-full shrink-0" onClick={() => setEditing(true)}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </Button>
        )}
      </div>
      <StatusLine row={row} />
      {editing ? (
        <RowEditor row={row} onCancel={() => setEditing(false)} onSave={save} saving={saving} />
      ) : (
        <>
          <RowView row={row} showAll={showAll} />
          <div className="flex items-center justify-between gap-3">
            <SourceList row={row} />
            <button
              type="button"
              onClick={() => setShowAll((s) => !s)}
              className="text-xs text-neutral-500 hover:text-neutral-800 shrink-0"
            >
              {showAll ? "Hide empty fields" : "Show all fields"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Nameplate data for the rows whose keys are given (an equipment item, or a type's General photos). */
export default function NameplatePanel({ assessmentId, rows, keys, emptyText }) {
  const mine = useMemo(() => (rows || []).filter((r) => keys.includes(r.key)), [rows, keys]);
  if (!rows) {
    return <div className="h-32 rounded-2xl bg-neutral-100 animate-pulse" />;
  }
  if (!mine.length) {
    return emptyText ? (
      <div className="rounded-2xl border border-dashed border-neutral-200 py-8 px-4 text-center text-sm text-neutral-400">{emptyText}</div>
    ) : null;
  }
  return (
    <div className="space-y-3">
      {mine.map((r) => (
        <RowCard key={r.key} assessmentId={assessmentId} row={r} />
      ))}
    </div>
  );
}
