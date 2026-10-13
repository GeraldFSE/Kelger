"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Globe, Lock, MoreHorizontal, Trash2 } from "lucide-react";
import { CloudProjectPreview } from "@/components/studio/cloud-project-preview";
import { Button } from "@/components/ui/button";
import { deleteCloudProject, listRecentCloudProjects, type ProjectRow } from "@/lib/cloud-projects";
import { readRecentProjectIds, RECENT_PROJECTS_UPDATED_EVENT } from "@/lib/recent-projects";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toast } from "sonner";
import { useAuth } from "@/app/providers";
import { ProjectCreator } from "@/components/studio/project-creator";
import { defaultPresenceAvatar } from "@/lib/presence";

export function CloudProjectList({ ownerId, onCreate }: { ownerId: string; onCreate: () => void }) {
  const { user } = useAuth();
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [hasNext, setHasNext] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ProjectRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const updateRecentProjects = () => setRefresh((value) => value + 1);
    window.addEventListener(RECENT_PROJECTS_UPDATED_EVENT, updateRecentProjects);
    return () => window.removeEventListener(RECENT_PROJECTS_UPDATED_EVENT, updateRecentProjects);
  }, []);
  useEffect(() => {
    let active = true;
    void listRecentCloudProjects(ownerId, page === 0 ? readRecentProjectIds(ownerId) : [], page).then(result => { if (active) { setRows(result.rows); setHasNext(result.hasNext); setError(""); } }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, ownerId, refresh]);
  return <div className="space-y-6">
    {error ? <p role="alert">{error}</p> : null}
    {loading ? <p role="status">Loading projects…</p> : !error && !rows.length ? <div className="flex min-h-60 flex-col items-center justify-center gap-3 rounded-[14px] border border-dashed border-mist bg-panel px-6 py-10 text-center">
      <h3 className="text-lg font-semibold">No projects yet</h3>
      <p className="max-w-sm text-sm leading-relaxed text-ink-soft">Start with a blank canvas, or open a shared project link to see it here.</p>
      <Button className="mt-2" size="sm" onClick={onCreate}>Create project</Button>
    </div> : null}
    <div className="session-card-grid">{rows.map(row => <article className="session-card" key={row.id}>
      <Link className="session-card-preview-link" href={`/studio/${row.id}`} aria-label={`Open ${row.title}`}><CloudProjectPreview key={`${row.id}:${row.revision}`} id={row.id} revision={row.revision} /></Link>
      <div className="session-card-body space-y-3">
      <div className="session-card-heading"><div className="session-card-title-wrap"><h3>{row.title}</h3></div><span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-soft">{row.privacy === "private" ? <Lock size={14} aria-hidden="true" /> : <Globe size={14} aria-hidden="true" />}{row.privacy === "private" ? "Private" : "Shared"}</span></div>
      <ProjectCreator creator={row.creator ?? (user?.id === row.owner_id ? user : { name: "", avatar: defaultPresenceAvatar(row.owner_id) })} shared={row.privacy === "shared"} />
      <p className="text-xs text-ink-soft">Created <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</time></p>
      <div className="flex items-center justify-between gap-3">
      <Button asChild variant="dark" size="sm"><Link href={`/studio/${row.id}`}>Open project</Link></Button>
      {user?.id === row.owner_id ? <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`More options for ${row.title}`}><MoreHorizontal size={18} aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => { setDeleteError(""); setPendingDelete(row); }}><Trash2 size={15} aria-hidden="true" />Delete project</DropdownMenuItem></DropdownMenuContent></DropdownMenu> : null}
      </div>
      </div>
    </article>)}</div>
    {page > 0 || hasNext ? <nav aria-label="Project pages" className="flex gap-3"><Button disabled={!page || loading} onClick={() => { setLoading(true); setPage(page - 1); }}>Previous</Button><span className="self-center text-sm">Page {page + 1}</span><Button disabled={!hasNext || loading} onClick={() => { setLoading(true); setPage(page + 1); }}>Next</Button></nav> : null}
    <Dialog open={!!pendingDelete} onOpenChange={open => { if (!open && !deleting) setPendingDelete(null); }}><DialogContent onOpenAutoFocus={event => { event.preventDefault(); document.getElementById("cancel-project-deletion")?.focus(); }}>
      <DialogHeader><DialogTitle>Delete project?</DialogTitle><DialogDescription>“{pendingDelete?.title}” and its cloud model, saved operations and study records will be permanently deleted for everyone. This cannot be undone. Local chat history and exported files are not removed.</DialogDescription></DialogHeader>
      {deleteError ? <Alert variant="destructive"><AlertDescription>{deleteError}</AlertDescription></Alert> : null}
      <DialogFooter><Button id="cancel-project-deletion" variant="secondary" disabled={deleting} onClick={() => setPendingDelete(null)}>Cancel</Button><Button disabled={deleting} onClick={async () => {
        if (!pendingDelete || deleting) return;
        setDeleting(true); setDeleteError("");
        try {
          await deleteCloudProject(pendingDelete.id);
          setRows(current => current.filter(row => row.id !== pendingDelete.id));
          setPendingDelete(null); toast.success("Project deleted"); setLoading(true);
          if (rows.length === 1 && page > 0) setPage(page - 1);
          else setRefresh(value => value + 1);
        } catch (e) { setDeleteError(e instanceof Error ? e.message : "Could not delete project. Try again."); }
        finally { setDeleting(false); }
      }}>{deleting ? "Deleting…" : "Delete project"}</Button></DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
