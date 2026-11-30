import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Loader2,
  Maximize2,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DecodedMasteryEffect,
  ParsedBuild,
  ParsedItem,
  PassiveTreeLayout,
  PassiveTreeLayoutNode,
  PoBNodeSimulationResult,
} from '../types/pob';
import {
  buildImpactContext,
  estimateItemImpact,
  estimateStatLinesImpact,
  formatSignedCompact,
  formatSignedPct,
} from '../utils/impactEstimator';

const pobNodeSimCache = new Map<string, PoBNodeSimulationResult>();

interface PassiveTreeCanvasProps {
  build: ParsedBuild;
}

const layoutCache = new Map<string, PassiveTreeLayout>();

const KIND_LABELS: Record<PassiveTreeLayoutNode['kind'], string> = {
  keystone: 'Ключевой навык (Keystone)',
  notable: 'Значимый навык (Notable)',
  ascendancy: 'Восхождение (Ascendancy)',
  mastery: 'Мастери (Mastery)',
  jewel: 'Сокет самоцвета (Jewel Socket)',
  small: 'Малый пассивный навык',
};

function getNodeBaseRadius(kind: PassiveTreeLayoutNode['kind']): number {
  switch (kind) {
    case 'keystone':
      return 74;
    case 'notable':
      return 50;
    case 'ascendancy':
      return 46;
    case 'mastery':
      return 52;
    case 'jewel':
      return 50;
    default:
      return 27;
  }
}

export function PassiveTreeCanvas({ build }: PassiveTreeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [layout, setLayout] = useState<PassiveTreeLayout | null>(() =>
    layoutCache.get(build.treeVersion) || null
  );
  const [loading, setLoading] = useState(!layoutCache.has(build.treeVersion));
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredNode, setHoveredNode] = useState<{
    node: PassiveTreeLayoutNode;
    screenX: number;
    screenY: number;
    canvasWidth: number;
  } | null>(null);
  const hoveredNodeIdRef = useRef<string | null>(null);
  const [exactNodeSim, setExactNodeSim] = useState<PoBNodeSimulationResult | null>(null);
  const [exactNodeLoading, setExactNodeLoading] = useState(false);

  // Camera state stored in ref for 60fps zero-react-rerender pan/zoom
  const camRef = useRef({ x: 0, y: 0, scale: 0.045 });
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  // Fetch compact PoB tree layout once per tree version
  useEffect(() => {
    const versionKey = build.treeVersion || '3.30';
    const cached = layoutCache.get(versionKey);
    if (cached) {
      setLayout(cached);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/game-data/tree-layout?version=${encodeURIComponent(versionKey)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Не удалось загрузить схему дерева PoB.');
        return data.layout as PassiveTreeLayout;
      })
      .then((loaded) => {
        if (cancelled) return;
        layoutCache.set(versionKey, loaded);
        setLayout(loaded);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Ошибка загрузки схемы дерева.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [build.treeVersion]);

  const allocatedSet = useMemo(
    () => new Set((build.allocatedNodeIds || []).map((id) => String(id).trim())),
    [build.allocatedNodeIds]
  );

  const masteryByNodeId = useMemo(() => {
    const map = new Map<string, DecodedMasteryEffect>();
    for (const m of build.decodedTree?.masteries || []) {
      map.set(String(m.nodeId), m);
    }
    return map;
  }, [build.decodedTree?.masteries]);

  const jewelByNodeId = useMemo(() => {
    const map = new Map<string, ParsedItem>();
    for (const j of build.jewels || []) {
      if (j.socketNodeId) {
        map.set(String(j.socketNodeId), j);
      }
    }
    return map;
  }, [build.jewels]);

  const impactCtx = useMemo(() => buildImpactContext(build), [build]);

  // Filter nodes to main tree + build's own Ascendancy wheel (avoids cluttering with 18 other ascendancies)
  const visibleData = useMemo(() => {
    if (!layout) {
      return {
        nodes: [] as PassiveTreeLayoutNode[],
        nodeById: new Map<string, PassiveTreeLayoutNode>(),
        edges: [] as Array<[PassiveTreeLayoutNode, PassiveTreeLayoutNode, boolean]>,
      };
    }

    const ascLower = (build.ascendancy || '').toLowerCase();
    const nodes: PassiveTreeLayoutNode[] = [];
    const nodeById = new Map<string, PassiveTreeLayoutNode>();

    for (const n of layout.nodes) {
      if (n.ascendancyName) {
        const isBuildAsc =
          n.ascendancyName.toLowerCase() === ascLower || allocatedSet.has(n.id);
        if (!isBuildAsc) continue;
      }
      nodes.push(n);
      nodeById.set(n.id, n);
    }

    const edges: Array<[PassiveTreeLayoutNode, PassiveTreeLayoutNode, boolean]> = [];
    for (const [idA, idB] of layout.edges) {
      const a = nodeById.get(idA);
      const b = nodeById.get(idB);
      if (!a || !b) continue;
      const bothAllocated = allocatedSet.has(idA) && allocatedSet.has(idB);
      edges.push([a, b, bothAllocated]);
    }

    return { nodes, nodeById, edges };
  }, [layout, build.ascendancy, allocatedSet]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    const matches = new Set<string>();
    for (const n of visibleData.nodes) {
      const mastery = masteryByNodeId.get(n.id);
      const jewel = jewelByNodeId.get(n.id);
      const haystack = [
        n.name,
        ...n.stats,
        ...(mastery ? [mastery.masteryName, ...mastery.stats] : []),
        ...(jewel
          ? [jewel.name, jewel.baseType, ...jewel.implicits, ...jewel.explicits, ...jewel.enchantMods]
          : []),
      ]
        .join(' ')
        .toLowerCase();
      if (haystack.includes(q)) {
        matches.add(n.id);
      }
    }
    return matches;
  }, [searchQuery, visibleData.nodes, masteryByNodeId, jewelByNodeId]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background obsidian gradient
    ctx.fillStyle = '#080B10';
    ctx.fillRect(0, 0, width, height);

    const { x: camX, y: camY, scale } = camRef.current;
    const halfW = width / 2;
    const halfH = height / 2;

    const toScreenX = (wx: number) => (wx - camX) * scale + halfW;
    const toScreenY = (wy: number) => (wy - camY) * scale + halfH;

    // 1. Draw unallocated edges in one batched path (ultra-fast!)
    ctx.beginPath();
    ctx.strokeStyle = '#1E2636';
    ctx.lineWidth = Math.max(0.8, 12 * scale);
    for (const [a, b, isAlloc] of visibleData.edges) {
      if (isAlloc) continue;
      const sx1 = toScreenX(a.x);
      const sy1 = toScreenY(a.y);
      const sx2 = toScreenX(b.x);
      const sy2 = toScreenY(b.y);
      if (
        (sx1 < -40 && sx2 < -40) ||
        (sx1 > width + 40 && sx2 > width + 40) ||
        (sy1 < -40 && sy2 < -40) ||
        (sy1 > height + 40 && sy2 > height + 40)
      ) {
        continue;
      }
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(sx2, sy2);
    }
    ctx.stroke();

    // 2. Draw allocated edges with golden glow
    ctx.beginPath();
    ctx.strokeStyle = '#E2B35A';
    ctx.lineWidth = Math.max(1.8, 28 * scale);
    for (const [a, b, isAlloc] of visibleData.edges) {
      if (!isAlloc) continue;
      const sx1 = toScreenX(a.x);
      const sy1 = toScreenY(a.y);
      const sx2 = toScreenX(b.x);
      const sy2 = toScreenY(b.y);
      if (
        (sx1 < -60 && sx2 < -60) ||
        (sx1 > width + 60 && sx2 > width + 60) ||
        (sy1 < -60 && sy2 < -60) ||
        (sy1 > height + 60 && sy2 > height + 60)
      ) {
        continue;
      }
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(sx2, sy2);
    }
    ctx.stroke();

    // 3. Draw nodes (unallocated first, then allocated & search highlights on top)
    const drawNode = (node: PassiveTreeLayoutNode, isAlloc: boolean, isMatch: boolean) => {
      const sx = toScreenX(node.x);
      const sy = toScreenY(node.y);
      if (sx < -30 || sx > width + 30 || sy < -30 || sy > height + 30) return;

      const baseR = getNodeBaseRadius(node.kind);
      const r = Math.max(
        isAlloc ? (node.kind === 'small' ? 2.6 : 4.2) : node.kind === 'small' ? 1.4 : 2.6,
        baseR * scale
      );
      const socketedJewel = jewelByNodeId.get(node.id);
      const isClusterSocket = Boolean(
        socketedJewel &&
          (socketedJewel.baseType.toLowerCase().includes('cluster') ||
            socketedJewel.rawText.toLowerCase().includes('cluster jewel'))
      );
      const hasMastery = masteryByNodeId.has(node.id);

      if (isMatch) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + Math.max(4, 34 * scale), 0, Math.PI * 2);
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.fill();
      }

      if (node.kind === 'jewel') {
        // Diamond shape for Jewel Sockets
        const d = r * 1.15;
        ctx.beginPath();
        ctx.moveTo(sx, sy - d);
        ctx.lineTo(sx + d, sy);
        ctx.lineTo(sx, sy + d);
        ctx.lineTo(sx - d, sy);
        ctx.closePath();

        if (isClusterSocket) {
          ctx.fillStyle = '#52D69A';
          ctx.strokeStyle = '#D1FAE5';
        } else if (socketedJewel) {
          ctx.fillStyle = '#60A5FA';
          ctx.strokeStyle = '#DBEAFE';
        } else if (isAlloc) {
          ctx.fillStyle = '#D9AD66';
          ctx.strokeStyle = '#F7E3B5';
        } else {
          ctx.fillStyle = '#141A24';
          ctx.strokeStyle = '#384359';
        }
        ctx.fill();
        ctx.lineWidth = isAlloc || socketedJewel ? 1.5 : 1;
        ctx.stroke();
        return;
      }

      if (node.kind === 'keystone') {
        // Octagon / glowing keystone ring
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (Math.PI / 4) * i + Math.PI / 8;
          const px = sx + Math.cos(ang) * r;
          const py = sy + Math.sin(ang) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = isAlloc ? '#F2C974' : '#171E2B';
        ctx.fill();
        ctx.strokeStyle = isAlloc ? '#FFF2CC' : '#4C5870';
        ctx.lineWidth = isAlloc ? 2 : 1.1;
        ctx.stroke();
        return;
      }

      if (node.kind === 'mastery') {
        ctx.beginPath();
        ctx.arc(sx, sy, r * 0.85, 0, Math.PI * 2);
        if (hasMastery) {
          ctx.fillStyle = '#38BDF8';
          ctx.strokeStyle = '#E0F2FE';
          ctx.lineWidth = 1.8;
        } else {
          ctx.fillStyle = '#111620';
          ctx.strokeStyle = '#2B3446';
          ctx.lineWidth = 1;
        }
        ctx.fill();
        ctx.stroke();
        return;
      }

      // Notable, Ascendancy, or Small passive
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      if (isAlloc) {
        if (node.kind === 'ascendancy') {
          ctx.fillStyle = '#C084FC';
          ctx.strokeStyle = '#F3E8FF';
          ctx.lineWidth = 1.5;
        } else if (node.kind === 'notable') {
          ctx.fillStyle = '#E9BE6B';
          ctx.strokeStyle = '#FFF0C2';
          ctx.lineWidth = 1.6;
        } else {
          ctx.fillStyle = '#D7A854';
          ctx.strokeStyle = '#F5DDA8';
          ctx.lineWidth = 1;
        }
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = node.kind === 'notable' ? '#1B2230' : '#141923';
        ctx.fill();
        if (node.kind === 'notable' || node.kind === 'ascendancy') {
          ctx.strokeStyle = '#384359';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    };

    // Pass 1: unallocated
    for (const n of visibleData.nodes) {
      if (allocatedSet.has(n.id) || masteryByNodeId.has(n.id) || jewelByNodeId.has(n.id)) continue;
      drawNode(n, false, searchMatches.has(n.id));
    }

    // Pass 2: allocated, selected masteries, and socketed jewels on top
    for (const n of visibleData.nodes) {
      if (!allocatedSet.has(n.id) && !masteryByNodeId.has(n.id) && !jewelByNodeId.has(n.id)) {
        continue;
      }
      drawNode(n, true, searchMatches.has(n.id));
    }

    // Pass 3: Labels for allocated Keystones / zoomed Notables
    if (scale >= 0.055) {
      ctx.font = '600 10px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      for (const n of visibleData.nodes) {
        const isImportant =
          (n.kind === 'keystone' && allocatedSet.has(n.id)) ||
          (scale >= 0.095 &&
            (n.kind === 'notable' || n.kind === 'ascendancy') &&
            allocatedSet.has(n.id));
        if (!isImportant) continue;
        const sx = toScreenX(n.x);
        const sy = toScreenY(n.y);
        if (sx < -60 || sx > width + 60 || sy < -30 || sy > height + 30) continue;
        const offset = Math.max(8, getNodeBaseRadius(n.kind) * scale + 10);
        ctx.fillStyle = 'rgba(8, 11, 16, 0.82)';
        const textW = ctx.measureText(n.name).width;
        ctx.fillRect(sx - textW / 2 - 4, sy - offset - 10, textW + 8, 14);
        ctx.fillStyle = n.kind === 'keystone' ? '#FFE4A3' : '#EFE9DC';
        ctx.fillText(n.name, sx, sy - offset);
      }
    }

    // Pass 4: Crisp glowing hover ring around the currently inspected node
    const hoveredId = hoveredNodeIdRef.current;
    if (hoveredId) {
      const hn = visibleData.nodeById.get(hoveredId);
      if (hn) {
        const sx = toScreenX(hn.x);
        const sy = toScreenY(hn.y);
        const hr = Math.max(8, getNodeBaseRadius(hn.kind) * scale + 5);
        ctx.beginPath();
        ctx.arc(sx, sy, hr, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 220, 155, 0.18)';
        ctx.fill();
        ctx.strokeStyle = '#F5DC9B';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }, [layout, visibleData, allocatedSet, masteryByNodeId, jewelByNodeId, searchMatches]);

  const fitCameraToNodes = useCallback(
    (onlyAllocated: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas || !layout) return;
      const width = canvas.clientWidth || 720;
      const height = canvas.clientHeight || 460;

      const targetNodes = onlyAllocated
        ? visibleData.nodes.filter((n) => allocatedSet.has(n.id) && !n.ascendancyName)
        : visibleData.nodes.filter((n) => !n.ascendancyName);

      if (targetNodes.length === 0) {
        const spanX = Math.max(1000, layout.maxX - layout.minX);
        const spanY = Math.max(1000, layout.maxY - layout.minY);
        camRef.current = {
          x: (layout.minX + layout.maxX) / 2,
          y: (layout.minY + layout.maxY) / 2,
          scale: Math.min((width * 0.88) / spanX, (height * 0.88) / spanY),
        };
        draw();
        return;
      }

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const n of targetNodes) {
        if (n.x < minX) minX = n.x;
        if (n.x > maxX) maxX = n.x;
        if (n.y < minY) minY = n.y;
        if (n.y > maxY) maxY = n.y;
      }

      const pad = onlyAllocated ? 1400 : 800;
      const spanX = Math.max(1800, maxX - minX + pad * 2);
      const spanY = Math.max(1800, maxY - minY + pad * 2);
      camRef.current = {
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        scale: Math.min((width * 0.9) / spanX, (height * 0.9) / spanY),
      };
      draw();
    },
    [layout, visibleData.nodes, allocatedSet, draw]
  );

  // Fit to allocated build nodes on initial load or when switching builds
  useEffect(() => {
    if (!layout) return;
    fitCameraToNodes(allocatedSet.size > 0);
  }, [layout, build.id, fitCameraToNodes, allocatedSet.size]);

  // Redraw when search or resize changes
  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const { x: camX, y: camY, scale } = camRef.current;
    const worldX = (mx - rect.width / 2) / scale + camX;
    const worldY = (my - rect.height / 2) / scale + camY;

    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextScale = Math.min(0.32, Math.max(0.015, scale * factor));

    camRef.current = {
      x: worldX - (mx - rect.width / 2) / nextScale,
      y: worldY - (my - rect.height / 2) / nextScale,
      scale: nextScale,
    };
    draw();
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      camRef.current.x -= dx / camRef.current.scale;
      camRef.current.y -= dy / camRef.current.scale;
      if (hoveredNodeIdRef.current !== null) {
        hoveredNodeIdRef.current = null;
        setHoveredNode(null);
      }
      draw();
      return;
    }

    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const { x: camX, y: camY, scale } = camRef.current;
    const wx = (mx - rect.width / 2) / scale + camX;
    const wy = (my - rect.height / 2) / scale + camY;

    const hitRadiusWorld = Math.max(95, 13 / scale);
    let best: PassiveTreeLayoutNode | null = null;
    let bestDistSq = hitRadiusWorld * hitRadiusWorld;

    for (const n of visibleData.nodes) {
      const dx = n.x - wx;
      const dy = n.y - wy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = n;
      }
    }

    const nextId = best ? best.id : null;
    const changed = hoveredNodeIdRef.current !== nextId;
    hoveredNodeIdRef.current = nextId;

    if (best) {
      setHoveredNode({ node: best, screenX: mx, screenY: my, canvasWidth: rect.width });
      if (changed) draw();
    } else if (changed) {
      setHoveredNode(null);
      draw();
    }
  };

  const zoomBy = (factor: number) => {
    camRef.current.scale = Math.min(0.32, Math.max(0.015, camRef.current.scale * factor));
    draw();
  };

  const focusFirstSearchMatch = () => {
    if (searchMatches.size === 0) return;
    const firstId = [...searchMatches][0];
    const node = visibleData.nodeById.get(firstId);
    if (!node) return;
    camRef.current = {
      x: node.x,
      y: node.y,
      scale: Math.max(camRef.current.scale, 0.11),
    };
    draw();
  };

  const hoveredMastery = hoveredNode ? masteryByNodeId.get(hoveredNode.node.id) : undefined;
  const hoveredJewel = hoveredNode ? jewelByNodeId.get(hoveredNode.node.id) : undefined;
  const hoveredAllocated = hoveredNode ? allocatedSet.has(hoveredNode.node.id) : false;

  const hoveredImpact = useMemo(() => {
    if (!hoveredNode) return null;
    if (hoveredJewel) return estimateItemImpact(hoveredJewel, impactCtx);
    if (hoveredMastery && hoveredMastery.stats.length > 0) {
      return estimateStatLinesImpact(hoveredMastery.stats, impactCtx);
    }
    if (hoveredNode.node.stats.length > 0) {
      return estimateStatLinesImpact(hoveredNode.node.stats, impactCtx);
    }
    return null;
  }, [hoveredNode, hoveredJewel, hoveredMastery, impactCtx]);

  // Fetch exact Path of Building calculation on hovered node (debounced + cached per build state & node)
  const hoveredNodeId = hoveredNode?.node.id || null;
  const pobFingerprint = build.pobCode
    ? `${build.pobCode.length}:${build.pobCode.slice(-24)}`
    : '';
  useEffect(() => {
    if (!hoveredNodeId || !build.pobCode) {
      setExactNodeSim(null);
      setExactNodeLoading(false);
      return;
    }
    const cacheKey = `${build.id}:${pobFingerprint}:${hoveredNodeId}`;
    const cached = pobNodeSimCache.get(cacheKey);
    if (cached) {
      setExactNodeSim(cached);
      setExactNodeLoading(false);
      return;
    }

    let cancelled = false;
    setExactNodeSim(null);
    setExactNodeLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/pob-engine/simulate-node', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pobCode: build.pobCode, nodeId: hoveredNodeId }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { simulation?: PoBNodeSimulationResult };
        if (!cancelled && data.simulation?.ok) {
          if (pobNodeSimCache.size > 400) {
            pobNodeSimCache.clear();
          }
          pobNodeSimCache.set(cacheKey, data.simulation);
          setExactNodeSim(data.simulation);
        }
      } catch {
        // Silent fallback to heuristic impact
      } finally {
        if (!cancelled) setExactNodeLoading(false);
      }
    }, 110);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hoveredNodeId, build.id, build.pobCode, pobFingerprint]);

  return (
    <section className="border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
      {/* Canvas Toolbar */}
      <div className="px-4 py-3 border-b border-[#1E2430] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#EFE9DC]">
            Интерактивное дерево талантов ({layout?.version || build.treeVersion})
          </h2>
          <p className="text-[11px] text-[#7D8596]">
            Колесо мыши — зум, перетаскивание — сдвиг, наведение — статы нода/мастери/кластера.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6D7586] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') focusFirstSearchMatch();
              }}
              placeholder="Найти нод (Rage, Block, Minion...)"
              className="w-48 sm:w-56 rounded-lg border border-[#262D3C] bg-[#0B0D11] pl-8 pr-3 py-1.5 text-xs text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54]"
            />
          </div>

          {searchQuery.trim() && (
            <button
              type="button"
              onClick={focusFirstSearchMatch}
              disabled={searchMatches.size === 0}
              className="px-2.5 py-1.5 rounded-lg border border-[#26465C] bg-[#11202B] text-[11px] font-mono text-[#7DD3FC] hover:border-[#38BDF8] disabled:opacity-40 cursor-pointer"
            >
              Найдено: {searchMatches.size}
            </button>
          )}

          <div className="inline-flex items-center rounded-lg border border-[#262D3C] bg-[#0B0D11] divide-x divide-[#262D3C]">
            <button
              type="button"
              onClick={() => zoomBy(1.25)}
              title="Приблизить"
              className="p-1.5 text-[#9AA2B2] hover:text-[#F2D399] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => zoomBy(1 / 1.25)}
              title="Отдалить"
              className="p-1.5 text-[#9AA2B2] hover:text-[#F2D399] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => fitCameraToNodes(true)}
              title="Сфокусировать на взятых нодах билда"
              className="px-2 py-1.5 text-[11px] text-[#D9AD66] hover:text-[#F6DC9D] inline-flex items-center gap-1 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>К билду</span>
            </button>
            <button
              type="button"
              onClick={() => fitCameraToNodes(false)}
              title="Показать всё дерево целиком"
              className="p-1.5 text-[#9AA2B2] hover:text-[#F2D399] cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Viewport */}
      <div
        ref={containerRef}
        className="relative w-full h-[460px] sm:h-[520px] bg-[#080B10] select-none overflow-hidden"
      >
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center gap-2.5 text-xs text-[#949BAA]">
            <Loader2 className="w-4 h-4 animate-spin text-[#C89B54]" />
            <span>Загрузка геометрии дерева талантов PoB...</span>
          </div>
        ) : error ? (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-xs text-[#E56B6B]">
            {error}
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseUp={handleMouseUp}
            onMouseLeave={() => {
              dragRef.current.active = false;
              if (hoveredNodeIdRef.current !== null) {
                hoveredNodeIdRef.current = null;
                setHoveredNode(null);
                draw();
              }
            }}
            onMouseMove={handleMouseMove}
            className="w-full h-full block cursor-grab active:cursor-grabbing"
          />
        )}

        {/* Hover Tooltip (auto-flips left/right away from cursor so it never hides the node) */}
        {hoveredNode && (
          <div
            className={`pointer-events-none absolute z-20 w-[300px] sm:w-[320px] rounded-lg border border-[#3B3224] bg-[#0E1118]/95 backdrop-blur-sm p-3.5 shadow-2xl text-xs space-y-2 top-3 ${
              hoveredNode.screenX < hoveredNode.canvasWidth * 0.5 ? 'right-3' : 'left-3'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold text-[#F5DC9B] leading-snug">
                  {hoveredNode.node.name}
                </div>
                <div className="text-[10px] text-[#8A92A3] mt-0.5">
                  {KIND_LABELS[hoveredNode.node.kind]}
                  {hoveredNode.node.ascendancyName ? ` · ${hoveredNode.node.ascendancyName}` : ''}
                </div>
              </div>
              <span
                className={`text-[10px] font-mono shrink-0 px-1.5 py-0.5 rounded border ${
                  hoveredAllocated || hoveredMastery || hoveredJewel
                    ? 'text-[#6EE7B7] border-[#214B3A] bg-[#10221B]'
                    : 'text-[#8D95A6] border-[#262E3D] bg-[#141821]'
                }`}
              >
                {hoveredAllocated || hoveredMastery || hoveredJewel ? 'Взят' : 'Не взят'}
              </span>
            </div>

            {hoveredNode.node.stats.length > 0 ? (
              <ul className="pt-1.5 border-t border-[#1E2430] space-y-1 text-[11px] text-[#DED9CC] leading-snug">
                {hoveredNode.node.stats.map((st, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="text-[#C89B54] shrink-0">•</span>
                    <span>{st}</span>
                  </li>
                ))}
              </ul>
            ) : !hoveredMastery && !hoveredJewel ? (
              <div className="pt-1.5 border-t border-[#1E2430] text-[11px] text-[#7D8596]">
                {hoveredNode.node.kind === 'mastery'
                  ? 'Мастери-сокет (выберите эффект в PoB при взятии колеса).'
                  : hoveredNode.node.kind === 'jewel'
                    ? 'Свободный сокет самоцвета (можно вставить Jewel или Cluster Jewel).'
                    : 'Стартовый / связующий узел дерева.'}
              </div>
            ) : null}

            {hoveredMastery && (
              <div className="pt-1.5 border-t border-[#1E2430] space-y-0.5">
                <div className="text-[10px] font-medium text-[#7DD3FC]">Выбранное мастери:</div>
                {hoveredMastery.stats.map((st, idx) => (
                  <div key={idx} className="text-[11px] text-[#E0F2FE] leading-snug">
                    • {st}
                  </div>
                ))}
              </div>
            )}

            {hoveredJewel && (
              <div className="pt-1.5 border-t border-[#1E2430] space-y-0.5">
                <div className="text-[10px] font-medium text-[#6EE7B7]">
                  Установлен: {hoveredJewel.name}
                  {hoveredJewel.baseType && hoveredJewel.baseType !== hoveredJewel.name
                    ? ` (${hoveredJewel.baseType})`
                    : ''}
                </div>
                {[
                  ...hoveredJewel.enchantMods,
                  ...hoveredJewel.implicits,
                  ...hoveredJewel.explicits,
                ]
                  .slice(0, 6)
                  .map((m, idx) => (
                    <div key={idx} className="text-[11px] text-[#B8D7C8] leading-snug">
                      • {m}
                    </div>
                  ))}
              </div>
            )}

            {(exactNodeSim || hoveredImpact) && (
              <div className="pt-2 border-t border-[#252C3B] space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10px] font-medium">
                  <span className="text-[#9EA6B6]">
                    {exactNodeSim
                      ? exactNodeSim.wasAllocated
                        ? 'Если убрать этот нод (PoB):'
                        : 'Если взять этот нод (PoB):'
                      : hoveredAllocated || hoveredMastery || hoveredJewel
                        ? 'Расчётный вклад в билд (≈):'
                        : 'Если взять этот нод сейчас (≈):'}
                  </span>
                  {exactNodeSim ? (
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#10241B] border border-[#24543E] text-[#6EE7B7]">
                      Точно PoB
                    </span>
                  ) : exactNodeLoading && build.pobCode ? (
                    <span className="text-[9px] font-mono text-[#8A92A3] inline-flex items-center gap-1">
                      <Loader2 className="w-2.5 h-2.5 animate-spin text-[#C89B54]" />
                      PoB...
                    </span>
                  ) : null}
                </div>

                {exactNodeSim ? (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] tabular-nums">
                      <div className="rounded border border-[#1E2533] bg-[#0B0E14] px-2 py-1">
                        <div className="text-[9px] font-sans text-[#7D8596]">DPS (1 нод)</div>
                        <div
                          className={
                            Math.abs(exactNodeSim.delta.dpsPercent) < 0.05
                              ? 'text-[#7D8596]'
                              : exactNodeSim.delta.dpsDelta >= 0
                                ? 'text-[#6EE7B7]'
                                : 'text-[#F87171]'
                          }
                        >
                          {Math.abs(exactNodeSim.delta.dpsPercent) >= 0.05
                            ? `${formatSignedCompact(exactNodeSim.delta.dpsDelta)} (${formatSignedPct(exactNodeSim.delta.dpsPercent)})`
                            : '0%'}
                        </div>
                      </div>
                      <div className="rounded border border-[#1E2533] bg-[#0B0E14] px-2 py-1">
                        <div className="text-[9px] font-sans text-[#7D8596]">EHP (1 нод)</div>
                        <div
                          className={
                            Math.abs(exactNodeSim.delta.ehpPercent) < 0.05
                              ? 'text-[#7D8596]'
                              : exactNodeSim.delta.ehpDelta >= 0
                                ? 'text-[#7DD3FC]'
                                : 'text-[#F87171]'
                          }
                        >
                          {Math.abs(exactNodeSim.delta.ehpPercent) >= 0.05
                            ? `${formatSignedCompact(exactNodeSim.delta.ehpDelta)} (${formatSignedPct(exactNodeSim.delta.ehpPercent)})`
                            : '0%'}
                        </div>
                      </div>
                    </div>

                    {(exactNodeSim.delta.lifeDelta !== 0 ||
                      exactNodeSim.delta.esDelta !== 0 ||
                      exactNodeSim.delta.physMaxHitDelta !== 0) && (
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10px] tabular-nums">
                        {exactNodeSim.delta.lifeDelta !== 0 && !impactCtx.isCI && (
                          <span className="text-[#FCA5A5]">
                            {formatSignedCompact(exactNodeSim.delta.lifeDelta)} Life
                          </span>
                        )}
                        {exactNodeSim.delta.esDelta !== 0 && (
                          <span className="text-[#93C5FD]">
                            {formatSignedCompact(exactNodeSim.delta.esDelta)} ES
                          </span>
                        )}
                        {exactNodeSim.delta.physMaxHitDelta !== 0 && (
                          <span className="text-[#A7F3D0]">
                            {formatSignedCompact(exactNodeSim.delta.physMaxHitDelta)} Phys Max
                          </span>
                        )}
                      </div>
                    )}

                    {exactNodeSim.pathDelta && exactNodeSim.pathLength > 1 && (
                      <div className="text-[10px] font-mono text-[#B7C0D1] bg-[#121722] border border-[#222B3B] rounded px-2 py-1">
                        Весь путь ({exactNodeSim.pathLength} очк.): DPS{' '}
                        {formatSignedPct(exactNodeSim.pathDelta.dpsPercent)} · EHP{' '}
                        {formatSignedPct(exactNodeSim.pathDelta.ehpPercent)}
                      </div>
                    )}
                  </div>
                ) : hoveredImpact ? (
                  <>
                    {hoveredImpact.hasImpact ? (
                      <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] tabular-nums">
                        <div className="rounded border border-[#1E2533] bg-[#0B0E14] px-2 py-1">
                          <div className="text-[9px] font-sans text-[#7D8596]">DPS</div>
                          <div
                            className={
                              Math.abs(hoveredImpact.dpsPercent) < 0.05
                                ? 'text-[#7D8596]'
                                : hoveredImpact.dpsDelta >= 0
                                  ? 'text-[#6EE7B7]'
                                  : 'text-[#F87171]'
                            }
                          >
                            {Math.abs(hoveredImpact.dpsPercent) >= 0.05
                              ? `${formatSignedCompact(hoveredImpact.dpsDelta)} (${formatSignedPct(hoveredImpact.dpsPercent)})`
                              : '0%'}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2533] bg-[#0B0E14] px-2 py-1">
                          <div className="text-[9px] font-sans text-[#7D8596]">
                            Effective Hit Pool
                          </div>
                          <div
                            className={
                              Math.abs(hoveredImpact.ehpPercent) < 0.05
                                ? 'text-[#7D8596]'
                                : hoveredImpact.ehpDelta >= 0
                                  ? 'text-[#7DD3FC]'
                                  : 'text-[#F87171]'
                            }
                          >
                            {Math.abs(hoveredImpact.ehpPercent) >= 0.05
                              ? `${formatSignedCompact(hoveredImpact.ehpDelta)} (${formatSignedPct(hoveredImpact.ehpPercent)})`
                              : '0%'}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#8D95A6]">
                        Утилитарный / ситуативный нод (прямой DPS ≈ 0%, EHP ≈ 0%)
                      </div>
                    )}

                    {(hoveredImpact.lifeDelta !== 0 && !impactCtx.isCI) ||
                    hoveredImpact.esDelta !== 0 ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] tabular-nums">
                        {hoveredImpact.lifeDelta !== 0 && !impactCtx.isCI && (
                          <span className="text-[#FCA5A5]">
                            {formatSignedCompact(hoveredImpact.lifeDelta)} Life
                          </span>
                        )}
                        {hoveredImpact.esDelta !== 0 && (
                          <span className="text-[#93C5FD]">
                            {formatSignedCompact(hoveredImpact.esDelta)} ES
                          </span>
                        )}
                      </div>
                    ) : null}

                    {hoveredImpact.notes.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {hoveredImpact.notes.map((note, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] text-[#C8B99B] bg-[#181B24] border border-[#272D3C] rounded px-1.5 py-0.5"
                          >
                            {note}
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Legend Bar */}
      <div className="px-4 py-2.5 border-t border-[#1E2430] bg-[#0F131B] flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-[#8E96A6]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#E9BE6B] inline-block" />
          Взятые ноды ({build.allocatedNodesCount})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#C084FC] inline-block" />
          Восхождение ({build.ascendancy})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#38BDF8] inline-block" />
          Мастери ({build.masteriesCount})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rotate-45 bg-[#52D69A] inline-block" />
          Кластер-самоцвет
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rotate-45 bg-[#60A5FA] inline-block" />
          Самоцвет (Jewel)
        </span>
      </div>
    </section>
  );
}
