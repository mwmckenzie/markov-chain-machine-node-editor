// The machines under File > Examples. All but the first are files that were exported from the editor.
import bulbs from '../examples/rate-a-over-b-bulbs.json?raw';
import cold from '../examples/once-in-b-tries-cold.json?raw';
import seasons from '../examples/seasons.json?raw';
import weekly from '../examples/rate-a-over-b-weekly.json?raw';
import { epidemic } from './example';
import { fromFile } from './graph';
import type { Graph } from './graph';

export interface Example { name: string; about: string; open: () => Graph }

function file(text: string, about: string): Example {
  const open = () => {
    const found = fromFile(text);
    if (!('machine' in found)) throw new Error('An example must be a machine.');
    return found.machine;
  };
  return { name: open().name, about, open };
}

export const EXAMPLES: Example[] = [
  { name: 'Small epidemic', about: 'Uses all eight parts: people get exposed, fall ill and recover.', open: epidemic },
  file(cold, 'The more people are ill, the higher the chance of catching it.'),
  file(weekly, 'A rate per day becomes a chance per week.'),
  file(bulbs, 'A day counter makes old bulbs fail more often.'),
  file(seasons, 'A custom node, with another one inside, makes a chance rise and fall over the year.'),
];
