'use strict';
const g = require('../web/graph.js');

const commits = [
  { hash: 'a', parents: ['b', 'c'], refs: [{ name: 'main', kind: 'local', isHead: true }] },
  { hash: 'b', parents: ['d'], refs: [] },
  { hash: 'c', parents: ['d'], refs: [{ name: 'feat', kind: 'local' }] },
  { hash: 'd', parents: [], refs: [{ name: 'v1', kind: 'tag' }] },
];

const L = g.computeGraphLayout(commits, { headHash: 'a' });
console.log(JSON.stringify({
  nodes: L.nodes.map((n) => ({ hash: n.hash, col: n.col, isHead: n.isHead, isMerge: n.isMerge })),
  edgeCount: L.edges.length,
  width: L.width,
  height: L.height,
  colors: L.commitColors,
}, null, 2));

// Linear history: one lane, no curves.
const linear = [
  { hash: 'x', parents: ['y'], refs: [] },
  { hash: 'y', parents: [], refs: [] },
];
const L2 = g.computeGraphLayout(linear, {});
console.log('LINEAR cols:', L2.nodes.map((n) => n.col), 'edges:', L2.edges.length, 'maxCols:', L2.maxCols);

// Empty history must not throw.
const L3 = g.computeGraphLayout([], {});
console.log('EMPTY nodes:', L3.nodes.length, 'height:', L3.height);

// Octopus merge (3 parents).
const octopus = [
  { hash: 'm', parents: ['p1', 'p2', 'p3'], refs: [] },
  { hash: 'p1', parents: ['r'], refs: [] },
  { hash: 'p2', parents: ['r'], refs: [] },
  { hash: 'p3', parents: ['r'], refs: [] },
  { hash: 'r', parents: [], refs: [] },
];
const L4 = g.computeGraphLayout(octopus, {});
console.log('OCTOPUS maxCols:', L4.maxCols, 'nodes:', L4.nodes.length, 'edges:', L4.edges.length);

// Lanes must never overlap: every node in a distinct column for a given row.
const seen = new Set();
for (const n of L4.nodes) {
  const key = n.row + ':' + n.col;
  if (seen.has(key)) throw new Error('lane collision at ' + key);
  seen.add(key);
}
console.log('NO_LANE_COLLISION');
