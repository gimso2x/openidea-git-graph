(function (root) {
  'use strict';

  const PALETTE = Object.freeze([
    '#60a5fa', // blue
    '#10b981', // emerald
    '#c084fc', // violet
    '#f59e0b', // amber
    '#fb7185', // rose
    '#06b6d4', // cyan
    '#f97316', // orange
    '#f472b6', // pink
    '#84cc16', // lime
    '#818cf8', // indigo
    '#14b8a6', // teal
    '#eab308', // yellow
  ]);

  const DEFAULTS = Object.freeze({
    rowHeight: 30,
    colWidth: 16,
    leftPad: 16,
    rightPad: 14,
    minWidth: 96,
    strokeWidth: 2.25,
    nodeRadius: 4.2,
  });

  /**
   * Pick a color index that avoids colliding with immediately adjacent active lanes.
   */
  function pickColorIndex(nextCounter, lanes, col) {
    const leftColor = col > 0 && lanes[col - 1] ? lanes[col - 1].colorIndex : -1;
    const rightColor = col + 1 < lanes.length && lanes[col + 1] ? lanes[col + 1].colorIndex : -1;
    let idx = nextCounter % PALETTE.length;
    for (let tries = 0; tries < PALETTE.length; tries++) {
      if (idx !== leftColor && idx !== rightColor) {
        return idx;
      }
      idx = (idx + 1) % PALETTE.length;
    }
    return nextCounter % PALETTE.length;
  }

  function findFreeLane(lanes) {
    for (let i = 0; i < lanes.length; i++) {
      if (lanes[i] === null) return i;
    }
    return lanes.length;
  }

  function trimTrailingNulls(lanes) {
    while (lanes.length > 0 && lanes[lanes.length - 1] === null) {
      lanes.pop();
    }
  }

  function laneX(col, opts) {
    return opts.leftPad + col * opts.colWidth;
  }

  function rowY(row, opts) {
    return row * opts.rowHeight + opts.rowHeight / 2;
  }

  function bezierPath(x1, y1, x2, y2) {
    if (x1 === x2) {
      return `M ${x1} ${y1} L ${x2} ${y2}`;
    }
    const midY = (y1 + y2) / 2;
    return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  }

  /**
   * Compute VS Code Git Graph-style lane coordinates and SVG edge paths.
   *
   * @param {Array<{hash: string, parents: string[], refs?: Array<{isHead?: boolean}>}>} commits
   * @param {object} [options]
   */
  function computeGraphLayout(commits, options) {
    const opts = Object.assign({}, DEFAULTS, options || {});
    const list = Array.isArray(commits) ? commits : [];
    const headHash = options && options.headHash ? options.headHash : null;

    /** @type {Array<{hash: string, colorIndex: number} | null>} */
    const lanes = [];
    let colorCounter = 0;
    let maxCols = 1;

    const nodes = [];
    const edges = [];
    const commitColors = Object.create(null);

    // Track active vertical rail segments to merge consecutive straight lines.
    // Key: `${col}:${colorIndex}` -> { col, startRow, endRow, color }
    const activeRails = new Map();

    function flushRail(key) {
      const rail = activeRails.get(key);
      if (!rail) return;
      activeRails.delete(key);
      if (rail.endRow > rail.startRow) {
        const x = laneX(rail.col, opts);
        edges.push({
          d: `M ${x} ${rowY(rail.startRow, opts)} L ${x} ${rowY(rail.endRow, opts)}`,
          color: rail.color,
          kind: 'rail',
        });
      }
    }

    function extendRail(col, colorIndex, fromRow, toRow) {
      const key = `${col}:${colorIndex}`;
      const existing = activeRails.get(key);
      if (existing && existing.endRow === fromRow) {
        existing.endRow = toRow;
      } else {
        if (existing) flushRail(key);
        activeRails.set(key, {
          col,
          startRow: fromRow,
          endRow: toRow,
          color: PALETTE[colorIndex % PALETTE.length],
        });
      }
    }

    for (let row = 0; row < list.length; row++) {
      const commit = list[row];
      const hash = commit.hash;
      const parents = Array.isArray(commit.parents) ? commit.parents : [];

      // 1. Find all active lanes expecting this commit hash.
      const matchingCols = [];
      for (let i = 0; i < lanes.length; i++) {
        if (lanes[i] && lanes[i].hash === hash) {
          matchingCols.push(i);
        }
      }

      let col;
      let colorIndex;

      if (matchingCols.length > 0) {
        col = matchingCols[0];
        colorIndex = lanes[col].colorIndex;

        // Converge any duplicate lanes expecting the same commit into `col`.
        for (let m = 1; m < matchingCols.length; m++) {
          const dupCol = matchingCols[m];
          const dupLane = lanes[dupCol];
          const dupColor = PALETTE[dupLane.colorIndex % PALETTE.length];
          flushRail(`${dupCol}:${dupLane.colorIndex}`);
          if (row > 0) {
            edges.push({
              d: bezierPath(
                laneX(dupCol, opts),
                rowY(row - 1, opts),
                laneX(col, opts),
                rowY(row, opts)
              ),
              color: dupColor,
              kind: 'converge',
            });
          }
          lanes[dupCol] = null;
        }
      } else {
        col = findFreeLane(lanes);
        colorIndex = pickColorIndex(colorCounter++, lanes, col);
        if (col === lanes.length) {
          lanes.push({ hash, colorIndex });
        } else {
          lanes[col] = { hash, colorIndex };
        }
      }

      const color = PALETTE[colorIndex % PALETTE.length];
      commitColors[hash] = color;

      const isHead =
        (headHash && hash === headHash) ||
        (Array.isArray(commit.refs) && commit.refs.some((r) => r && r.isHead));

      nodes.push({
        row,
        col,
        x: laneX(col, opts),
        y: rowY(row, opts),
        color,
        hash,
        isHead: Boolean(isHead),
        isMerge: parents.length > 1,
        isRoot: parents.length === 0,
      });

      // 2. Extend pass-through vertical rails for all other active lanes.
      const hasNextRow = row + 1 < list.length;
      for (let i = 0; i < lanes.length; i++) {
        if (i === col || !lanes[i]) continue;
        if (hasNextRow) {
          extendRail(i, lanes[i].colorIndex, row, row + 1);
        }
      }

      // 3. Advance `col` and spawn/connect parent lanes for the next row.
      if (parents.length === 0) {
        flushRail(`${col}:${colorIndex}`);
        lanes[col] = null;
      } else {
        const firstParent = parents[0];
        const existingFirstCol = lanes.findIndex(
          (l, idx) => idx !== col && l !== null && l.hash === firstParent
        );

        if (existingFirstCol >= 0) {
          // First parent already has an active lane; curve into it and free `col`.
          flushRail(`${col}:${colorIndex}`);
          if (hasNextRow) {
            edges.push({
              d: bezierPath(
                laneX(col, opts),
                rowY(row, opts),
                laneX(existingFirstCol, opts),
                rowY(row + 1, opts)
              ),
              color,
              kind: 'merge',
            });
          }
          lanes[col] = null;
        } else {
          lanes[col] = { hash: firstParent, colorIndex };
          if (hasNextRow) {
            extendRail(col, colorIndex, row, row + 1);
          }
        }

        // Secondary parents (merge commits).
        for (let p = 1; p < parents.length; p++) {
          const parentHash = parents[p];
          let targetCol = lanes.findIndex((l) => l !== null && l.hash === parentHash);
          let branchColorIndex;
          if (targetCol >= 0) {
            branchColorIndex = lanes[targetCol].colorIndex;
          } else {
            targetCol = findFreeLane(lanes);
            branchColorIndex = pickColorIndex(colorCounter++, lanes, targetCol);
            if (targetCol === lanes.length) {
              lanes.push({ hash: parentHash, colorIndex: branchColorIndex });
            } else {
              lanes[targetCol] = { hash: parentHash, colorIndex: branchColorIndex };
            }
          }
          if (hasNextRow) {
            edges.push({
              d: bezierPath(
                laneX(col, opts),
                rowY(row, opts),
                laneX(targetCol, opts),
                rowY(row + 1, opts)
              ),
              color: PALETTE[branchColorIndex % PALETTE.length],
              kind: 'branch',
            });
          }
        }
      }

      if (lanes.length > maxCols) {
        maxCols = lanes.length;
      }
      trimTrailingNulls(lanes);
    }

    // Flush any remaining open vertical rails.
    for (const key of Array.from(activeRails.keys())) {
      flushRail(key);
    }

    const width = Math.max(
      opts.minWidth,
      opts.leftPad + Math.max(0, maxCols - 1) * opts.colWidth + opts.rightPad + 12
    );
    const height = Math.max(opts.rowHeight, list.length * opts.rowHeight);

    return {
      nodes,
      edges,
      commitColors,
      maxCols,
      width,
      height,
      rowHeight: opts.rowHeight,
      strokeWidth: opts.strokeWidth,
      nodeRadius: opts.nodeRadius,
    };
  }

  /**
   * Render computed layout into an SVG element using safe DOM APIs.
   */
  function renderGraphSvg(svgEl, layout) {
    if (!svgEl || !layout) return;
    const SVG_NS = 'http://www.w3.org/2000/svg';

    svgEl.setAttribute('width', String(layout.width));
    svgEl.setAttribute('height', String(layout.height));
    svgEl.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
    svgEl.replaceChildren();

    const edgesGroup = document.createElementNS(SVG_NS, 'g');
    edgesGroup.setAttribute('fill', 'none');
    edgesGroup.setAttribute('stroke-linecap', 'round');
    edgesGroup.setAttribute('stroke-linejoin', 'round');

    for (const edge of layout.edges) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', edge.d);
      path.setAttribute('stroke', edge.color);
      path.setAttribute('stroke-width', String(layout.strokeWidth));
      edgesGroup.appendChild(path);
    }
    svgEl.appendChild(edgesGroup);

    const nodesGroup = document.createElementNS(SVG_NS, 'g');
    for (const node of layout.nodes) {
      if (node.isHead) {
        const halo = document.createElementNS(SVG_NS, 'circle');
        halo.setAttribute('cx', String(node.x));
        halo.setAttribute('cy', String(node.y));
        halo.setAttribute('r', String(layout.nodeRadius + 3.4));
        halo.setAttribute('fill', 'none');
        halo.setAttribute('stroke', node.color);
        halo.setAttribute('stroke-width', '1.75');
        halo.setAttribute('stroke-opacity', '0.55');
        nodesGroup.appendChild(halo);
      }

      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.setAttribute('cx', String(node.x));
      circle.setAttribute('cy', String(node.y));
      if (node.isMerge) {
        circle.setAttribute('r', String(layout.nodeRadius + 0.6));
        circle.setAttribute('fill', 'var(--gg-bg, #181a1f)');
        circle.setAttribute('stroke', node.color);
        circle.setAttribute('stroke-width', '2.4');
      } else {
        circle.setAttribute('r', String(layout.nodeRadius));
        circle.setAttribute('fill', node.color);
        circle.setAttribute('stroke', 'var(--gg-bg, #181a1f)');
        circle.setAttribute('stroke-width', '1.6');
      }
      nodesGroup.appendChild(circle);

      if (node.isMerge) {
        const inner = document.createElementNS(SVG_NS, 'circle');
        inner.setAttribute('cx', String(node.x));
        inner.setAttribute('cy', String(node.y));
        inner.setAttribute('r', '1.6');
        inner.setAttribute('fill', node.color);
        nodesGroup.appendChild(inner);
      }
    }
    svgEl.appendChild(nodesGroup);
  }

  const api = Object.freeze({
    PALETTE,
    DEFAULTS,
    computeGraphLayout,
    renderGraphSvg,
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GitGraphLayout = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
