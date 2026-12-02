/** A member's name without an empty last name or stray spaces. */
export function fullName(first: string, last: string): string {
  return [first, last].filter((p) => p && p.trim()).join(" ");
}
