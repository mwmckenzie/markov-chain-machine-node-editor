# Markov Chain Machine Node Editor

Draw a machine, press Play, and watch things move through it. Groups of things pass from node to node, splitters roll the dice for each one, and sensors, pumps and adjusters let the machine react to itself. Eight simple parts are enough for an epidemic, a repair shop or a year of seasons.

**[Open the editor](https://mwmckenzie.github.io/markov-chain-machine-node-editor/)** · [Read this guide on the site](https://mwmckenzie.github.io/markov-chain-machine-node-editor/guide.html)

![A cold spreading through 1,000 people, on day 15. Healthy, ill and recovered people are nodes at the top; the parts below work out the chance of catching it. The panel at the right compares the three groups over time](public/docs/editor.png)

It runs in the browser, needs no account, and sends nothing anywhere. The machine is the one from [Markov Chain Sim Explorer v3](https://github.com/mwmckenzie/markov-chain-sim-explorer-v3). The editor works like the node graphs of Unreal Engine.

## Your first machine

1. **Right-click** the canvas, type `node` and press Enter. Do it again, so that you have two nodes.
2. Drag from **Out** of the first node to **In** of the second.
3. Type `100` into **Start** of the first node.
4. Click **Step**. The 100 things are now in the second node.

Now add a choice between them:

1. Drag from **Out** of the first node into empty space and pick **Splitter**.
2. Connect **A** to the second node, and **B** back to **In** of the first one.
3. Set the chance to `0.1`, click **Reset**, and then **Play**.

Each tick, which is one round of the machine, every thing in the first node has a chance of 10% to move on. The others go back and try again on the next one. That is a Markov chain.

To see something bigger, choose **File → Examples…**

## The eight parts

| Part | What it does | Sockets |
| --- | --- | --- |
| **Node** | Holds a group of things. Each tick it sends all of them on. Without a wire on Out, they stay. | In → Out, Pool, Count |
| **Splitter** | Rolls the dice for each thing: it goes to A, or else to B. | In, Chance → A, B, Total |
| **Sensor** | Reads one number and sends it on, without changing anything. | Reads → Value |
| **Dual Sensor** | Reads two numbers and combines them with an [equation](#equations). | A, B → Result |
| **Adjuster** | Sets the chance of a splitter while the machine runs. Type a number, or plug in a signal. | Signal → Chance |
| **Pump** | Gets a number and moves that many things out of a node, but never more than there are. | From, Amount → Out, Moved |
| **Source** | Holds a setting and sends it out every tick. | → Value |
| **Sink** | Adds up what flows in during one tick. On the next one it starts again. Things that arrive here leave the machine. | In → Total |

A splitter has one chance, because it has only two ways out: what doesn't go to A goes to B. For three ways, put another splitter behind the first one.

An adjuster can also **follow slowly, within limits**: it turns a range of signals into a range of chances, and moves there like a spring instead of jumping.

## Wires

Every socket has a type, which you can tell by its color and its shape. A wire only connects where it fits, and says why when it doesn't.

| Type | Looks like | What it carries |
| --- | --- | --- |
| **Things** | white arrow | a group that moves |
| **Number** | green circle | a value that is sent |
| **Reading** | blue lens, dashed wire | a look at a part, which changes nothing |
| **Pool** | gold diamond | the node that a pump takes things from |
| **Chance** | pink square | what an adjuster sets |

Splitters and sinks start out grey, because they take things as well as numbers. A splitter takes on the type of whatever you plug in.

Circles are fine as long as there is a node in them. Without one, things would go round forever within a single tick.

## Equations

A dual sensor combines its two numbers with one of these. If there is no answer, such as after dividing by 0, the result is 0.

| Equation | What it is good for |
| --- | --- |
| **A + B**, **A − B**, **A × B**, **A ÷ B** | sums, differences, rates and shares |
| **A ^ B** | growth and decay; 0.5 as B gives the square root |
| **A × ln B** | A times the natural logarithm of B |
| **log A, base B** | which power of B gives A; 100 and 10 give 2 |
| **Max(A, B)** | a lower limit: A never falls below B |
| **Min(A, B)** | an upper limit, such as the number of beds |
| **A > B** | a switch: 1 when A is larger, and 0 otherwise |
| **A mod B** | what is left after dividing, such as the day of the week |
| **Floor(A ÷ B)** | how many times B fits into A, such as full weeks |
| **Wave(A, B)** | swings between −1 and 1, once in every B steps of A: sin(2π × A ÷ B) |
| **Once in B tries** | the chance that something with the chance A happens at least once in B tries: 1 − (1 − A)^B |
| **Rate A over B** | the chance that something with the rate A happens within the time B: 1 − e^(−A × B) |

Use **Once in B tries** when you know a chance and count separate tries, such as contacts. Use **Rate A over B** when you know a rate and a length of time. Simply multiplying A and B goes wrong for large numbers: with 600 ill people and a chance of 0.002 each, it says 1.2, and the right answer is 0.7.

## Frames

A frame is a titled, colored box behind a group of parts. It keeps a large machine readable: from far away, the titles stay large enough to read. The machine runs exactly the same with and without frames.

| To do this | Do that |
| --- | --- |
| frame some parts | select them and press **C**, or right-click them and choose **Frame these parts** |
| draw an empty frame | press **C** with nothing selected |
| move a frame | drag its title bar; everything that is completely inside when you start comes along, other frames too |
| resize it | drag an edge or a corner; the parts stay where they are |
| rename it | double-click the title, or press **F2** |
| change its color | click the title bar and pick one in the panel at the right |
| remove it | **Delete**; the parts stay |

Right-click the title bar for the rest, such as **Fit to contents**, **Select contents** and **Delete with contents**. Inside a frame, the mouse does what it does everywhere else. To select a frame together with its parts, drag a box around all of it.

Frames also work in the node builder. There they belong to the custom node.

## Your own nodes

Whatever you build twice can become a node of its own, with a surface that shows only what matters. **New node +** opens the node builder.

![The node builder with a seasonal chance. Open eyes mark what is shown on the finished node, and the panel at the right has a preview and the list of values and sockets](public/docs/builder.png)

- **Click the eye** next to a value or a socket to show it on the finished node. The panel **Node surface** has a preview, and there you can rename, sort and hide what is shown.
- **Values become boxes.** Every copy has its own numbers. The number in the builder is the default, and **Default** brings it back.
- **Boxes with a socket** switch off when a wire is plugged in, and come back when it is unplugged.
- **Inputs and outputs** are ports for a wire that serves several parts inside. Give them a name and a type.
- **Save node** puts it into **My nodes**, ready for every machine. A change counts everywhere it is used.
- Nodes can contain other custom nodes, but never themselves.

### An example: a day counter

1. Click **New node +** and call it "Day counter".
2. Add a source with the value 1 and a node. Wire **Value** to **In**. The node keeps what it gets, so it grows by 1 a tick.
3. Click the eye next to the node's **Count**, and **Save node**.

Now any machine whose ticks are days can know which day it is. With **Wave(A, B)** and a source of 365, it becomes a season, and that can be a custom node too. The days are things as well, so they are included in **Things in nodes** at the top left.

## Examples

You find these under **File → Examples…**, and most of them as files in [`examples/`](examples).

| Example | What it shows |
| --- | --- |
| **Small epidemic** | All eight parts together. People get exposed, fall ill and recover, and the chance of infection falls as fewer people are left to infect. |
| **Once in B tries - catching a cold** | Every ill person is one more try, so B is the count of ill people. |
| **Rate A over B - weekly steps** | Each tick stands for a week: a rate of 0.1 per day becomes a chance of 0.503 per week. |
| **Rate A over B - light bulbs wearing out** | A day counter makes old bulbs fail more often. |
| **Seasons - a cold that comes back** | A custom node with a day counter inside. Its surface shows the average chance, the swing and the length of the year. |

## Running a machine

| Control | What it does |
| --- | --- |
| **Play** / **Pause** | runs at the chosen speed, from 0.5 to 60 steps a second |
| **Step** | runs one step, which is one tick or several at once |
| **Reset** | goes back to tick 0 and the numbers at the start |
| **At once** | how many ticks one step runs: 1, 7, 30, or any number up to 1,000 |
| **Stop at tick** | pauses there; 0 means never |
| **Same dice** | from the next reset, every run with the same number is the same |

Select a part to see its history as a chart. Select up to four to compare them. **Save as CSV** downloads the numbers.

You can edit while the machine runs. A setting counts from the next tick, a number typed into **Start** goes into the node at once, and groups that are on their way stay where they are.

### What a tick stands for

A tick is one round of the machine. By default it is just that: a tick, without a time. Click an empty spot on the canvas to change it in the panel at the right:

- **Counts in** is the name of a tick. Type any word, such as `pulse` or `turn`. Clear the box to go back to the usual name.
- **One tick stands for** a length of time, or no time. With a time, the time that has passed is shown below the counter.

The two don't depend on each other. Without a word of your own, a tick that stands for exactly one unit takes its name, such as day or week.

| Counts in | One stands for | The counter says |
| --- | --- | --- |
| tick | no time | Tick 190 |
| tick | 10 minutes | Tick 190, and below it 1 day 7 h 40 min |
| day | 1 day | Day 190 |
| pulse | no time | pulse 190 |

The counter, the chart, the tooltips and the CSV file all follow. This changes the labels, not the chances: a chance of 10% a day stays 10% when a tick becomes an hour. Every machine has its own setting. The node builder always counts in ticks, because a custom node can be used in any machine.

### What happens in a tick

1. **Look.** Every sensor reads its number, as it is at the start of the tick. For a splitter, pump or sink, that is the total of the tick before.
2. **React.** Sensors send their numbers on. Adjusters set their chances, and pumps take things out of nodes.
3. **Move.** Every node sends its whole group on. Splitters roll the dice.
4. **Arrive.** What arrives joins the next node, and is sent on with the next tick.

So nothing moves through more than one node a tick, and it makes no difference in which order you added the parts.

## Keys and mouse

| To do this | Do that |
| --- | --- |
| add a part | right-click, or drag it from the list at the left |
| connect | drag from one socket to another, or into empty space for a list of parts that fit |
| break wires | **Alt**+click a wire or a socket |
| move wires to another socket | **Ctrl**+drag the socket |
| move around, zoom | drag with the right button, turn the wheel |
| select several | drag a box around them |
| draw a [frame](#frames) around the selected parts | **C** |
| see what is selected, or everything | **F**, **Home** |
| rename a part or a frame, or open a custom node | double-click it |
| copy, cut, paste, duplicate, select all | **Ctrl**+**C**, **X**, **V**, **D**, **A** |
| undo, redo | **Ctrl**+**Z**, **Ctrl**+**Y** |
| save, open | **Ctrl**+**S**, **Ctrl**+**O** |
| play or pause, one step | **Space**, **.** |

Number boxes take percentages as well: `25%` becomes 0.25.

## Where your work is kept

Everything stays in your browser, on your computer. Every edit is kept as a draft, so a reload loses nothing. **Save** gives a machine a name, and **Open** lists the saved ones.

If you clear the data of the site, your machines are gone too. To back them up, share them, or move them to another browser, use **File → Export this machine**. The file includes all custom nodes that the machine uses. Custom nodes can be exported on their own as well: right-click one under **My nodes**.

## How it compares with the explorer

The engine is that of [Markov Chain Sim Explorer v3](https://github.com/mwmckenzie/markov-chain-sim-explorer-v3), with the same single-precision numbers. The tests load the explorer's whole network, 126 parts and 187 wires, and compare both engines over 300 days. When the parts act in the order of the explorer's list, every number is exactly the same.

A drawing has no such list, so the editor works out the order from the wires, and a chance always counts on the day it is set. In the explorer, some chances are set after the dice were rolled and count one day later. In the full epidemic model, that moves the curves by a few days and up to about 1% of the people.

## For developers

You need [Node.js](https://nodejs.org) 24 or newer.

```sh
npm install
npm run dev            # the editor, at http://localhost:5173
npm test               # unit tests
npm run build          # type check, and the site in dist/
npm run test:browser   # tests the built site in Chrome
```

It is written in TypeScript without a framework, and built with Vite.

| File | What it holds |
| --- | --- |
| `src/kinds.ts` | the eight parts, their sockets and the types of the wires |
| `src/ops.ts` | the equations |
| `src/graph.ts` | the drawn machine, the rules for connecting, custom nodes, and the file format |
| `src/frames.ts` | frames: their colors and sizes, and reading them from a file |
| `src/tick.ts` | what a tick is called, and the time it stands for |
| `src/machine.ts` | the engine |
| `src/store.ts` | what is kept in the browser |
| `src/editor.ts` | the canvas and the mouse |
| `src/details.ts`, `src/chart.ts` | the panel at the right |
| `src/main.ts` | tabs, saving, toolbar, running, keys |
| `guide.html`, `vite.config.ts` | the guide on the site, made from this README |

### Tests

- `tests/machine.test.ts`: every part, the dice (average and spread), editing while it runs, and the comparison with the explorer
- `tests/ops.test.ts`: every equation against a known answer
- `tests/graph.test.ts`: which sockets fit, custom nodes, files (damaged ones too), frames, and undo
- `tests/examples.test.ts`: the examples against the exact formulas
- `tests/tick.test.ts`: the names and times of ticks, and that they never change a number
- `tests/store.test.ts`: what the browser keeps
- `tests/browser.mjs`: the built site in Chrome, from the first node to export and import. With `SITE=<address>`, it tests a published site.

Every push to `main` runs all of them, and publishes the site if they pass.

### Good to know

- To add an equation, put it at the **end** of the list in `src/ops.ts`. Files refer to equations by their place in that list.
- The editor is made for a mouse and a large screen. It is tested in Chrome on a computer, not on phones or in other browsers.

## License

[GPL-3.0](LICENSE)
