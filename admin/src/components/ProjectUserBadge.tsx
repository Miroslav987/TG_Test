"use client";
import { removeUserFromProject, toggleProjectManager } from "../actions/projects";

export default function ProjectUserBadge({ user, projectId, isManager, canEdit }: {
  user: { id: string; name: string };
  projectId: string;
  isManager: boolean;
  canEdit: boolean;
}) {
  return (
    <div className={`px-2 py-1 rounded text-sm flex items-center gap-1 ${isManager ? "bg-indigo-100 text-indigo-900" : "bg-gray-100"}`}>
      <span>{isManager && "👔 "}{user.name}</span>
      {canEdit && (
        <>
          <form action={toggleProjectManager}>
            <input type="hidden" name="projectId" value={projectId} />
            <input type="hidden" name="userId" value={user.id} />
            <button type="submit" className="text-xs text-indigo-600 hover:underline ml-1">
              {isManager ? "снять" : "сделать руководителем"}
            </button>
          </form>
          <form action={removeUserFromProject} onSubmit={(e) => !confirm(`Удалить ${user.name} из проекта?`) && e.preventDefault()}>
            <input type="hidden" name="projectId" value={projectId} />
            <input type="hidden" name="userId" value={user.id} />
            <button type="submit" aria-label={`Удалить ${user.name} из проекта`} className="text-red-400 hover:text-red-600 font-bold ml-1 px-1 leading-none rounded">
              &times;
            </button>
          </form>
        </>
      )}
    </div>
  );
}
