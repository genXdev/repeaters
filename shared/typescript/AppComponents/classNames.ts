export type ClassNameValue = string | false | null | undefined;

/** Joins truthy class names with single spaces. */
export function classNames(...values: ClassNameValue[]): string {

    return values.filter((value): value is string => typeof value === "string" && value.length > 0).join(" ");
}
