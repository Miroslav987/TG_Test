import { managesProject, prisma, readableProjectsWhere } from "@standup/shared";
import type { CurrentUser } from "./auth";
import { listPeople, type PersonOption } from "./people";

/** Проект, в который человек может добавить или перенести задачу. */
export interface TaskProject {
  id: string;
  name: string;
  /** Может ли он выбирать исполнителя. Остальные создают задачи только себе. */
  canAssign: boolean;
  members: PersonOption[];
}

export async function listTaskProjects(user: CurrentUser): Promise<TaskProject[]> {
  const projects = await prisma.project.findMany({
    where: { AND: [{ isActive: true }, readableProjectsWhere(user)] },
    select: { id: true, name: true, users: { select: { id: true } } },
    orderBy: { name: "asc" },
  });
  const canAssign = projects.some(({ id }) => managesProject(user, id));
  const people = canAssign ? await listPeople() : [];
  return projects.map(({ id, name, users }) => {
    const canAssignHere = managesProject(user, id);
    const memberIds = new Set(users.map((member) => member.id));
    return { id, name, canAssign: canAssignHere, members: canAssignHere ? people.filter((person) => memberIds.has(person.id)) : [] };
  });
}
