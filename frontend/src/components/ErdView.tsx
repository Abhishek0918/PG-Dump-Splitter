import { useState, useRef, useMemo, useCallback, useLayoutEffect } from "react";
import type { VisualizationPayload } from "../types";
import { formatCount } from "../utils";
import { Metric } from "./Metric";

import { adjacency, connector, displayColumns, layoutGraph } from "./graphLayout";

function downloadSvg(svg: SVGSVGElement | null, filename: string): void {
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelector("[data-diagram]")?.removeAttribute("transform");
  clone.setAttribute("viewBox", svg.dataset.bounds!);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = `.graph-port{fill:#009b8b}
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

export function ErdView({ visualization, filter = "", onSelect, directed = false, objects = false }: { objects?:boolean; directed?:boolean;  onSelect:(id:string)=>void; visualization: VisualizationPayload | null; filter?: string }) {
  const [schemaFilter, setSchemaFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);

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

  const [center, setCenter] = useState("");
  const [whole, setWhole] = useState(false);
  const [page, setPage] = useState(0);
  const matches = useMemo(() => {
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
      result = result.filter(t => connectedIds.has(t.id)).sort((a,b) => Number(directIds.has(b.id)) - Number(directIds.has(a.id)));
    }
    return result;
  }, [allTables, allRelationships, schemaFilter, searchQuery, filter]);

  const neighbors = useMemo(() => adjacency(matches, allRelationships), [matches, allRelationships]);
  const hub = neighbors.has(center) ? center : (searchQuery || filter)
    ? matches[0]?.id : matches.reduce((best, t) => neighbors.get(t.id)!.size > (neighbors.get(best)?.size ?? -1) ? t.id : best, "");
  const nearby = useMemo(() => [...(neighbors.get(hub) || [])].sort(), [neighbors, hub]);
  const local = matches.length > 12 && !whole;
  const pageSize = 3;
  const last = Math.max(0, Math.ceil(nearby.length / pageSize) - 1);
  const current = Math.min(page, last);
  const visibleTables = useMemo(() => {
    if (!local) return matches;
    const ids = new Set([hub, ...nearby.slice(current * pageSize, (current + 1) * pageSize)]);
    return matches.filter(t => ids.has(t.id));
  }, [matches, local, hub, nearby, current]);
  const visibleIds = useMemo(() => new Set(visibleTables.map((t) => t.id)), [visibleTables]);
  const visibleRelationships = useMemo(() => allRelationships.filter((rel) => visibleIds.has(rel.source_table) && visibleIds.has(rel.target_table)), [allRelationships, visibleIds]);
  const layout = useMemo(() => layoutGraph(visibleTables, visibleRelationships, showAllColumns, directed, hub), [visibleTables, visibleRelationships, showAllColumns, directed, hub]);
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
    if ((e.target as Element).closest(".erd-table-node") || (e.target as HTMLElement).closest(".erd-floating-controls") || (e.target as HTMLElement).closest(".erd-toolbar-controls") || (e.target as HTMLElement).closest(".erd-minimap")) return;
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
    setZoom((prev) => Math.min(2.5, Math.max(0.001, Number((prev * zoomFactor).toFixed(3)))));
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
  const handleZoomOut = () => setZoom((prev) => Math.max(0.001, Number((prev - 0.15).toFixed(2))));
  const handleResetZoom = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const handleFitToScreen = useCallback(() => {
    if (!svgContainerRef.current) return;
    const containerWidth = svgContainerRef.current.clientWidth || 800;
    const containerHeight = svgContainerRef.current.clientHeight || 600;
    const optimalScale = Math.min(1.2, Math.max(0.001, Math.min((containerWidth - 64) / layout.width, (containerHeight - 64) / layout.height)));
    setZoom(optimalScale);
    setPan({ x: Math.max(0, (containerWidth - layout.width * optimalScale) / 2), y: Math.max(0, (containerHeight - layout.height * optimalScale) / 2) });
  }, [layout]);

  useLayoutEffect(() => {
    handleFitToScreen();
    const resize = new ResizeObserver(handleFitToScreen);
    if (svgContainerRef.current) resize.observe(svgContainerRef.current);
    return () => resize.disconnect();
  }, [handleFitToScreen]);
  useLayoutEffect(() => {
    setSelectedTableId(null);
    setPage(0);
    setCenter("");
  }, [filter, searchQuery, schemaFilter]);
  // Keep SVG elements stable while panning or zooming.
  const layers = useMemo(() => ({
    edges: visibleRelationships.map((relationship, index) => {
        const source = layout.positions.get(relationship.source_table);
        const target = layout.positions.get(relationship.target_table);
        if (!source || !target) return null;
        const active = relationship.source_table === selectedTableId || relationship.target_table === selectedTableId;
        const dim = selectedTableId !== null && !active;
        const pairs = relationship.source_columns?.length ? relationship.source_columns : [undefined];
        return pairs.map((column, i) => {
          const key = relationship.target_columns?.[i];
          const edge = directed ? connector(target, source, key, column) : connector(source, target, column, key);
          const label = objects ? relationship.target_table+" → "+relationship.source_table : [relationship.constraint_name, relationship.source_table + "." + (column || "FK") + " → " + relationship.target_table + "." + (key || "PK")].filter(Boolean).join(" · ");
          return <g key={index+"-"+i} className={dim?"edge-muted":""}>
            <title>{label}</title>
            <path d={edge.path} className={`erd-link ${active ? "highlighted" : ""}`}/>
            <circle className="graph-port" cx={edge.x} cy={edge.y} r="5"/>
            <circle className="graph-port" cx={edge.end} cy={edge.bottom} r="5"/>
            {directed && <path className="graph-port" d="M-15,-6 L-3,0 L-15,6Z" transform={`translate(${edge.end},${edge.bottom}) scale(${edge.end > edge.x ? 1 : -1},1)`}/>}
          </g>;
        });
      }),
    tables: visibleTables.map((table) => {
        const position = layout.positions.get(table.id);
        if (!position) return null;
        const isSelected = selectedTableId === table.id;
        const isConnected = selectedTableId !== null && connectedTableIds.has(table.id);
        const isDimmed = selectedTableId !== null && !isSelected && !isConnected;
        const columns = displayColumns(table, showAllColumns);
        const remainingCount = (table.columns?.length || 0) - columns.length;
        return (
          <g role="button" tabIndex={0} aria-pressed={isSelected} aria-label={"Focus " + table.id}
            onKeyDown={e=>{if(e.key==="Enter" || e.key===" "){e.preventDefault();setSelectedTableId(isSelected?null:table.id);}}}
            className={`erd-table-node ${isSelected ? "selected" : ""} ${isConnected ? "connected" : ""} ${isDimmed ? "dimmed" : ""}`} key={table.id} transform={`translate(${position.x}, ${position.y})`} onClick={() => setSelectedTableId((curr) => (curr === table.id ? null : table.id))}>
            <rect className="erd-table-box" width={position.width} height={position.height} />
            <rect className="erd-table-head" width={position.width} height={42} />
            <text x="14" y="19" className="erd-schema-badge">{table.schema || "public"}</text>
            <text x="14" y="34" className="erd-table-title">{table.label.length > 36 ? table.label.slice(0,35)+"…" : table.label}<title>{table.id}</title></text>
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
      }),
  }), [layout, visibleRelationships, visibleTables, connectedTableIds, selectedTableId, directed, objects, showAllColumns]);

  // Mount wide graphs in small batches. Keep completed batches mounted on zoom.
  const [paint, setPaint] = useState({ layout, batch: 1 });
  const batch = paint.layout === layout ? paint.batch : 1;
  const drawing = layers.tables.length > batch * 20 || layers.edges.length > batch * 60;
  useLayoutEffect(() => {
    if (!drawing) return;
    const frame = requestAnimationFrame(() => setPaint({ layout, batch: batch + 1 }));
    return () => cancelAnimationFrame(frame);
  }, [layout, batch, drawing]);
  const diagram = useMemo(() => <>
    <g className="relationship-layer">{layers.edges.slice(0, batch * 60)}</g>
    <g className="table-layer">{layers.tables.slice(0, batch * 20)}</g>
  </>, [layers, batch]);
  if (!allTables.length) return <div className="diagram-wrap empty-state">ERD is not ready.</div>;

  const hiddenCount = allTables.length - visibleTables.length;
  const exportName = (directed ? "dependencies" : "erd") + `_${schemaFilter === "all" ? "all_schemas" : schemaFilter}.svg`;

  return (
    <div className="diagram-wrap erd-diagram-wrap">
      <div className="viz-stat-row">
        <Metric label={objects?"Visible objects":"Visible tables"} value={formatCount(visibleTables.length)} />
        <Metric label={objects?"Dependencies":"FK relationships"} value={formatCount(visibleRelationships.length)} />
        <Metric label={objects?"Total objects":"Total tables"} value={formatCount(allTables.length)} />
        <Metric label="Schemas" value={formatCount(availableSchemas.length || 1)} />
      </div>

      <div className="diagram-toolbar">
        <div className="erd-toolbar-controls">
          <select aria-label="Filter schema" className="erd-schema-select" value={schemaFilter} onChange={(e) => setSchemaFilter(e.target.value)}>
            <option value="all">All Schemas ({availableSchemas.length})</option>
            {availableSchemas.map((schema) => <option key={schema} value={schema}>schema: {schema}</option>)}
          </select>
          <input aria-label={objects?"Find object":"Find table or column"} className="erd-search-input" type="text" placeholder={objects?"Search objects...":"Search table or column..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          {!objects && <button className={`tool-button ${showAllColumns ? "active" : ""}`} onClick={() => setShowAllColumns(!showAllColumns)}>{showAllColumns ? "Compact Columns" : "Show All Columns"}</button>}
          <button className="tool-button" onClick={() => setShowMiniMap((value) => !value)}>{showMiniMap ? "Hide Mini-map" : "Show Mini-map"}</button>
          <button className="tool-button primary" disabled={drawing} onClick={() => downloadSvg(svgRef.current, exportName)}>{drawing ? "Drawing…" : "Export SVG"}</button>
        </div>
        <div>
          {selectedTableId && <button className="tool-button" onClick={() => setSelectedTableId(null)}>Clear focus</button>}
          {hiddenCount > 0 && <strong> {formatCount(hiddenCount)} {objects?"objects":"tables"} hidden</strong>}
        </div>
      </div>

      <div className="graph-scope">
        <strong>{directed ? "Prerequisites → dependents" : "Table relationships"}</strong>
        {matches.length > 12 && <>
          <select aria-label={objects?"Center object":"Center table"} value={hub} onChange={e=>{setCenter(e.target.value);setPage(0);setWhole(false);setSelectedTableId(null);}}>
            {matches.map(t=><option key={t.id} value={t.id}>{t.id}</option>)}
          </select>
          {local && last > 0 && <>
            <button className="tool-button" disabled={!current} onClick={()=>{setPage(current-1);setSelectedTableId(null);}}>Previous</button>
            <span>{current+1} / {last+1} · {nearby.length} neighbors</span>
            <button className="tool-button" disabled={current===last} onClick={()=>{setPage(current+1);setSelectedTableId(null);}}>Next</button>
          </>}
          <button className="tool-button" onClick={()=>{setWhole(!whole);setSelectedTableId(null);}}>{whole ? "Neighborhood" : "Show all matches"}</button>
        </>}
      </div>
      {visibleTables.length===0 && <p role="status">No matching tables. Clear search or change schema.</p>}
      {selectedTableId && visibleIds.has(selectedTableId) && <div className="notice graph-selection">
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
          <svg ref={svgRef} className="erd-svg" data-bounds={`0 0 ${layout.width} ${layout.height}`} role="group" aria-label={directed ? "Dependency hierarchy" : "Entity relationship diagram"}>
            <g data-diagram="" transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {diagram}
            </g>
          </svg>
        </div>

        {showMiniMap && (
          <div className="erd-minimap">
            <div className="erd-minimap-title">Mini-map</div>
            <svg viewBox={`0 0 ${layout.width} ${layout.height}`} onClick={handleMiniMapClick}>
              {visibleRelationships.map((rel, index) => {
                const source = layout.positions.get(rel.source_table);
                const target = layout.positions.get(rel.target_table);
                return source && target ? <path key={index} className="minimap-link" d={connector(source, target).path} /> : null;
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
