"use strict";

function completenessGraph(tables) {
  const container = el("div", undefined, "tuple-graph actions");
  container.dataset.projectGraph = JSON.stringify({kind: "completeness", tables});
  const dialog = el("dialog", undefined, "completeness-dialog");
  dialog.setAttribute("aria-label", "Completeness graph");
  const heading = el("div", undefined, "graph-dialog-heading");
  heading.append(el("h2", "Completeness graph"), button("Close graph", () => dialog.close()));
  const picker = el("select");
  const all = el("option", "All tables");
  all.value = "";
  picker.append(all);
  for (const table of tables) {
    const option = el("option", table.heading);
    option.value = table.heading;
    picker.append(option);
  }
  const label = el("label", "Graph table ");
  label.append(picker);
  const summary = el("p");
  summary.setAttribute("role", "status");
  const selectionStatus = el("p");
  selectionStatus.setAttribute("role", "status");
  const host = el("div", undefined, "table-scroll graph-scroll completeness-graph");
  const clear = button("Clear highlight", () => selectGraphNode());
  const focus = button("Show only connections", () => {
    focused = !focused;
    if (!focused) picker.value = "";
    draw();
  });
  const controls = el("div", undefined, "actions graph-dialog-controls");
  const zoomReadout = el("span", "100%");
  zoomReadout.setAttribute("aria-live", "polite");
  const zoomOut = button("Zoom out", () => setZoom(zoom / 1.25));
  const zoomIn = button("Zoom in", () => setZoom(zoom * 1.25));
  const reset = button("Reset view", () => {
    setZoom(1);
    host.scrollTo(0, 0);
  });
  controls.append(label, focus, clear, zoomOut, zoomReadout, zoomIn, reset);
  dialog.append(heading, controls, summary,
    el("p", "Drag to pan. Select a table to highlight its rows and field values. Select a value or object to highlight the rows and tables containing it."), selectionStatus, host);
  container.append(button("Open completeness graph", () => {
    dialog.showModal();
    if (!host.firstChild) draw();
  }, "primary"), dialog);
  let currentGraph;
  let selectedNode;
  let focused = false;
  let zoom = 1;
  let drag;
  let suppressClick = false;

  function setZoom(value) {
    const next = Math.min(3, Math.max(0.45, value));
    const centerX = host.scrollLeft + host.clientWidth / 2;
    const centerY = host.scrollTop + host.clientHeight / 2;
    const ratio = next / zoom;
    zoom = next;
    if (currentGraph) {
      currentGraph.svg.style.width = Math.round(Math.max(host.clientWidth, 900) * zoom) + "px";
      host.scrollLeft = centerX * ratio - host.clientWidth / 2;
      host.scrollTop = centerY * ratio - host.clientHeight / 2;
    }
    zoomReadout.textContent = Math.round(zoom * 100) + "%";
    zoomOut.disabled = zoom <= 0.45;
    zoomIn.disabled = zoom >= 3;
  }

  host.addEventListener("pointerdown", event => {
    suppressClick = false;
    if (event.button !== 0 || drag || !event.target.closest("svg")) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY,
      left: host.scrollLeft, top: host.scrollTop, moved: false};
  });
  host.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      host.setPointerCapture(event.pointerId);
      host.classList.add("graph-dragging");
      suppressClick = true;
    }
    host.scrollLeft = drag.left - dx;
    host.scrollTop = drag.top - dy;
    event.preventDefault();
  });
  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    host.classList.remove("graph-dragging");
  }
  host.addEventListener("pointerup", endDrag);
  host.addEventListener("pointercancel", endDrag);
  host.addEventListener("lostpointercapture", endDrag);
  host.addEventListener("pointerleave", event => {
    if (!drag?.moved) endDrag(event);
  });
  host.addEventListener("click", event => {
    if (!suppressClick) return;
    event.stopPropagation();
    suppressClick = false;
  }, true);

  function highlightNode(id) {
    if (!currentGraph) return;
    selectedNode = id;
    const connected = new Set(id === undefined ? [] : [id]);
    const highlighted = new Set(connectedEdges(currentGraph.edges, id));
    for (const edge of currentGraph.edges) {
      const incident = highlighted.has(edge);
      if (incident) {
        connected.add(edge.from);
        connected.add(edge.to);
      }
      edge.element.classList.toggle("graph-highlight", incident);
    }
    for (const [key, node] of currentGraph.nodes) {
      node.rect.classList.toggle("graph-selected", key === id);
      node.rect.classList.toggle("graph-connected", key !== id && connected.has(key));
      node.text.classList.toggle("graph-text-highlight", connected.has(key));
      node.rect.setAttribute("aria-pressed", String(key === id));
    }
    currentGraph.svg.classList.toggle("graph-has-highlight", id !== undefined);
    clear.disabled = id === undefined;
    focus.disabled = id === undefined;
    focus.textContent = focused ? "Show full graph" : "Show only connections";
    selectionStatus.textContent = id === undefined ? "" : currentGraph.nodes.get(id).label + " · " +
      highlighted.size + " links · " + (connected.size - 1) + " connected nodes";
  }

  function selectGraphNode(id) {
    selectedNode = id;
    if (focused) {
      if (id === undefined) focused = false;
      draw();
    } else highlightNode(id);
  }

  function draw() {
    const {selected,tableNodes,rowNodes,valueNodes,edges}=buildCompletenessGraphModel(tables,picker.value,focused,selectedNode);
    const positions = new Map();
    const lanes = [[tableNodes.values(), 20], [rowNodes, 360], [valueNodes.values(), 800]];
    for (const [nodes, x] of lanes) {
      [...nodes].forEach((node, index) => positions.set(node.id, {...node, x, y: 48 + index * 36}));
    }
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    const height = Math.max(tableNodes.size, rowNodes.length, valueNodes.size, 1) * 36 + 55;
    svg.setAttribute("viewBox", "0 0 1120 " + height);
    svg.setAttribute("role", "img");
    const tally = focused ? positions.size + " nodes, " + edges.length + " relationships"
      : selected.length + " tables, " + rowNodes.length + " row nodes, " + edges.length + " relationships";
    svg.setAttribute("aria-label", "Completeness graph: " + tally);
    summary.textContent = tally + ".";
    function shape(tag, properties, text) {
      const node = document.createElementNS(namespace, tag);
      for (const [name, value] of Object.entries(properties)) node.setAttribute(name, value);
      if (text !== undefined) node.textContent = text;
      svg.append(node);
      return node;
    }
    function tooltip(node, text) {
      const title = document.createElementNS(namespace, "title");
      title.textContent = text;
      node.append(title);
    }
    for (const [x, text] of [[20, "Tables"], [360, "Rows"], [800, "Field values and objects"]]) {
      shape("text", {x, y: 19, class: "graph-label"}, text);
    }
    for (const edge of edges) {
      const {from, to, role, column, value, place} = edge;
      const start = positions.get(from);
      const end = positions.get(to);
      const forward = end.x > start.x;
      const sameLane = end.x === start.x;
      const x1 = start.x + (forward ? 285 : 0);
      const x2 = end.x + (forward || sameLane ? 0 : 285);
      const middle = sameLane ? x1 - 70 : (x1 + x2) / 2;
      const path = shape("path", {
        d: "M " + x1 + " " + start.y + " C " + middle + " " + start.y + ", " +
          middle + " " + end.y + ", " + x2 + " " + end.y,
        class: edge.derived ? "graph-edge graph-tuple-object"
          : role === "row" ? "graph-edge graph-membership" : "graph-edge",
        "data-from": from, "data-to": to, "data-role": role,
        ...(column === undefined ? {} : {"data-field-index": column, "data-field-value": value})
      });
      const relationship = place && place !== role ? place + " – " + role : role;
      tooltip(path, start.label + " → " + relationship + " → " + end.label);
      edge.element = path;
      if (focused && edge.derived && from === selectedNode) {
        shape("text", {x: x2 - 8, y: end.y - 6, "text-anchor": "end", class: "graph-place-label"}, relationship);
      }
    }
    const nodes = new Map();
    for (const node of positions.values()) {
      const rect = shape("rect", {x: node.x, y: node.y - 13, width: 285, height: 26, rx: 6,
        class: "graph-node completeness-" + (node.type === "row" ? "row" : node.type === "table" ? "table" : "field"),
        "data-node-id": node.id, role: "button", tabindex: 0, "aria-label": node.label});
      tooltip(rect, node.label);
      const label = node.label.length > 39 ? node.label.slice(0, 38) + "…" : node.label;
      const text = shape("text", {x: node.x + 8, y: node.y + 4, class: "graph-label graph-node-text"}, label);
      tooltip(text, node.label);
      const select = () => selectGraphNode(selectedNode === node.id ? undefined : node.id);
      rect.addEventListener("click", select);
      rect.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          select();
        }
      });
      nodes.set(node.id, {rect, text, label: node.label});
    }
    host.replaceChildren(svg);
    currentGraph = {svg, nodes, edges};
    setZoom(zoom);
    host.scrollTo(0, 0);
    highlightNode(nodes.has(selectedNode) ? selectedNode : undefined);
  }
  picker.addEventListener("change", () => {
    focused = false;
    selectedNode = undefined;
    draw();
  });
  return container;
}
