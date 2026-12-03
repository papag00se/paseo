import { useMemo, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { ContextMenuItem } from "@/components/ui/context-menu";
import type { WorkspaceTabDescriptor } from "@/screens/workspace/workspace-tabs-types";
import { buildFileTabEditorActions } from "@/screens/workspace/workspace-tab-menu";
import { useWorkspace, useWorkspaceDirectory } from "@/stores/session-store-hooks";
import { useOpenDirectoryInEditor } from "@/workspace/open-in-editor/directory";
import { useWorkspaceFileActions, WorkspaceFileActionItems } from "@/workspace/file-actions";

/** The file rows of a file tab's menu, or null for every other kind of tab. */
export function useFileTabMenu({
  serverId,
  workspaceId,
  tab,
  testIDBase,
  onRevealInFiles,
}: {
  serverId: string;
  workspaceId: string;
  tab: WorkspaceTabDescriptor;
  testIDBase: string;
  /** Close whatever covers the Explorer before it opens. */
  onRevealInFiles?: () => void;
}): ReactElement | null {
  const { t } = useTranslation();
  const workspaceRoot = useWorkspaceDirectory(serverId, workspaceId) ?? "";
  const workspace = useWorkspace(serverId, workspaceId);
  const editor = useOpenDirectoryInEditor({
    serverId,
    workspaceDirectory: workspaceRoot,
    projectId: workspace?.projectId ?? null,
  });
  const filePath = tab.target.kind === "file" ? tab.target.path : null;
  const editorActions = useMemo(
    () => (filePath !== null && editor ? buildFileTabEditorActions(filePath, editor) : []),
    [editor, filePath],
  );
  const fileActions = useWorkspaceFileActions({
    serverId,
    workspaceId,
    workspaceRoot,
    onRevealInFiles,
  });
  if (tab.target.kind !== "file") return null;
  return (
    <>
      {editorActions.map((action) => (
        <ContextMenuItem
          key={action.key}
          onSelect={action.onSelect}
          testID={`${testIDBase}-${action.key}`}
        >
          {t(
            action.key === "open-in-editor"
              ? "workspace.fileActions.openIn"
              : "workspace.fileActions.openParentIn",
            { target: action.targetName },
          )}
        </ContextMenuItem>
      ))}
      <WorkspaceFileActionItems
        actions={fileActions.actionsFor(tab.target.path, "file")}
        revealTargetName={fileActions.revealTargetName}
        testIDBase={testIDBase}
      />
    </>
  );
}
