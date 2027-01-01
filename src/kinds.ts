// The eight parts of a Markov chain machine, and what can be plugged into them. A custom node is a graph of these parts,
// and its inputs and outputs are drawn as ports inside it. There are no other nodes: connectors
// are the wires, and the chance of a connector belongs to the splitter it starts from.

export type Part = 'node' | 'splitter' | 'sensor' | 'dual' | 'adjuster' | 'pump' | 'source' | 'sink';
export type Kind = Part | 'custom' | 'input' | 'output';

/**
 * What runs through a wire.
 * things: a group that moves. number: a value that is sent. reading: a look at a part, which changes nothing.
 * pool: the group a pump takes things from. chance: what an adjuster sets.
 * any: things or numbers. A splitter passes on whatever comes in.
 */
export type WireType = 'things' | 'number' | 'reading' | 'pool' | 'chance' | 'any';

export const TYPES: Record<WireType, { name: string; color: string }> = {
  things: { name: 'Things', color: '#f2f4f7' },
  number: { name: 'Number', color: '#8fe35a' },
  reading: { name: 'Reading', color: '#4aa8ff' },
  pool: { name: 'Pool', color: '#f5b83d' },
  chance: { name: 'Chance', color: '#ff62cf' },
  any: { name: 'Things or number', color: '#9aa0a8' },
};

/** What a port of a custom node can carry. */
export type PortType = Exclude<WireType, 'any'>;
export const PORT_TYPES: PortType[] = ['things', 'number', 'reading', 'pool', 'chance'];

export interface Pin {
  id: string;
  dir: 'in' | 'out';
  type: WireType;
  label: string;
  /** what may be plugged in (inputs only) */
  accepts?: WireType[];
  /** takes more than one wire */
  many?: boolean;
  hint: string;
}

export interface KindSpec {
  name: string;
  color: string;
  /** corners of the shape in the explorer; 0 is a circle, below 0 is a custom node or a port */
  sides: number;
  outline?: boolean;
  what: string;
  keywords: string;
  pins: Pin[];
}

const input = (id: string, label: string, type: WireType, accepts: WireType[], hint: string, many = false): Pin => ({ id, dir: 'in', type, label, accepts, hint, many });
const output = (id: string, label: string, type: WireType, hint: string, many = false): Pin => ({ id, dir: 'out', type, label, hint, many });

const FLOW: WireType[] = ['things', 'number', 'any'];
const VALUE: WireType[] = ['number', 'any'];
const LOOK: WireType[] = ['reading', 'number'];

export const KINDS: Record<Kind, KindSpec> = {
  node: {
    name: 'Node', color: '#8d9db3', sides: 0,
    what: 'Holds a group of things. Each tick it sends all of them on.',
    keywords: 'group state things people pool compartment',
    pins: [
      input('in', 'In', 'things', FLOW, 'Arrivals. They join the group at the end of the tick.', true),
      output('out', 'Out', 'things', 'Sends the whole group on, every tick. Without a wire, it stays.'),
      output('pool', 'Pool', 'pool', 'Lets a pump take things out of this group.', true),
      output('read', 'Count', 'reading', 'How many things are here. For sensors and dual sensors.', true),
    ],
  },
  splitter: {
    name: 'Splitter', color: '#ef8a2c', sides: 3,
    what: 'Rolls the dice for each thing: it goes to A, or else to B.',
    keywords: 'split chance probability transition dice branch',
    pins: [
      input('in', 'In', 'any', FLOW, 'What gets split: things from a node, or a number from a sensor.', true),
      input('chance', 'Chance', 'chance', ['chance'], 'The chance of going to A. An adjuster can set it.'),
      output('read', 'Total', 'reading', 'How much came in on the tick before.', true),
      output('a', 'A', 'any', 'What passes the roll.'),
      output('b', 'B', 'any', 'All the rest.'),
    ],
  },
  sensor: {
    name: 'Sensor', color: '#22a7e6', sides: 5,
    what: 'Reads one number and sends it on, without changing anything.',
    keywords: 'read count measure watch',
    pins: [
      input('read', 'Reads', 'reading', LOOK, 'The part to look at.'),
      output('out', 'Value', 'number', 'The number it read on this tick.', true),
    ],
  },
  dual: {
    name: 'Dual Sensor', color: '#9a63ee', sides: 5,
    what: 'Reads two numbers and combines them with an equation.',
    keywords: 'math calculate add subtract multiply divide product proportion equation formula power log max min mod compare wave rate',
    pins: [
      input('a', 'A', 'reading', LOOK, 'The first number.'),
      input('b', 'B', 'reading', LOOK, 'The second number.'),
      output('out', 'Result', 'number', 'A and B combined.', true),
    ],
  },
  adjuster: {
    name: 'Adjuster', color: '#e6479f', sides: 4, outline: true,
    what: 'Sets the chance of a splitter while the machine runs.',
    keywords: 'chance modify control rate smooth',
    pins: [
      input('in', 'Signal', 'number', VALUE, 'The number that becomes a chance. Type one in, or plug in a wire.'),
      output('chance', 'Chance', 'chance', 'Plug this into the chance of a splitter.'),
    ],
  },
  pump: {
    name: 'Pump', color: '#2eaf58', sides: 4,
    what: 'Gets a number and moves that many things out of a node.',
    keywords: 'move take transfer pull',
    pins: [
      input('from', 'From', 'pool', ['pool'], 'The node to take things from.'),
      input('amount', 'Amount', 'number', VALUE, 'How many things to move. Never more than there are.', true),
      output('out', 'Out', 'things', 'The things that were moved.'),
      output('read', 'Moved', 'reading', 'How many things were moved on the tick before.', true),
    ],
  },
  source: {
    name: 'Source', color: '#cfc02a', sides: 6,
    what: 'Holds a setting and sends it out every tick.',
    keywords: 'setting constant value parameter input',
    pins: [output('out', 'Value', 'number', 'The setting.', true)],
  },
  sink: {
    name: 'Sink', color: '#dc4343', sides: 6,
    what: 'Adds up everything that flows in during a tick.',
    keywords: 'sum total collect end',
    pins: [
      input('in', 'In', 'any', FLOW, 'What to add up. Things that arrive here leave the machine.', true),
      output('read', 'Total', 'reading', 'The total of the tick before.', true),
    ],
  },
  custom: { name: 'Custom Node', color: '#4f6bd8', sides: -1, what: 'A graph of parts in one node.', keywords: '', pins: [] },
  input: { name: 'Input', color: '#5f6b7a', sides: -2, what: 'Something that comes into this custom node.', keywords: 'port in entry', pins: [] },
  output: { name: 'Output', color: '#5f6b7a', sides: -2, what: 'Something that goes out of this custom node.', keywords: 'port out exit result', pins: [] },
};

const ACCEPTS: Record<PortType, WireType[]> = { things: ['things', 'any'], number: VALUE, reading: LOOK, pool: ['pool'], chance: ['chance'] };
/** A pin of a custom node, or of a port inside it. */
export function portPin(id: string, dir: 'in' | 'out', type: PortType, label: string): Pin {
  const flows = type === 'things' || type === 'number';
  return dir === 'in' ? input(id, label, type, ACCEPTS[type], 'An input of this custom node.', flows) : output(id, label, type, 'An output of this custom node.', type !== 'things' && type !== 'chance');
}

/** The socket that a source gets when its value is shown on a custom node. */
export const VALUE_PIN = input('value', 'Value', 'number', VALUE, 'Type a number, or plug in a wire.');
export const PARTS = Object.keys(KINDS).slice(0, 8) as Part[];
