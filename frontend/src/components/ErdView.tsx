import { useState, useRef, useMemo, useCallback } from "react";
import type { VisualizationPayload } from "../types";
import { formatCount } from "../utils";
import { Metric } from "./Metric";

type ErdTable = NonNullable<NonNullable<VisualizationPayload["erd"]>["tables"]>[number];
type ErdRelationship = NonNullable<NonNullable<VisualizationPayload["erd"]>["relationships"]>[number];
type DiagramPosition = { x: number; y: number; width: number; height: number; schema: string };
type SchemaLane = { schema: string; x: number; y: number; width: number; height: number; count: number };

function buildErdLayout(tables: ErdTable[], expanded: boolean): { width: number; height: number; positions: Map<string, DiagramPosition>; lanes: SchemaLane[] } {
  const cardWidth = 320;
  const baseHeight = 96;
  const rowGap = 56;
  const columnGap = 64;
  const columns = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(Math.max(tables.length, 1)))));
  const positions = new Map<string, DiagramPosition>();

  const lanes: SchemaLane[] = [];
  let y = 44;
  const groups = new Map<string, ErdTable[]>();
  for (const table of tables) {
    const schema = table.schema || "public";
    if (!groups.has(schema)) groups.set(schema, []);
    groups.get(schema)!.push(table);
  }
  for (const [schema, group] of groups) {
    const start = y;
    for (let i=0; i<group.length; i+=columns) {
      let tallest = 0;
      group.slice(i, i+columns).forEach((table, col) => {
        const count = table.columns?.length || 0;
        const shown = expanded ? count : Math.min(count, 8);
        const height = Math.max(baseHeight, 66 + shown * 26 + (count>shown ? 22 : 0));
        positions.set(table.id, {x: 36 + col * (cardWidth + columnGap), y, width:cardWidth, height, schema});
        tallest = Math.max(tallest, height);
      });
      y += tallest + rowGap;
    }
    lanes.push({schema, x:18, y:start-30, width:36+Math.min(group.length,columns)*(cardWidth+columnGap)-columnGap,
                height:y-start-rowGap+48, count:group.length});
    y+=24;
  }
  return {width: 110 + columns * cardWidth + (columns-1)*columnGap, height: y, positions, lanes};
}

function connectorPath(source: DiagramPosition, target: DiagramPosition, index: number): string {
  const sourceX = source.x > target.x ? source.x : source.x + source.width;
  const sourceY = source.y + 36 + (index % 4) * 8;
  const targetX = source.x > target.x ? target.x + target.width : target.x;
  const targetY = target.y + 36 + (index % 4) * 8;
  const midX = sourceX + (targetX - sourceX) / 2;

  if (source.x === target.x) {
    const loopX = source.x + source.width + 40 + (index % 5) * 12;
    return `M ${sourceX} ${sourceY} C ${loopX} ${sourceY}, ${loopX} ${targetY}, ${target.x + target.width} ${targetY}`;
  }
  return `M ${sourceX} ${sourceY} C ${midX} ${sourceY}, ${midX} ${targetY}, ${targetX} ${targetY}`;
}

function downloadSvg(svg: SVGSVGElement | null, filename: string): void {
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = `
    .erd-link{fill:none;stroke:#2563eb;stroke-width:1.8;opacity:.75}.erd-link.highlighted{stroke:#2563eb;stroke-width:2.8;opacity:1}.erd-link.dimmed,.erd-link-label.dimmed,.erd-table-node.dimmed{opacity:.18}.erd-link-label{fill:#64748b;font:10px Consolas,monospace;paint-order:stroke;stroke:#f8fafc;stroke-width:4px}.svg-arrow{fill:#2563eb}.schema-lane{fill:#dbeafe;stroke:#93c5fd;opacity:.22}.schema-lane-label{fill:#334155;font:800 11px Segoe UI,sans-serif}.erd-table-box{fill:#fff;stroke:#cbd5e1;stroke-width:1.2}.erd-table-head{fill:#2563eb}.erd-table-title{fill:#fff;font:700 13px Segoe UI,sans-serif}.erd-schema-badge{fill:rgba(255,255,255,.82);font:600 10px Segoe UI,sans-serif}.erd-column{fill:#0f172a;font:600 11.5px Segoe UI,sans-serif}.erd-badge-pk{fill:#f59e0b;font:800 9.5px Segoe UI,sans-serif}.erd-badge-fk{fill:#6366f1;font:800 9.5px Segoe UI,sans-serif}.erd-column-type-svg,.erd-more,.erd-column-flag{fill:#64748b;font:10.5px Consolas,monospace}
  `;
  clone.prepend(style);
  const text = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 400);
}

export function ErdView({ visualization, filter = "", onSelect }: { onSelect:(id:string)=>void; visualization: VisualizationPayload | null; filter?: string }) {
  const [schemaFilter, setSchemaFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [hoveredRelIndex, setHoveredRelIndex] = useState<number | null>(null);
  const [showAllColumns, setShowAllColumns] = useState<boolean>(false);
  const [showMiniMap, setShowMiniMap] = useState<boolean>(false);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(0.95);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const svgContainerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const allTables = visualization?.erd?.tables || [];
  const allRelationships = visualization?.erd?.relationships || [];

  const availableSchemas = useMemo(() => Array.from(new Set(allTables.map((t) => t.schema || "public"))).sort(), [allTables]);

  const visibleTables = useMemo(() => {
    let result = allTables;
    if (schemaFilter !== "all") result = result.filter((t) => (t.schema || "public") === schemaFilter);
    const query = (searchQuery || filter).trim().toLowerCase();
    if (query) {
      const directIds = new Set(
        result
          .filter((t) =>
            [t.id, t.label, t.schema, t.full_name].some((val) => String(val || "").toLowerCase().includes(query)) ||
            (t.columns || []).some((c) => c.name.toLowerCase().includes(query) || String(c.data_type || "").toLowerCase().includes(query))
          )
          .map((t) => t.id)
      );
      const connectedIds = new Set(directIds);
      allRelationships.forEach((rel) => {
        if (directIds.has(rel.source_table)) connectedIds.add(rel.target_table);
        if (directIds.has(rel.target_table)) connectedIds.add(rel.source_table);
      });
      result = result.filter((t) => connectedIds.has(t.id));
    }
    return result.slice(0, 100);
  }, [allTables, allRelationships, schemaFilter, searchQuery, filter]);

  const visibleIds = useMemo(() => new Set(visibleTables.map((t) => t.id)), [visibleTables]);
  const visibleRelationships = useMemo(() => allRelationships.filter((rel) => visibleIds.has(rel.source_table) && visibleIds.has(rel.target_table)), [allRelationships, visibleIds]);
  const layout = useMemo(() => buildErdLayout(visibleTables, showAllColumns), [visibleTables, showAllColumns]);
  const connectedTableIds = useMemo(() => {
    if (!selectedTableId) return new Set<string>();
    const ids = new Set<string>([selectedTableId]);
    visibleRelationships.forEach((rel) => {
      if (rel.source_table === selectedTableId) ids.add(rel.target_table);
      if (rel.target_table === selectedTableId) ids.add(rel.source_table);
    });
    return ids;
  }, [selectedTableId, visibleRelationships]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".erd-floating-controls") || (e.target as HTMLElement).closest(".erd-toolbar-controls") || (e.target as HTMLElement).closest(".erd-minimap")) return;
    setIsPanning(true);
    dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning) return;
    setPan({ x: e.clientX - dragStartRef.current.x, y: e.clientY - dragStartRef.current.y });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning) return;
    setIsPanning(false);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignored */ }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const zoomFactor = 1 - e.deltaY * 0.0012;
    setZoom((prev) => Math.min(2.5, Math.max(0.2, Number((prev * zoomFactor).toFixed(3)))));
  };

  const focusDiagramPoint = (x: number, y: number) => {
    const containerWidth = svgContainerRef.current?.clientWidth || 800;
    const containerHeight = svgContainerRef.current?.clientHeight || 600;
    setPan({ x: containerWidth / 2 - x * zoom, y: containerHeight / 2 - y * zoom });
  };

  const handleMiniMapClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    focusDiagramPoint(((event.clientX - rect.left) / rect.width) * layout.width, ((event.clientY - rect.top) / rect.height) * layout.height);
  };

  const handleZoomIn = () => setZoom((prev) => Math.min(2.5, Number((prev + 0.15).toFixed(2))));
  const handleZoomOut = () => setZoom((prev) => Math.max(0.2, Number((prev - 0.15).toFixed(2))));
  const handleResetZoom = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const handleFitToScreen = useCallback(() => {
    if (!svgContainerRef.current) return;
    const containerWidth = svgContainerRef.current.clientWidth || 800;
    const containerHeight = svgContainerRef.current.clientHeight || 600;
    const optimalScale = Math.min(1.2, Math.max(0.25, Math.min((containerWidth - 64) / layout.width, (containerHeight - 64) / layout.height)));
    setZoom(Number(optimalScale.toFixed(2)));
    setPan({ x: Math.max(0, (containerWidth - layout.width * optimalScale) / 2), y: Math.max(0, (containerHeight - layout.height * optimalScale) / 2) });
  }, [layout]);

  if (!allTables.length) return <div className="diagram-wrap empty-state">ERD is not ready.</div>;

  const hiddenCount = allTables.length - visibleTables.length;
  const exportName = `erd_${schemaFilter === "all" ? "all_schemas" : schemaFilter}.svg`;

  return (
    <div className="diagram-wrap erd-diagram-wrap">
      <div className="viz-stat-row">
        <Metric label="Visible Tables" value={formatCount(visibleTables.length)} />
        <Metric label="FK Relationships" value={formatCount(visibleRelationships.length)} />
        <Metric label="Total Tables" value={formatCount(allTables.length)} />
        <Metric label="Schemas" value={formatCount(availableSchemas.length || 1)} />
      </div>

      <div className="diagram-toolbar">
        <div className="erd-toolbar-controls">
          <select aria-label="Filter schema" className="erd-schema-select" value={schemaFilter} onChange={(e) => setSchemaFilter(e.target.value)}>
            <option value="all">All Schemas ({availableSchemas.length})</option>
            {availableSchemas.map((schema) => <option key={schema} value={schema}>schema: {schema}</option>)}
          </select>
          <input aria-label="Find table or column" className="erd-search-input" type="text" placeholder="Search table or column..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          <button className={`tool-button ${showAllColumns ? "active" : ""}`} onClick={() => setShowAllColumns(!showAllColumns)}>{showAllColumns ? "Compact Columns" : "Show All Columns"}</button>
          <button className="tool-button" onClick={() => setShowMiniMap((value) => !value)}>{showMiniMap ? "Hide Mini-map" : "Show Mini-map"}</button>
          <button className="tool-button primary" onClick={() => downloadSvg(svgRef.current, exportName)}>Export SVG</button>
        </div>
        <div>
          {selectedTableId && <button className="tool-button" onClick={() => setSelectedTableId(null)}>Clear Table Focus</button>}
          {hiddenCount > 0 && <strong> {formatCount(hiddenCount)} tables hidden for readability</strong>}
        </div>
      </div>

      {visibleTables.length===0 && <p role="status">No matching tables. Clear search or change schema.</p>}
      {selectedTableId && visibleIds.has(selectedTableId) && <div className="notice">
        <strong>{selectedTableId}</strong>
        {visibleRelationships.filter(r=>r.source_table===selectedTableId || r.target_table===selectedTableId).map((r,i)=>{
          const outgoing = r.source_table===selectedTableId;
          const id = outgoing ? r.target_table : r.source_table;
          return <button key={i} className="tool-button" onClick={()=>setSelectedTableId(id)}>{outgoing?"References":"Used by"} {id}</button>;
        })}
        <button className="tool-button" onClick={()=>onSelect(selectedTableId)}>Inspect SQL</button>
      </div>}
      <div className="erd-canvas-container" ref={svgContainerRef}>
        <div className={`svg-canvas ${isPanning ? "is-panning" : ""}`} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onWheel={handleWheel}>
          <svg ref={svgRef} className="erd-svg" viewBox={`0 0 ${layout.width} ${layout.height}`} role="group" aria-label="Entity relationship diagram">
            <defs>
              <marker id="erd-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L9,3 z" className="svg-arrow" /></marker>
              <marker id="erd-arrow-active" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L9,3 z" className="svg-arrow highlighted" /></marker>
            </defs>

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              <g className="schema-lane-layer">
                {layout.lanes.map((lane) => (
                  <g key={lane.schema}>
                    <rect className="schema-lane" x={lane.x} y={lane.y} width={lane.width} height={lane.height} rx="18" />
                    <text className="schema-lane-label" x={lane.x + 14} y={lane.y + 18}>{lane.schema} ({lane.count})</text>
                  </g>
                ))}
              </g>

              <g className="relationship-layer">
                {visibleRelationships.map((relationship, index) => {
                  const source = layout.positions.get(relationship.source_table);
                  const target = layout.positions.get(relationship.target_table);
                  if (!source || !target) return null;
                  const path = connectorPath(source, target, index);
                  const labelX = (source.x + target.x + source.width) / 2;
                  const labelY = (source.y + target.y) / 2 - 8;
                  const isSelected = selectedTableId !== null && (relationship.source_table === selectedTableId || relationship.target_table === selectedTableId);
                  const isDimmed = selectedTableId !== null && !isSelected;
                  const isHovered = hoveredRelIndex === index;
                  return (
                    <g key={`${relationship.source_table}-${relationship.target_table}-${index}`} onMouseEnter={() => setHoveredRelIndex(index)} onMouseLeave={() => setHoveredRelIndex(null)} style={{ cursor: "pointer" }}>
                      <path d={path} className={`erd-link ${isSelected || isHovered ? "highlighted" : ""} ${isDimmed ? "dimmed" : ""}`} markerEnd={isSelected || isHovered ? "url(#erd-arrow-active)" : "url(#erd-arrow)"} />
                      <text x={labelX} y={labelY} className={`erd-link-label ${isDimmed ? "dimmed" : ""}`}>{relationship.constraint_name || "FK"}</text>
                    </g>
                  );
                })}
              </g>

              <g className="table-layer">
                {visibleTables.map((table) => {
                  const position = layout.positions.get(table.id);
                  if (!position) return null;
                  const isSelected = selectedTableId === table.id;
                  const isConnected = selectedTableId !== null && connectedTableIds.has(table.id);
                  const isDimmed = selectedTableId !== null && !isSelected && !isConnected;
                  const columnLimit = showAllColumns ? (table.columns?.length || 0) : 8;
                  const columns = (table.columns || []).slice(0, columnLimit);
                  const remainingCount = (table.columns?.length || 0) - columns.length;
                  return (
                    <g role="button" tabIndex={0} aria-pressed={isSelected} aria-label={"Focus " + table.id}
                      onKeyDown={e=>{if(e.key==="Enter" || e.key===" "){e.preventDefault();setSelectedTableId(isSelected?null:table.id);}}}
                      className={`erd-table-node ${isSelected ? "selected" : ""} ${isConnected ? "connected" : ""} ${isDimmed ? "dimmed" : ""}`} key={table.id} transform={`translate(${position.x}, ${position.y})`} onClick={() => setSelectedTableId((curr) => (curr === table.id ? null : table.id))}>
                      <rect className="erd-table-box" width={position.width} height={position.height} />
                      <rect className="erd-table-head" width={position.width} height={42} />
                      <text x="14" y="19" className="erd-schema-badge">{table.schema || "public"}</text>
                      <text x="14" y="34" className="erd-table-title">{table.label || table.full_name || table.id}</text>
                      {columns.map((column, index) => {
                        const nullable = "nullable" in column ? column.nullable : !("not_null" in column && column.not_null);
                        return (
                          <g key={`${table.id}-${column.name}`} transform={`translate(14, ${62 + index * 26})`}>
                            {column.primary_key && <text className="erd-badge-pk" x="0" y="0">PK</text>}
                            {column.foreign_key && !column.primary_key && <text className="erd-badge-fk" x="0" y="0">FK</text>}
                            <text className="erd-column" x={column.primary_key || column.foreign_key ? 22 : 0} y="0">{column.name.length>18?column.name.slice(0,17)+"…":column.name}<title>{column.name}</title></text>
                            {!nullable && <text className="erd-column-flag" x={position.width - 135} y="0">NN</text>}
                            <text className="erd-column-type-svg" x={position.width - 28} y="0" textAnchor="end">{(column.data_type || "").slice(0,15)}<title>{column.data_type}</title></text>
                          </g>
                        );
                      })}
                      {remainingCount > 0 && <text x="14" y={position.height - 12} className="erd-more">+{remainingCount} more columns</text>}
                    </g>
                  );
                })}
              </g>
            </g>
          </svg>
        </div>

        {showMiniMap && (
          <div className="erd-minimap">
            <div className="erd-minimap-title">Mini-map</div>
            <svg viewBox={`0 0 ${layout.width} ${layout.height}`} onClick={handleMiniMapClick}>
              {layout.lanes.map((lane) => <rect key={lane.schema} className="minimap-lane" x={lane.x} y={lane.y} width={lane.width} height={lane.height} rx="18" />)}
              {visibleRelationships.map((rel, index) => {
                const source = layout.positions.get(rel.source_table);
                const target = layout.positions.get(rel.target_table);
                return source && target ? <path key={index} className="minimap-link" d={connectorPath(source, target, index)} /> : null;
              })}
              {visibleTables.map((table) => {
                const pos = layout.positions.get(table.id);
                return pos ? <rect key={table.id} className={`minimap-node ${selectedTableId === table.id ? "selected" : ""}`} x={pos.x} y={pos.y} width={pos.width} height={pos.height} rx="12" /> : null;
              })}
            </svg>
          </div>
        )}

        <div className="erd-floating-controls">
          <button className="erd-control-btn" onClick={handleZoomOut} title="Zoom Out">-</button>
          <span className="erd-zoom-level">{Math.round(zoom * 100)}%</span>
          <button className="erd-control-btn" onClick={handleZoomIn} title="Zoom In">+</button>
          <button className="erd-control-btn" onClick={handleFitToScreen} title="Fit to Screen">Fit</button>
          <button className="erd-control-btn" onClick={handleResetZoom} title="Reset to 100%">1:1</button>
        </div>
      </div>
    </div>
  );
}
