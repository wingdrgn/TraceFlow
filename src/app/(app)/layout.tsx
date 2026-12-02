import { requireUser } from "@/lib/auth";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { toViewer } from "@/lib/viewer";
import { listWorkspaces, selectedWorkspace } from "@/lib/workspace";
import { createWorkspaceAction } from "@/app/(app)/workspace/actions";
import { getI18n } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const viewer = toViewer(user);
  const workspaces = listWorkspaces(user.id);
  const project = selectedWorkspace(user);
  if (!project) {
    const { t } = await getI18n();
    return <main className="mx-auto max-w-md space-y-4 p-8">
      <h1 className="text-xl font-semibold">{t("Create workspace")}</h1>
      <form action={createWorkspaceAction} className="space-y-3">
        <input name="key" required maxLength={20} placeholder={t("Workspace key")} aria-label={t("Workspace key")} className="w-full rounded-md border border-border p-2" />
        <input name="name" required maxLength={100} placeholder={t("Workspace name")} aria-label={t("Workspace name")} className="w-full rounded-md border border-border p-2" />
        <button type="submit" className="rounded-md bg-primary px-4 py-2 text-primary-foreground">{t("Create workspace")}</button>
      </form>
    </main>;
  }

  return (
    <div className="min-h-dvh">
      <Sidebar viewer={viewer} project={project} workspaces={workspaces} />
      <div className="lg:pl-[248px]">
        <Topbar user={user} project={project} workspaces={workspaces} />
        <main className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 lg:px-7 lg:py-6">{children}</main>
      </div>
    </div>
  );
}
