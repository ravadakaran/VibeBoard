export const commentMaxLength = 2000;

export type TaskComment = {
  id: string;
  author: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  canEdit: boolean;
  canDelete: boolean;
};

export function taskCommentsPath(workspaceId: string, boardId: string, taskId: string) {
  return `/api/workspaces/${workspaceId}/boards/${boardId}/tasks/${taskId}/comments`;
}
