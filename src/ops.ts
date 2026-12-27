// How a dual sensor combines its two numbers. The place in the list is what gets saved, so new ones go at the end.
const f = Math.fround;

export interface Op { group: string; label: string; what: string; run: (a: number, b: number) => number }

export const OPS: Op[] = [
  { group: 'Basic', label: 'A + B', what: 'Adds the two numbers.', run: (a, b) => a + b },
  { group: 'Basic', label: 'A − B', what: 'Takes B away from A.', run: (a, b) => a - b },
  { group: 'Basic', label: 'A × B', what: 'Multiplies the two numbers.', run: (a, b) => a * b },
  { group: 'Basic', label: 'A ÷ B', what: 'Divides A by B. Gives 0 when B is 0.', run: (a, b) => a / b },
  { group: 'Powers and logs', label: 'A ^ B', what: 'A to the power of B. Use 0.5 as B for a square root, and 2.718 as A for exponential growth.', run: (a, b) => a ** b },
  { group: 'Powers and logs', label: 'A × ln B', what: 'A times the natural logarithm of B. Gives 0 when B is not above 0.', run: (a, b) => (b > 0 ? a * Math.log(b) : 0) },
  { group: 'Powers and logs', label: 'log A, base B', what: 'Which power of B gives A. With 100 and 10, that is 2.', run: (a, b) => (a > 0 && b > 0 ? Math.log(a) / Math.log(b) : 0) },
  { group: 'Compare', label: 'Max(A, B)', what: 'The larger number. Use it as a lower limit: A never falls below B.', run: Math.max },
  { group: 'Compare', label: 'Min(A, B)', what: 'The smaller number. Use it as an upper limit: A never rises above B.', run: Math.min },
  { group: 'Compare', label: 'A > B', what: 'A switch: 1 when A is larger than B, and 0 otherwise.', run: (a, b) => (a > b ? 1 : 0) },
  { group: 'Cycles and steps', label: 'A mod B', what: 'What is left when A is divided by B. With a day count and 7, it is the day of the week.', run: (a, b) => a - b * Math.floor(f(a / b)) },
  { group: 'Cycles and steps', label: 'Floor(A ÷ B)', what: 'How many times B fits into A. With a day count and 7, it is the number of full weeks.', run: (a, b) => Math.floor(f(a / b)) },
  { group: 'Cycles and steps', label: 'Wave(A, B)', what: 'Swings between −1 and 1, once in every B steps of A: sin(2π × A ÷ B). For seasons.', run: (a, b) => Math.sin((2 * Math.PI * a) / b) },
  { group: 'Chances', label: 'Once in B tries', what: 'The chance that something with the chance A happens at least once in B tries: 1 − (1 − A)^B.', run: (a, b) => 1 - (1 - Math.min(1, Math.max(0, a))) ** Math.max(0, b) },
  { group: 'Chances', label: 'Rate A over B', what: 'Turns the rate A into the chance that it happens within the time B: 1 − e^(−A × B).', run: (a, b) => 1 - Math.exp(-Math.max(0, a * b)) },
];

/** Gives 0 when there is no answer, such as after dividing by 0. */
export function combine(op: number, a: number, b: number): number {
  const v = f(OPS[op]!.run(a, b));
  return Number.isFinite(v) ? v : 0;
}
