import type { VisualizationPayload } from "../types";

export type Table = NonNullable<NonNullable<VisualizationPayload["erd"]>["tables"]>[number];
export type Link = NonNullable<NonNullable<VisualizationPayload["erd"]>["relationships"]>[number];
type Position = { x: number; y: number; width: number; height: number; rows: string[] };

export function adjacency(tables: Table[], links: Link[]) {
  const neighbors = new Map(tables.map(t => [t.id, new Set<string>()]));
  for (const {source_table: a, target_table: b} of links) {
    if (a === b || !neighbors.has(a) || !neighbors.has(b)) continue;
    neighbors.get(a)!.add(b);
    neighbors.get(b)!.add(a);
  }
  return neighbors;
}

export function displayColumns(table: Table, expanded: boolean) {
  const columns = table.columns || [];
  if (expanded || columns.length <= 8) return columns;
  const keys = columns.filter(c => c.primary_key || c.foreign_key);
  return [...keys, ...columns.filter(c => !c.primary_key && !c.foreign_key)].slice(0, 8);
}

// A breadth-first tree per connected component keeps cycles finite.
// ERD fans into a hub. Dependency levels run from prerequisites to dependents.
export function layoutGraph(tables: Table[], links: Link[], expanded: boolean, directed: boolean, focus: string) {
  const graph = adjacency(tables, links);
  const byId = new Map(tables.map(t => [t.id, t]));
  const children = new Map(tables.map(t => [t.id, new Set<string>()]));
  const parents = new Set<string>();
  const ports = new Map<string, Map<string, number>>();
  function notePort(id: string, other: string, name?: string) {
    const table = byId.get(id);
    if (!table || !name) return;
    const index = table.columns?.findIndex(c => c.name === name) ?? -1;
    if (index < 0) return;
    const portsHere = ports.get(id) ?? new Map<string, number>();
    portsHere.set(other, index);
    ports.set(id, portsHere);
  }
  for (const link of links) {
    children.get(link.target_table)?.add(link.source_table);
    notePort(link.target_table, link.source_table, link.target_columns?.[0]);
    notePort(link.source_table, link.target_table, link.source_columns?.[0]);
    if (link.target_table !== link.source_table) parents.add(link.source_table);
  }
  const roots = [...graph.keys()].sort((a, b) =>
    directed && parents.has(a) !== parents.has(b) ? Number(parents.has(a)) - Number(parents.has(b)) :
    a === focus ? -1 : b === focus ? 1 : graph.get(b)!.size - graph.get(a)!.size);
  const positions = new Map<string, Position>();
  const seen = new Set<string>();
  let width = 0, top = 30;
  for (const root of roots) {
    if (seen.has(root)) continue;
    const levels: string[][] = [[root]];
    seen.add(root);
    for (const level of levels) {
      const next: string[] = [];
      for (const id of level) {
        const row = ports.get(id);
        const adjacent = [...graph.get(id)!];
        if (row) adjacent.sort((a,b) => (row.get(a) ?? Infinity) - (row.get(b) ?? Infinity));
        for (const neighbor of adjacent) {
          if (!seen.has(neighbor)) {
            seen.add(neighbor);
            next.push(neighbor);
          }
        }
      }
      if (next.length) levels.push(next);
    }
    if (!directed) levels.reverse();
    // For directed graphs compute the longest prerequisite path. Retain
    // breadth-first ordering for cyclic portions instead of dropping nodes.
    if (directed) {
      const ids = levels.flat();
      const degree = new Map(ids.map(id => [id, 0]));
      const depth = new Map(ids.map(id => [id, 0]));
      for (const id of ids) for (const child of children.get(id)!) {
        if (child !== id) degree.set(child, degree.get(child)! + 1);
      }
      const ready = ids.filter(id => !degree.get(id));
      for (const id of ready) for (const child of children.get(id)!) {
        if (id === child) continue;
        depth.set(child, Math.max(depth.get(child)!, depth.get(id)! + 1));
        degree.set(child, degree.get(child)! - 1);
        if (!degree.get(child)) ready.push(child);
      }
      if (ready.length === ids.length) {
        levels.length = 0;
        for (const id of ready) (levels[depth.get(id)!] ??= []).push(id);
      }
    }
    const heights = levels.map((level, i) => {
      let y = 0;
      for (const id of level) {
        const table = byId.get(id)!;
        const rows = displayColumns(table, expanded).map(c => c.name);
        const height = Math.max(62, 56 + rows.length * 26 + ((table.columns?.length || 0) > rows.length ? 22 : 0));
        positions.set(id, {x: 30 + i * 430, y, width: 312, height, rows});
        y += height + 30;
      }
      return y - 30;
    });
    const tallest = Math.max(...heights);
    levels.forEach((level, i) => level.forEach(id => {
      positions.get(id)!.y += top + (tallest - heights[i]) / 2;
    }));
    width = Math.max(width, levels.length * 430 - 20);
    top += tallest + 46;
  }
  return {positions, width: Math.max(width, 1), height: top};
}

export function connector(a: Position, b: Position, source?: string, target?: string) {
  function port(p: Position, name?: string) {
    const i = name ? p.rows.indexOf(name) : -1;
    return p.y + (i >= 0 ? 58 + 26 * i : name ? p.height - 15 : 22);
  }
  const x = a.x > b.x ? a.x : a.x + a.width;
  const end = a.x >= b.x ? b.x + b.width : b.x;
  const y = port(a, source), bottom = port(b, target);
  const mid = a.x === b.x ? x + 54 : (x + end) / 2;
  const bend = Math.min(16, Math.abs(bottom - y) / 2);
  const dy = Math.sign(bottom - y) * bend;
  const before = mid + Math.sign(x - mid) * bend;
  const after = mid + Math.sign(end - mid) * bend;
  const path = a === b && y === bottom
    ? `M${x} ${y} c55 -45 55 45 0 0`
    : `M${x} ${y} H${before} Q${mid} ${y} ${mid} ${y+dy} V${bottom-dy} Q${mid} ${bottom} ${after} ${bottom} H${end}`;
  return {path, x, end, y, bottom};
}
