import type { PersonOption } from "../lib/people";

export function PersonOptions({ people }: { people: PersonOption[] }) {
  return people.map(({ id, name, awayUntil }) => (
    <option key={id} value={id}>{awayUntil ? `${name} — отсутствует до ${awayUntil}` : name}</option>
  ));
}
