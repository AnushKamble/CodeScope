// Group cycles before assigning dependency levels. This keeps circular imports
// together and makes the direction of the remaining edges easier to follow.
export function architecturePositions(nodes, edges) {
  const ids = nodes.map((node) => node.id).sort((a, b) => a.localeCompare(b));
  const outgoing = new Map(ids.map((id) => [id, new Set()]));
  const incoming = new Map(ids.map((id) => [id, new Set()]));
  for (const { source, target } of edges) {
    if (!outgoing.has(source) || !incoming.has(target)) continue;
    outgoing.get(source).add(target);
    incoming.get(target).add(source);
  }

  // Tarjan's strongly connected components.
  let nextIndex = 0;
  const index = new Map(), low = new Map(), stack = [], onStack = new Set();
  const components = [];
  function visit(id) {
    index.set(id, nextIndex);
    low.set(id, nextIndex++);
    stack.push(id);
    onStack.add(id);
    for (const target of [...outgoing.get(id)].sort()) {
      if (!index.has(target)) {
        visit(target);
        low.set(id, Math.min(low.get(id), low.get(target)));
      } else if (onStack.has(target)) {
        low.set(id, Math.min(low.get(id), index.get(target)));
      }
    }
    if (low.get(id) === index.get(id)) {
      const members = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        members.push(member);
      } while (member !== id);
      components.push(members.sort());
    }
  }
  for (const id of ids) if (!index.has(id)) visit(id);

  const componentOf = new Map();
  components.forEach((members, i) => members.forEach((id) => componentOf.set(id, i)));
  const successors = components.map(() => new Set());
  const indegree = components.map(() => 0);
  for (const [source, targets] of outgoing) {
    for (const target of targets) {
      const a = componentOf.get(source), b = componentOf.get(target);
      if (a !== b && !successors[a].has(b)) {
        successors[a].add(b);
        indegree[b] += 1;
      }
    }
  }
  const level = components.map(() => 0);
  const queue = indegree.flatMap((count, i) => count === 0 ? [i] : []);
  for (let i = 0; i < queue.length; i += 1) {
    const a = queue[i];
    for (const b of successors[a]) {
      level[b] = Math.max(level[b], level[a] + 1);
      indegree[b] -= 1;
      if (indegree[b] === 0) queue.push(b);
    }
  }
  const columns = [];
  for (const id of ids) {
    const col = level[componentOf.get(id)];
    (columns[col] ||= []).push(id);
  }

  // Order each level near its neighbors to reduce crossing import lines.
  const order = new Map();
  function measure() {
    columns.forEach((col) => col.forEach((id, i) => order.set(id, i - (col.length - 1) / 2)));
  }
  measure();
  function reorder(col, neighbors, otherLevel) {
    const scores = new Map(col.map((id) => {
      const related = [...neighbors.get(id)].filter((n) => level[componentOf.get(n)] === otherLevel);
      const score = related.length
        ? related.reduce((sum, n) => sum + order.get(n), 0) / related.length
        : order.get(id);
      return [id, score];
    }));
    col.sort((a, b) => scores.get(a) - scores.get(b) || a.localeCompare(b));
    measure();
  }
  for (let pass = 0; pass < 3; pass += 1) {
    for (let col = 1; col < columns.length; col += 1) reorder(columns[col], incoming, col - 1);
    for (let col = columns.length - 2; col >= 0; col -= 1) reorder(columns[col], outgoing, col + 1);
  }
  const positions = new Map();
  columns.forEach((col, x) => col.forEach((id, y) => positions.set(id, {
    x: x * 220,
    y: (y - (col.length - 1) / 2) * 100
  })));
  return positions;
}
