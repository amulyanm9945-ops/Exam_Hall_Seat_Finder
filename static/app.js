(function () {
  "use strict";

  let lastLookupPayload = null;
  let selectedExamIndex = 0;
  let selectedView = "route";

  const ICONS = {
    hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
    layers: '<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 17l9 5 9-5"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01"/>',
    grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
    route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    door: '<path d="M13 4h3a2 2 0 0 1 2 2v14M2 20h3M13 20h9M10 12v.01"/><path d="M13 4.56v16.16a.5.5 0 0 1-.63.48L5 19V5.56a1 1 0 0 1 .76-.97l6-1.5a1 1 0 0 1 1.24.97Z"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    stairs: '<path d="M4 20h4v-4h4v-4h4V8h4"/>',
    flag: '<path d="M4 22V4M4 4h12l-2 4 2 4H4"/>',
    seat: '<path d="M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3"/><path d="M3 16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v2H7v-2a2 2 0 0 0-4 0Z"/>',
    school: '<path d="M4 10.5 12 6l8 4.5"/><path d="M6 11.5V18h12v-6.5"/><path d="M10 18v-4h4v4"/><path d="M3 18h18"/>',
  };

  function icon(name) {
    return `<svg class="icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  }

  function formatDate(iso) {
    const d = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(d.getTime())) return iso;
    const wd = d.toLocaleDateString("en-GB", { weekday: "short" });
    const mon = d.toLocaleDateString("en-GB", { month: "short" });
    return `${wd}, ${d.getDate()} ${mon}, ${d.getFullYear()}`;
  }

  function initials(name) {
    return String(name || "")
      .replace(/\(.*?\)/g, "")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
  }

  function describeSeat(item) {
    const side = item.seats_per_bench > 1 ? (item.bench_pos === 1 ? "A (left)" : "B (right)") : "A";
    return `Row ${item.row_num}, column ${item.col_num}, seat ${side}`;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initTabs() {
    const tabButtons = document.querySelectorAll(".tab-btn");
    if (!tabButtons.length) return;

    tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("data-tab");
        document
          .querySelectorAll(".tab-btn")
          .forEach((b) => b.classList.remove("active"));
        document
          .querySelectorAll(".tab-panel")
          .forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        const panel = document.getElementById(targetId);
        if (panel) panel.classList.add("active");
        const title = document.getElementById("admin-title");
        if (title) title.textContent = btn.childNodes[1]?.textContent.trim() || title.textContent;
      });
    });

    // Header buttons / "Manage" links that open a sidebar section
    document.querySelectorAll("[data-tab-jump]").forEach((el) => {
      el.addEventListener("click", (event) => {
        event.preventDefault();
        const target = document.querySelector(
          `.tab-btn[data-tab="${el.getAttribute("data-tab-jump")}"]`,
        );
        if (target) target.click();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
  }

  // Hall outlines on the floor plan images (pixels, 734 x 994), used to highlight the target hall.
  const HALL_BOXES = {
    G01: [10, 10, 292, 292],
    G02: [437, 10, 287, 292],
    F01: [10, 10, 290, 292],
    F02: [440, 10, 284, 292],
    F03: [97, 670, 543, 292],
  };

  function renderFloorSvg(floorNum, route, showGraph) {
    const isGround = floorNum === 0;
    const title = isGround ? "Ground floor" : "First floor";
    const planImage = isGround
      ? "/static/img/ground_floor.jpg"
      : "/static/img/first_floor.jpg";
    const pathNodes = (route.path_nodes || []).filter(
      (n) => n.floor === floorNum,
    );
    const activeRoom = route.room_number;
    const startsHere = (route.path_nodes || [])[0]?.floor === floorNum;
    const hallHere = route.seat_point && route.seat_point.floor === floorNum;
    const floorTag = hallHere
      ? '<span class="floor-tag">Your hall</span>'
      : startsHere
        ? '<span class="floor-tag">Start here</span>'
        : "";

    // Highlight the student's exam hall if it is on this floor
    let hallSvg = "";
    const box = HALL_BOXES[activeRoom];
    if (box && (activeRoom.startsWith("G") ? 0 : 1) === floorNum) {
      hallSvg = `<rect x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" rx="6" class="plan-hall-target" style="fill: rgba(15, 118, 110, 0.16); stroke: #0f766e; stroke-width: 6;" />`;
    }

    // Route segment on this floor
    let routeSvg = "";
    if (pathNodes.length >= 2) {
      const pts = pathNodes.map((n) => `${n.x},${n.y}`).join(" ");
      routeSvg += `<polyline points="${pts}" class="route-line-glow" style="fill: none; stroke: rgba(20, 184, 166, 0.35); stroke-width: 18; stroke-linecap: round; stroke-linejoin: round;" />`;
      routeSvg += `<polyline points="${pts}" class="route-line" style="fill: none; stroke: #0f766e; stroke-width: 7; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 16 10;" />`;
    }

    // Start marker on the floor containing the first path node
    if (
      (route.path_nodes || []).length > 0 &&
      route.path_nodes[0].floor === floorNum
    ) {
      const startPt = route.path_nodes[0];
      routeSvg += `
        <circle cx="${startPt.x}" cy="${startPt.y}" r="12" class="marker-start" style="fill: #0f172a; stroke: #ffffff; stroke-width: 4;" />
        <rect x="${startPt.x - 34}" y="${startPt.y - 44}" width="68" height="24" rx="6" class="marker-label-bg" style="fill: #0f172a;" />
        <text x="${startPt.x}" y="${startPt.y - 27}" text-anchor="middle" class="marker-label" style="fill: #ffffff; font-size: 15px; font-weight: 800;">START</text>
      `;
    }

    // Staircase marker where the route changes floor
    const crossesFloors = (route.path_nodes || []).some((n) => n.floor === 1);
    if (crossesFloors && pathNodes.length) {
      const stair = pathNodes.find(
        (n) => n.node_id === "GF_STAIR_BASE" || n.node_id === "FF_STAIR_TOP",
      );
      if (stair) {
        routeSvg += `<circle cx="${stair.x}" cy="${stair.y}" r="10" class="marker-stair" style="fill: #0f766e; stroke: #ffffff; stroke-width: 4;" />`;
      }
    }

    // Destination seat marker
    if (route.seat_point && route.seat_point.floor === floorNum) {
      const sp = route.seat_point;
      routeSvg += `
        <circle cx="${sp.x}" cy="${sp.y}" r="17" class="marker-seat-ring" style="fill: rgba(16, 185, 129, 0.28); stroke: #10b981; stroke-width: 3;" />
        <circle cx="${sp.x}" cy="${sp.y}" r="9" class="marker-seat" style="fill: #059669; stroke: #ffffff; stroke-width: 3;" />
      `;
    }

    // Optional Dijkstra graph overlay
    let graphSvg = "";
    if (showGraph) {
      (route.graph_edges || []).forEach((edge) => {
        if (edge.floor_from === floorNum && edge.floor_to === floorNum) {
          graphSvg += `<line x1="${edge.x1}" y1="${edge.y1}" x2="${edge.x2}" y2="${edge.y2}" class="${edge.closed ? "graph-edge-closed" : "graph-edge"}" />`;
        }
      });
      (route.graph_nodes || []).forEach((node) => {
        if (node.floor === floorNum) {
          graphSvg += `<circle cx="${node.x}" cy="${node.y}" r="6" class="graph-node" />`;
        }
      });
    }

    return `
      <div class="floor-map-card">
        <div class="floor-map-header"><span>${title}</span>${floorTag}</div>
        <svg viewBox="0 0 734 994" class="building-svg plan-svg" role="img" aria-label="${title} floor plan with route">
          <image href="${planImage}" x="0" y="0" width="734" height="994" preserveAspectRatio="none" />
          ${hallSvg}
          ${graphSvg}
          ${routeSvg}
        </svg>
      </div>
    `;
  }

  function renderRouteSection(item) {
    const route = item.route;
    if (!route || !route.supported) {
      return route
        ? `<div class="route-panel"><p class="muted">${escapeHtml((route.steps || []).join(" "))}</p></div>`
        : "";
    }

    const showGraph = Boolean(
      document.getElementById("show-graph-toggle")?.checked,
    );
    const steps = route.steps || [];
    const stepIcon = (step, i) => {
      if (i === 0) return "flag";
      if (i === steps.length - 1) return "seat";
      if (/stair/i.test(step)) return "stairs";
      if (/hall/i.test(step)) return "door";
      return "arrow";
    };
    const stepsList = steps
      .map((step, i) => {
        const title = i === 0 ? "Start" : i === steps.length - 1 ? "Arrive" : `Step ${i + 1}`;
        const cls = i === 0 ? "is-start" : i === steps.length - 1 ? "is-end" : "";
        return `<li class="${cls}"><span class="step-num">${icon(stepIcon(step, i))}</span><div><span class="step-title">${title}</span><p>${escapeHtml(step)}</p></div></li>`;
      })
      .join("");
    const startLabel = (route.path_nodes || [])[0]?.label || "Start";

    return `
      <div class="route-panel">
        <div class="route-summary">
          <div class="route-ends">
            <span class="end-icon dark">${icon("pin")}</span>
            <div><small>From</small><strong>${escapeHtml(startLabel)}</strong></div>
            <span class="route-arrow">${icon("arrow")}</span>
            <span class="end-icon">${icon("school")}</span>
            <div><small>To</small><strong>Hall ${escapeHtml(item.room_number)}, seat ${escapeHtml(item.seat_label)}</strong></div>
          </div>
          <div class="route-metrics">
            <div class="metric-chip"><strong>${escapeHtml(route.distance_m)} m</strong><span>Walk</span></div>
            <div class="metric-chip"><strong>${escapeHtml(route.est_minutes)} min</strong><span>Est. time</span></div>
          </div>
        </div>

        <div class="route-layout">
          <ol class="directions-list">${stepsList}</ol>
          <div>
            <div class="dual-floor-grid">
              ${renderFloorSvg(0, route, showGraph)}
              ${renderFloorSvg(1, route, showGraph)}
            </div>
            <div class="route-legend">
              <span><i class="legend-dot start"></i> Start</span>
              <span><i class="legend-line"></i> Shortest route</span>
              <span><i class="legend-dot seat"></i> Your seat</span>
              <span class="muted">${escapeHtml(route.nodes_explored)} nodes explored (Dijkstra)</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderSeatGrid(item, studentRoll) {
    const occupantsMap = new Map();
    (item.room_occupants || []).forEach((occ) => {
      occupantsMap.set(`${occ.row_num}-${occ.col_num}-${occ.bench_pos}`, occ);
    });

    const total = item.rows * item.cols * item.seats_per_bench;
    const occupied = (item.room_occupants || []).length;

    let cells = `<div class="hall-row-label"></div>`;
    for (let c = 1; c <= item.cols; c += 1) {
      cells += `<div class="hall-col-label">Column ${c}</div>`;
    }
    for (let r = 1; r <= item.rows; r += 1) {
      cells += `<div class="hall-row-label">R${r}</div>`;
      for (let c = 1; c <= item.cols; c += 1) {
        let seatsHtml = "";
        for (let pos = 1; pos <= item.seats_per_bench; pos += 1) {
          const occ = occupantsMap.get(`${r}-${c}-${pos}`);
          const code = pos === 1 ? "A" : "B";
          if (occ) {
            const isMine = occ.roll_number === studentRoll;
            seatsHtml += `
              <span class="seat ${isMine ? "is-mine" : "is-occupied"}" title="${escapeHtml(occ.seat_label)} · ${escapeHtml(occ.roll_number)} · ${escapeHtml(occ.name)}">
                ${isMine ? '<span class="you-tag">You</span>' : ""}
                <span class="seat-letter">${code}</span>
                <span class="seat-usn">${escapeHtml(String(occ.roll_number).slice(-5))}</span>
              </span>`;
          } else {
            seatsHtml += `
              <span class="seat is-available">
                <span class="seat-letter">${code}</span>
                <span class="seat-usn">Free</span>
              </span>`;
          }
        }
        cells += `<div class="bench">${seatsHtml}</div>`;
      }
    }

    return `
      <div class="room-grid-section">
        <div class="section-head">
          <div>
            <h3>Hall ${escapeHtml(item.room_number)} seating layout</h3>
            <p class="muted">${escapeHtml(item.floor)}, ${escapeHtml(item.building)} &middot; ${item.rows} rows &times; ${item.cols} columns, ${item.seats_per_bench} per bench</p>
          </div>
          <div class="occupancy">
            <span><strong>${occupied}</strong> occupied</span>
            <span><strong>${total - occupied}</strong> available</span>
            <span><strong>${total}</strong> seats</span>
          </div>
        </div>
        <div class="hall-stage">
          <div class="hall-board">${icon("school")} Front of the hall &middot; invigilator desk &amp; board</div>
          <div class="hall-grid" style="grid-template-columns: 2.2rem repeat(${item.cols}, minmax(0, ${item.seats_per_bench * 4.6}rem));">
            ${cells}
          </div>
        </div>
      </div>
    `;
  }

  function renderExamDetail(item, studentRoll) {
    const hasSeat = item.room_number !== null && item.seat_label !== null;
    const head = `
      <div class="detail-head">
        <div>
          <span class="subject-code">${escapeHtml(item.subject_code)}</span>
          <h2>${escapeHtml(item.subject_name)}</h2>
          <div class="meta-row">
            <span>${icon("calendar")} ${escapeHtml(formatDate(item.exam_date))}</span>
            <span>${icon("clock")} ${escapeHtml(item.time_slot)}</span>
            ${hasSeat ? `<span>${icon("building")} ${escapeHtml(item.building)}, ${escapeHtml(item.floor)}</span>` : ""}
          </div>
          ${hasSeat ? `<div class="meta-row"><span class="badge badge-success">Seat assigned</span><span>${escapeHtml(describeSeat(item))}</span></div>` : ""}
        </div>
        ${hasSeat
          ? `<div class="seat-tiles">
              <div class="seat-tile"><small>Exam hall</small><strong>${escapeHtml(item.room_number)}</strong></div>
              <div class="seat-tile is-primary"><small>Bench / seat</small><strong>${escapeHtml(item.seat_label)}</strong></div>
            </div>`
          : `<span class="badge badge-neutral">Pending allocation</span>`}
      </div>`;

    if (!hasSeat) {
      return `${head}<div class="detail-body"><p class="muted">Seats have not been generated yet for this exam session. Please check back later.</p></div>`;
    }

    return `
      ${head}
      <div class="view-tabs" role="tablist">
        <button type="button" class="view-tab ${selectedView === "route" ? "active" : ""}" data-view="route">${icon("route")} Shortest route</button>
        <button type="button" class="view-tab ${selectedView === "layout" ? "active" : ""}" data-view="layout">${icon("grid")} Hall layout</button>
      </div>
      <div class="detail-body">
        ${selectedView === "layout" ? renderSeatGrid(item, studentRoll) : renderRouteSection(item)}
      </div>
    `;
  }

  function renderLookupResults(data, container) {
    const student = data.student;
    const allocations = data.allocations || [];
    const assigned = allocations.filter((a) => a.room_number !== null && a.seat_label !== null).length;
    if (selectedExamIndex >= allocations.length) selectedExamIndex = 0;

    let html = `
      <div class="panel student-banner">
        <div class="student-id">
          <span class="avatar">${escapeHtml(initials(student.name))}</span>
          <div>
            <strong>${escapeHtml(student.name)}</strong>
            <div class="meta-row">
              <span>${icon("hash")} ${escapeHtml(student.roll_number)}</span>
              <span>${icon("layers")} ${escapeHtml(student.department)}</span>
              <span>${icon("calendar")} Semester ${escapeHtml(student.semester)}</span>
            </div>
          </div>
        </div>
        <div class="student-stats">
          <div><strong>${allocations.length}</strong><span>Exams</span></div>
          <div><strong>${assigned}</strong><span>Seats assigned</span></div>
          <div><strong>${allocations.length - assigned}</strong><span>Pending</span></div>
        </div>
      </div>
    `;

    if (!allocations.length) {
      html += `
        <div class="panel">
          <p class="muted">No exam registrations found for this student under the selected filter.</p>
        </div>
      `;
      container.innerHTML = html;
      return;
    }

    const list = allocations
      .map((item, i) => {
        const hasSeat = item.room_number !== null && item.seat_label !== null;
        return `
          <button type="button" class="exam-item ${i === selectedExamIndex ? "active" : ""}" data-exam-index="${i}">
            <div class="exam-item-top">
              <span class="subject-code">${escapeHtml(item.subject_code)}</span>
              <span class="badge ${hasSeat ? "badge-success" : "badge-neutral"}">${hasSeat ? "Assigned" : "Pending"}</span>
            </div>
            <strong>${escapeHtml(item.subject_name)}</strong>
            <div class="meta-row">
              <span>${icon("calendar")} ${escapeHtml(formatDate(item.exam_date))}</span>
              <span>${icon("clock")} ${escapeHtml(item.time_slot)}</span>
            </div>
            <div class="exam-item-seat">
              ${hasSeat ? `<span>Hall <b>${escapeHtml(item.room_number)}</b></span><span>Seat <b>${escapeHtml(item.seat_label)}</b></span>` : `<span class="muted">Seat not allocated yet</span>`}
            </div>
          </button>`;
      })
      .join("");

    html += `
      <div class="section-title">
        <h2>Examinations</h2>
        <span class="muted">Select an exam to see its hall layout and route.</span>
      </div>
      <div class="exam-layout">
        <div class="exam-list">${list}</div>
        <article class="panel exam-detail">${renderExamDetail(allocations[selectedExamIndex], student.roll_number)}</article>
      </div>
    `;

    container.innerHTML = html;

    container.querySelectorAll(".exam-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedExamIndex = Number(btn.getAttribute("data-exam-index")) || 0;
        renderLookupResults(data, container);
      });
    });
    container.querySelectorAll(".view-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedView = btn.getAttribute("data-view") || "route";
        renderLookupResults(data, container);
      });
    });
  }

  function initLookup() {
    const form = document.getElementById("lookup-form");
    if (!form) return;

    const rollInput = document.getElementById("roll-input");
    const examFilter = document.getElementById("exam-filter");
    const startNodeSelect = document.getElementById("start-node");
    const closureSelect = document.getElementById("closure-select");
    const graphToggle = document.getElementById("show-graph-toggle");
    const statusBox = document.getElementById("lookup-status");
    const resultsBox = document.getElementById("lookup-results");

    async function performLookup() {
      const roll = rollInput.value.trim();
      if (!roll) return;

      statusBox.className = "lookup-status alert alert-info";
      statusBox.textContent = "Finding exam seat and shortest walking route...";
      resultsBox.innerHTML = "";

      const params = new URLSearchParams({
        roll_number: roll,
        start_node: startNodeSelect ? startNodeSelect.value : "MAIN_ENTRANCE",
        closure: closureSelect ? closureSelect.value : "none",
      });
      if (examFilter.value) params.set("exam_id", examFilter.value);

      try {
        const response = await fetch(`/api/lookup?${params.toString()}`);
        const data = await response.json();
        if (!response.ok) {
          lastLookupPayload = null;
          statusBox.className = "lookup-status alert alert-danger";
          statusBox.textContent = data.error || "Unable to find seat.";
          return;
        }
        lastLookupPayload = data;
        selectedExamIndex = 0;
        selectedView = "route";
        statusBox.className = "lookup-status hidden";
        renderLookupResults(data, resultsBox);
      } catch (_err) {
        statusBox.className = "lookup-status alert alert-danger";
        statusBox.textContent = "Network error while checking seat assignment.";
      }
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      performLookup();
    });

    [examFilter, startNodeSelect, closureSelect].forEach((sel) => {
      if (sel) {
        sel.addEventListener("change", () => {
          if (rollInput.value.trim()) performLookup();
        });
      }
    });

    if (graphToggle) {
      graphToggle.addEventListener("change", () => {
        if (lastLookupPayload) {
          if (graphToggle.checked) selectedView = "route";
          renderLookupResults(lastLookupPayload, resultsBox);
        }
      });
    }

    document.querySelectorAll(".pill-btn").forEach((pill) => {
      pill.addEventListener("click", () => {
        rollInput.value = pill.getAttribute("data-roll") || "";
        performLookup();
      });
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    initTabs();
    initLookup();
  });
})();
