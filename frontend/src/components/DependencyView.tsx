import { ErdView } from "./ErdView";
import { useMemo, useState } from "react";
import type { VisualizationPayload } from "../types";
import { formatCount, iconText } from "../utils";
import { Metric } from "./Metric";

type ErdRelationship = NonNullable<NonNullable<VisualizationPayload["erd"]>["relationships"]>[number];

function buildFkDependencyTree(relationships: ErdRelationship[], filter: string): {
  parentCount: number;
  dependentTableCount: number;
  relationshipCount: number;
  parents: Array<{ table: string; children: Array<{ table: string; columns: string[]; targetColumns: string[]; constraint?: string | null }> }>;
} {
  const query = filter.trim().toLowerCase();
  const parents = new Map<string, Array<{ table: string; columns: string[]; targetColumns: string[]; constraint?: string | null }>>();
  relationships.forEach((relationship) => {
    const parent = relationship.target_table;
    const child = relationship.source_table;
    if (!parent || !child) return;
    if (query && ![parent, child, relationship.constraint_name, ...(relationship.source_columns || []), ...(relationship.target_columns || [])].some((value) => String(value || "").toLowerCase().includes(query))) {
      return;
    }
    const children = parents.get(parent) || [];
    children.push({
        table: child,
        columns: relationship.source_columns || [],
        targetColumns: relationship.target_columns || [],
        constraint: relationship.constraint_name,
    });
    parents.set(parent, children);
  });
  const rows = [...parents.entries()]
    .map(([table, children]) => ({ table, children: children.sort((a, b) => a.table.localeCompare(b.table)) }))
    .sort((a, b) => b.children.length - a.children.length || a.table.localeCompare(b.table));
  const dependentTables = new Set(rows.flatMap((row) => row.children.map((child) => child.table)));
  return {
    parentCount: rows.length,
    dependentTableCount: dependentTables.size,
    relationshipCount: rows.reduce((n,r)=>n+r.children.length,0),
    parents: rows,
  };
}

function buildDependentObjects(visualization: VisualizationPayload | null, objectType: string, filter: string): Array<{ id: string; type: string; dependsOn: string; dependencyCount: number }> {
  const nodes = new Map((visualization?.dependency_graph?.nodes || []).map((node) => [node.id, node]));
  const query = filter.trim().toLowerCase();
  const edges = (visualization?.dependency_graph?.edges || [])
    .map((edge) => {
      const dependentNode = nodes.get(edge.target);
      const dependencyNode = nodes.get(edge.source);
      return {
        id: edge.target,
        type: dependentNode?.type || "unknown",
        dependsOn: edge.source,
        dependencyFields: [edge.source, dependencyNode?.label, dependencyNode?.schema].map((value) => String(value || "").toLowerCase()),
        objectFields: [edge.target, dependentNode?.label, dependentNode?.schema, dependentNode?.type].map((value) => String(value || "").toLowerCase()),
      };
    })
    .filter((item) => item.type === objectType);

  const sourceMatchedEdges = query
    ? edges.filter((item) => item.dependencyFields.some((value) => value.includes(query)))
    : edges;
  const filteredEdges = query && sourceMatchedEdges.length
    ? sourceMatchedEdges
    : edges.filter((item) => !query || [...item.dependencyFields, ...item.objectFields].some((value) => value.includes(query)));

  const grouped = new Map<string, { id: string; type: string; dependencies: Set<string> }>();
  filteredEdges.forEach((edge) => {
    const row = grouped.get(edge.id) || { id: edge.id, type: edge.type, dependencies: new Set<string>() };
    if (edge.dependsOn) {
      row.dependencies.add(edge.dependsOn);
    }
    grouped.set(edge.id, row);
  });

  return [...grouped.values()]
    .map((row) => {
      const dependencies = [...row.dependencies].sort((a, b) => a.localeCompare(b));
      return {
        id: row.id,
        type: row.type,
        dependencyCount: dependencies.length,
        dependsOn: summarizeDependencies(dependencies),
      };
    })
    .sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
}

function summarizeDependencies(dependencies: string[]): string {
  if (!dependencies.length) return "unknown dependency";
  const visible = dependencies.slice(0, 3).join(", ");
  const remaining = dependencies.length - 3;
  return remaining > 0 ? `${visible} +${remaining} more` : visible;
}

export function DependencyView({ visualization, filter, onSelect }: { onSelect:(id:string)=>void; visualization: VisualizationPayload | null; filter: string }) {
  const [parentLimit, setParentLimit] = useState(12);
  const [childLimits, setChildLimits] = useState<Record<string, number>>({});
  const [objectMode, setObjectMode] = useState(false);
  const [query, setQuery] = useState("");
  const [objectType, setObjectType] = useState("views");
  const relationships = visualization?.erd?.relationships || [];
  const tableTree = useMemo(() => buildFkDependencyTree(relationships, query || filter), [relationships, query, filter]);
  const dependentObjects = useMemo(() => buildDependentObjects(visualization, objectType, query || filter), [visualization, objectType, query, filter]);
  const hierarchy = useMemo(() => {
    if (objectMode) {
      const graph = visualization?.dependency_graph;
      const nodes = new Map((graph?.nodes || []).map(node => [node.id, node]));
      const text = (query || filter).trim().toLowerCase();
      const edges = (graph?.edges || []).filter(e => nodes.has(e.source) &&
        nodes.get(e.target)?.type === objectType &&
        (!text || e.source.toLowerCase().includes(text) || e.target.toLowerCase().includes(text)));
      const ids = new Set(edges.flatMap(e => [e.source, e.target]));
      return {erd: {
        tables: [...ids].map(id => {
          const node = nodes.get(id)!;
          return {id, label:node.label || id, schema:node.schema, columns:[{name:node.type || "object"}]};
        }),
        relationships: edges.map(e => ({source_table:e.target, target_table:e.source})),
      }};
    }
    const ids = new Set(tableTree.parents.flatMap(row => [row.table, ...row.children.map(c=>c.table)]));
    return {erd: {
      tables: visualization?.erd?.tables?.filter(t=>ids.has(t.id)),
      relationships: relationships.filter(r=>ids.has(r.source_table) && ids.has(r.target_table))
    }};
  }, [tableTree, visualization, relationships, query, filter, objectType, objectMode]);
  const objectTypes = ["functions", "views", "constraints", "indexes", "triggers", "materialized_views", "policies", "sequences"];

  if (!visualization) {
    return <div className="diagram-wrap empty-state">Dependency graph is not ready.</div>;
  }

  return (
    <div className="diagram-wrap dependency-diagram-wrap">
      <input type="search" aria-label="Filter dependencies" placeholder="Filter by table, column or constraint" value={query} onChange={e=>setQuery(e.target.value)}/>
      <div className="graph-scope">
        <button className="tool-button" aria-pressed={!objectMode} onClick={()=>setObjectMode(false)}>Foreign keys</button>
        <button className="tool-button" aria-pressed={objectMode} onClick={()=>setObjectMode(true)}>Object dependencies</button>
        {objectMode && <select aria-label="Graph object type" value={objectType} onChange={e=>setObjectType(e.target.value)}>
          {objectTypes.map(type=><option key={type} value={type}>{type.replace("_"," ")}</option>)}
        </select>}
      </div>
      {hierarchy.erd.tables?.length
        ? <ErdView key={objectMode ? objectType : "fk"} objects={objectMode} directed visualization={hierarchy} onSelect={onSelect}/>
        : <p role="status">No matching connections in this dump. Try another filter or dependency type.</p>}
      <div className="viz-stat-row">
        <Metric label="Parent Tables" value={formatCount(tableTree.parentCount)} />
        <Metric label="Dependent Tables" value={formatCount(tableTree.dependentTableCount)} />
        <Metric label="FK Mappings" value={formatCount(tableTree.relationshipCount)} />
      </div>
      <div className="dependency-layout">
        <section className="dependency-panel">
          <div className="panel-title">
            <div>
              <h3>Foreign-Key Dependency Tree</h3>
              <p>Parent tables are referenced by child tables. Use Navigator search to focus a table.</p>
            </div>
          </div>
          {tableTree.parents.length ? (
            <div className="dependency-tree">
              {tableTree.parents.slice(0, parentLimit).map((parent) => (
                <article className="dependency-parent" key={parent.table}>
                  <div className="dependency-parent-head">
                    <button className="object-link" onClick={()=>onSelect(parent.table)}>{parent.table}</button>
                    <span>{formatCount(parent.children.length)} child tables</span>
                  </div>
                  <div className="dependency-children">
                    {parent.children.slice(0, childLimits[parent.table] ?? 20).map((child, index) => (
                      <div className="dependency-child" key={`${parent.table}-${child.table}-${index}`}>
                        <button className="object-link" onClick={()=>onSelect(child.table)}>{child.table}</button>
                        <small>{child.columns.join(", ") || "FK"} -&gt; {child.targetColumns.join(", ") || "PK"}</small>
                      </div>
                    ))}
                    {parent.children.length > (childLimits[parent.table] ?? 20) &&
                      <button className="tool-button" onClick={() => setChildLimits(prev => ({ ...prev, [parent.table]: (prev[parent.table] ?? 20) + 20 }))}>Show more children</button>}
                  </div>
                </article>
              ))}
              {tableTree.parents.length > parentLimit && <button className="tool-button" onClick={() => setParentLimit(n => n + 12)}>Show more parents</button>}
            </div>
          ) : (
            <div className="empty-state">No FK parent-child mappings found.</div>
          )}
        </section>
        <section className="dependency-panel">
          <div className="panel-title">
            <div>
              <h3>Other Dependent Objects</h3>
              <p>Objects that depend on tables or other database objects.</p>
            </div>
            <select aria-label="Dependent object type" value={objectType} onChange={(event) => setObjectType(event.target.value)}>
              {objectTypes.map((type) => <option key={type} value={type}>{type.replace("_", " ")}</option>)}
            </select>
          </div>
          <div className="dependent-object-list">
            {dependentObjects.length ? dependentObjects.slice(0, 140).map((item) => (
              <article className="dependent-object" key={item.id}>
                <span className={`tree-icon icon-${item.type}`}>{iconText(item.type)}</span>
                <div>
                  <button className="object-link" onClick={()=>onSelect(item.id)}>{item.id}</button>
                  <small>depends on {item.dependsOn}</small>
                </div>
              </article>
            )) : <div className="empty-state">No dependent {objectType.replace("_", " ")} found.</div>}
          </div>
        </section>
      </div>
    </div>
  );
}
