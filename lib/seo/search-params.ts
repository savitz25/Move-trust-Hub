/** True when the request URL has any query parameter, including an empty value. */
export function hasAnySearchParam(params: object | null | undefined): boolean {
  if (!params) return false;
  return Object.values(params).some((value) => {
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== null;
  });
}
