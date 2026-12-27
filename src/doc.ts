// The open machine: the graph, what is selected, undo and redo.
import { emptyGraph, findNode, removeNodes } from './graph';
import type { GNode, Graph } from './graph';

export class Doc {
  readonly selected = new Set<string>();
  wire: string | null = null;
  private undos: string[] = [];
  private redos: string[] = [];
  private held: string | null = null;

  /** `graph` is true when the machine itself changed, not just the selection. */
  constructor(private readonly changed: (graph: boolean) => void, public graph: Graph = emptyGraph()) {}

  node = (id: string): GNode | undefined => findNode(this.graph, id);
  get only(): GNode | undefined {
    return this.selected.size === 1 ? this.node([...this.selected][0]!) : undefined;
  }

  /** Changes the graph as one step that can be undone. */
  edit(change: (g: Graph) => void) {
    const before = this.held ?? JSON.stringify(this.graph);
    change(this.graph);
    if (this.held !== null) return;
    this.finish(before);
  }
  /** True while a number is being typed in. Unlike undo, that puts things into a node at once. */
  typing = false;
  type(change: (g: Graph) => void) {
    this.typing = true;
    try {
      this.edit(change);
    } finally {
      this.typing = false;
    }
  }
  /** Between hold and release, all changes count as one step. */
  hold() {
    this.held = JSON.stringify(this.graph);
  }
  release() {
    const before = this.held;
    this.held = null;
    if (before !== null) this.finish(before);
  }
  private finish(before: string) {
    if (before === JSON.stringify(this.graph)) return;
    this.undos.push(before);
    if (this.undos.length > 200) this.undos.shift();
    this.redos = [];
    this.tidy();
    this.changed(true);
  }

  get canUndo() { return this.undos.length > 0; }
  get canRedo() { return this.redos.length > 0; }
  undo = () => this.swap(this.undos, this.redos);
  redo = () => this.swap(this.redos, this.undos);
  private swap(from: string[], to: string[]) {
    const next = from.pop();
    if (next === undefined || this.held !== null) return;
    to.push(JSON.stringify(this.graph));
    this.graph = JSON.parse(next);
    this.tidy();
    this.changed(true);
  }

  private tidy() {
    for (const id of this.selected) if (!this.node(id)) this.selected.delete(id);
    if (!this.graph.wires.some((w) => w.id === this.wire)) this.wire = null;
  }

  select(ids: Iterable<string>, wire: string | null = null) {
    const next = [...ids];
    if (wire === this.wire && next.length === this.selected.size && next.every((id) => this.selected.has(id))) return;
    this.selected.clear();
    for (const id of next) this.selected.add(id);
    this.wire = wire;
    this.changed(false);
  }

  deleteSelected() {
    if (this.wire) this.edit((g) => { g.wires = g.wires.filter((w) => w.id !== this.wire); });
    else if (this.selected.size) this.edit((g) => removeNodes(g, new Set(this.selected)));
  }
}
