// text.mjs — small text helpers shared by the generators.
//
// plural: "1 provider", "3 providers"; pass `many` for irregular plurals.

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
