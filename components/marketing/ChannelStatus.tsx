"use client";

import { useRef, useState, type FormEvent } from "react";
import CalendarInput from "@/components/ui/CalendarInput";
import { CLOSURE_REASONS, closureOn, type ClosureReason, type MarketingClosure } from "@/lib/marketingMetrics";
import styles from "./marketing.module.css";

export type ClosureInput = Omit<MarketingClosure, "id"> & { id?: string };
const longDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Marks a centre's channel on one platform as closed (banned, deleted) from a date, or as replaced by a new channel. */
export default function ChannelStatus({ centreId, platformId, centreName, platformName, closures, asOf, today, canManage, ready, onSave, onDelete }: {
   centreId: string; platformId: string; centreName: string; platformName: string;
   /** This channel's closed periods, oldest first. */
   closures: MarketingClosure[];
   /** The date the badge describes (today, or the end of an earlier month). */
   asOf: string; today: string; canManage: boolean; ready: boolean;
   onSave: (closure: ClosureInput) => Promise<void>; onDelete: (id: string) => Promise<void>;
}) {
   const dialog = useRef<HTMLDialogElement>(null);
   const submitting = useRef(false);
   const [form, setForm] = useState({ date: today, reason: "banned" as ClosureReason, note: "" });
   const [confirming, setConfirming] = useState("");
   const [saving, setSaving] = useState(false);
   const [error, setError] = useState("");
   const closed = closureOn(closures, centreId, platformId, asOf);
   const open = closures.find((closure) => !closure.reopened_on);
   if (!canManage && !closures.length) return null;

   function show() {
      setForm({ date: open && today <= open.closed_on ? "" : today, reason: "banned", note: "" }); setConfirming(""); setError("");
      dialog.current?.showModal();
   }

   async function run(action: () => Promise<void>) {
      if (submitting.current) return;
      submitting.current = true; setSaving(true); setError("");
      try { await action(); dialog.current?.close(); }
      catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save. Please retry."); }
      finally { submitting.current = false; setSaving(false); }
   }

   function submit(event: FormEvent) {
      event.preventDefault();
      if (!form.date) { setError(open ? "Choose the first day of the new channel." : "Choose the day the channel closed."); return; }
      void run(() => onSave(open ? { ...open, reopened_on: form.date }
         : { centre_id: centreId, platform_id: platformId, closed_on: form.date, reopened_on: null, reason: form.reason, note: form.note }));
   }

   return <>
      <button type="button" className={closed ? styles.closedBadge : styles.editProfile} onClick={show}
         aria-label={`${closed ? "Closed" : "Channel status"}: ${centreName} on ${platformName}`}
         title={closed ? `Closed since ${longDate(closed.closed_on)} · ${CLOSURE_REASONS[closed.reason]}${closed.note ? ` · ${closed.note}` : ""}` : closures.length ? "Channel history" : "Mark this channel as closed (banned or deleted)"}>
         ⊘
      </button>
      <dialog ref={dialog} className={styles.linkDialog} aria-label={`${centreName} · ${platformName} channel status`} onCancel={(event) => { if (submitting.current) event.preventDefault(); }}>
         <h2>Channel status</h2>
         <p>{centreName} · {platformName}</p>
         {closures.length > 0 && <ol className={styles.closureList}>{closures.map((closure) => <li key={closure.id}>
            <div><strong>Closed {longDate(closure.closed_on)}</strong> · {CLOSURE_REASONS[closure.reason]}{closure.note && <> · {closure.note}</>}
               <small>{closure.reopened_on ? `New channel from ${longDate(closure.reopened_on)}` : "Still closed"}</small></div>
            {canManage && ready && (confirming === closure.id
               ? <button type="button" className={styles.deleteButton} disabled={saving} onClick={() => void run(() => onDelete(closure.id))}>Confirm remove</button>
               : <button type="button" className={styles.secondary} disabled={saving} onClick={() => setConfirming(closure.id)} title="Remove this closed period, for example if it was marked by mistake">Remove</button>)}
         </li>)}</ol>}
         {!ready ? <p className={styles.error} role="alert">Closed channels need a one-time setup. Run supabase/marketing_closures.sql in the Supabase SQL editor.</p>
            : canManage ? <form onSubmit={submit}>
               <h3>{open ? "Opened a new channel?" : "Mark as closed"}</h3>
               <p>{open ? `Counts from this date belong to the new ${platformName} channel. They are never compared with the old one, so starting again from a small number isn't shown as a loss.`
                  : "From this date no counts can be entered and the channel's audience drops out of totals. Earlier counts stay in the charts."}</p>
               <label className={styles.field}>{open ? "New channel from" : "Closed from"}<CalendarInput type="date" aria-label={open ? "New channel start date" : "Closing date"} min={open ? open.closed_on : "1900-01-01"} max="2199-12-31" value={form.date} disabled={saving} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
               {!open && <>
                  <label className={styles.field}>Reason<select value={form.reason} disabled={saving} onChange={(event) => setForm({ ...form, reason: event.target.value as ClosureReason })}>
                     {Object.entries(CLOSURE_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select></label>
                  <label className={styles.field}>Note (optional)<input maxLength={200} placeholder="e.g. YouTube strike, channel removed" value={form.note} disabled={saving} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
               </>}
               {error && <p className={styles.error} role="alert">{error}</p>}
               <div className={styles.dialogActions}><button type="button" className={styles.secondary} disabled={saving} onClick={() => dialog.current?.close()}>Cancel</button><button type="submit" className={styles.primary} disabled={saving}>{saving ? "Saving…" : open ? "Save new channel" : "Mark as closed"}</button></div>
            </form>
            : <>{error && <p className={styles.error} role="alert">{error}</p>}<div className={styles.dialogActions}><button type="button" className={styles.secondary} onClick={() => dialog.current?.close()}>Close</button></div></>}
      </dialog>
   </>;
}
