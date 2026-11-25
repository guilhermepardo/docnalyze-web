/** Anything the API returns with a user's first and last name. */
export type PersonName = { first_name: string; last_name: string }

/** "Jane Doe"; just the first name when the last name is empty. */
export function fullName({ first_name, last_name }: PersonName): string {
  return [first_name, last_name].filter(Boolean).join(' ')
}
