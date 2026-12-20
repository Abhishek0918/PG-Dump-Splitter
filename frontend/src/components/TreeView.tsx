import { memo, useState } from "react";
import type { TreeNode } from "../types";
import { iconText } from "../utils";

export const TreeView = memo(function TreeView({ node, selectedId, onSelect, empty }: { node?: TreeNode; selectedId?: string; onSelect: (objectId?: string) => void; empty: string }) {
  if (!node) return <div className="tree-wrap empty-state">{empty}</div>;
  return <div className="tree-wrap"><Branch node={node} root selectedId={selectedId} onSelect={onSelect}/></div>;
});

type BranchProps = {
  node: TreeNode;
  root?: boolean;
  selectedId?: string;
  onSelect: (objectId?: string) => void;
};

function Branch({node, root, selectedId, onSelect}: BranchProps) {
  const children = node.children || [];
  const [expanded, setExpanded] = useState(root || children.length <= 40);
  const [limit, setLimit] = useState(60);
  const folder = children.length > 0;
  const clickable = Boolean(node.object_id);
  const kind = node.icon || node.object_type || node.kind || node.type || "object";
  return (
    <div className={`tree-node ${root ? "root" : ""}`} key={`${node.path || node.object_id || node.name}-${root}`}>
      <button className={`tree-label ${clickable ? "clickable" : ""} ${clickable && selectedId === node.object_id ? "selected" : ""}`} title={node.name} tabIndex={clickable || folder ? 0 : -1} aria-expanded={folder ? expanded : undefined}
        onClick={() => {
          if (folder) setExpanded(!expanded);
          if (clickable) onSelect(node.object_id);
        }} type="button">
        {folder && <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>}
        <span className={`tree-icon icon-${kind}`}>{iconText(kind)}</span><strong>{node.name}</strong>{node.count !== undefined && <span className="tree-count">{node.count}</span>}{node.object_type && <span className="tree-tag">{node.object_type}</span>}
      </button>
      {expanded && children.slice(0, limit).map((child, i) =>
        <Branch key={child.object_id || child.path || child.name + i} node={child} selectedId={selectedId} onSelect={onSelect}/>
      )}
      {expanded && limit < children.length && (
        <button className="tool-button" onClick={() => setLimit(limit+60)}>Show more ({children.length-limit} remaining)</button>
      )}
    </div>
  );
}
