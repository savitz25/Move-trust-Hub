/** What the Move Plan shortlist should say when the mover list is empty. */
export function shortlistAreaState(input: {
  moverCount: number;
  routeLoading: boolean;
  restored: boolean;
}): 'list' | 'loading' | 'restored' | 'empty' {
  if (input.moverCount > 0) return 'list';
  if (input.routeLoading) return 'loading';
  if (input.restored) return 'restored';
  return 'empty';
}
