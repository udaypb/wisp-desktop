import { useEffect, useMemo, useRef, useState } from 'react'
import { LocateFixed, Maximize2, Minus, Plus, RotateCcw } from 'lucide-react'
import type { GraphEdge, GraphNode, GraphNodeType, KnowledgeGraph } from '../../electron/graphWispEngine'

export type GraphLayoutMode = 'force' | 'hierarchy' | 'radial'

type PositionedNode = GraphNode & {
  x: number
  y: number
  vx: number
  vy: number
  fx?: number
  fy?: number
  radius: number
}

const NODE_COLORS: Record<GraphNodeType, { fill: string; stroke: string; darkText: string; lightText: string }> = {
  document: { fill: '#38bdf8', stroke: '#0284c7', darkText: '#e0f2fe', lightText: '#0c4a6e' },
  folder: { fill: '#64748b', stroke: '#475569', darkText: '#e2e8f0', lightText: '#1e293b' },
  section: { fill: '#818cf8', stroke: '#4f46e5', darkText: '#e0e7ff', lightText: '#312e81' },
  chunk: { fill: '#2dd4bf', stroke: '#0d9488', darkText: '#ccfbf1', lightText: '#115e59' },
  category: { fill: '#ec4899', stroke: '#be185d', darkText: '#fce7f3', lightText: '#831843' },
  concept: { fill: '#fb923c', stroke: '#ea580c', darkText: '#ffedd5', lightText: '#7c2d12' },
  entity: { fill: '#fbbf24', stroke: '#d97706', darkText: '#fef3c7', lightText: '#78350f' },
  symbol: { fill: '#c084fc', stroke: '#9333ea', darkText: '#f3e8ff', lightText: '#581c87' },
  tag: { fill: '#34d399', stroke: '#059669', darkText: '#d1fae5', lightText: '#064e3b' },
  external_ref: { fill: '#94a3b8', stroke: '#64748b', darkText: '#cbd5e1', lightText: '#334155' },
  annotation: { fill: '#f472b6', stroke: '#db2777', darkText: '#fce7f3', lightText: '#831843' },
}

const TYPE_TIER: Record<GraphNodeType, number> = {
  category: 0,
  folder: 0,
  document: 1,
  section: 2,
  chunk: 2,
  symbol: 3,
  entity: 3,
  concept: 4,
  tag: 4,
  annotation: 4,
  external_ref: 5,
}

function nodeRadius(n: GraphNode): number {
  const base =
    n.type === 'category'
      ? 13
      : n.type === 'document'
        ? 11
        : n.type === 'folder'
          ? 10
          : n.type === 'section'
            ? 8
            : n.type === 'chunk'
              ? 6.5
              : n.type === 'tag' || n.type === 'external_ref'
                ? 6.5
                : 8.5
  return base + Math.min(8, n.weight * 5 + Math.sqrt(n.degree) * 0.9)
}

function seededAngle(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 3600) * (Math.PI / 1800)
}

export function GraphCanvas({
  graph,
  visibleNodeTypes,
  visibleEdgeTypes,
  selectedClusterId,
  selectedNodeId,
  selectedEdgeId,
  focusNodeId,
  highlightedPathIds,
  layoutMode,
  onSelectNode,
  onSelectEdge,
  onToggleFocus,
}: {
  graph: KnowledgeGraph
  visibleNodeTypes: Set<GraphNodeType>
  visibleEdgeTypes: Set<string>
  selectedClusterId: string | null
  selectedNodeId: string | null
  selectedEdgeId: string | null
  focusNodeId: string | null
  highlightedPathIds: string[]
  layoutMode: GraphLayoutMode
  onSelectNode: (nodeId: string | null) => void
  onSelectEdge: (edgeId: string | null) => void
  onToggleFocus: (nodeId: string) => void
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const simNodesRef = useRef<PositionedNode[]>([])
  const simMapRef = useRef<Map<string, PositionedNode>>(new Map())
  const cameraRef = useRef({ x: 0, y: 0, scale: 1 })
  const hoveredNodeRef = useRef<string | null>(null)
  const dragRef = useRef<{
    kind: 'pan' | 'node'
    nodeId?: string
    startX: number
    startY: number
    origX: number
    origY: number
    moved: boolean
  } | null>(null)
  const [hoverInfo, setHoverInfo] = useState<{ label: string; type: string; degree: number; x: number; y: number } | null>(null)
  const [zoomPct, setZoomPct] = useState(100)
  const userMovedCameraRef = useRef(false)

  const { filteredNodes, filteredEdges } = useMemo(() => {
    const baseNodes = graph.nodes.filter((n) => {
      if (!visibleNodeTypes.has(n.type)) return false
      if (selectedClusterId && n.clusterId !== selectedClusterId) return false
      return true
    })
    const baseSet = new Set(baseNodes.map((n) => n.id))
    let edges = graph.edges.filter((e) => visibleEdgeTypes.has(e.type) && baseSet.has(e.source) && baseSet.has(e.target))

    if (focusNodeId && baseSet.has(focusNodeId)) {
      const egoIds = new Set<string>([focusNodeId])
      for (const e of edges) {
        if (e.source === focusNodeId) egoIds.add(e.target)
        if (e.target === focusNodeId) egoIds.add(e.source)
      }
      const egoNodes = baseNodes.filter((n) => egoIds.has(n.id))
      edges = edges.filter((e) => egoIds.has(e.source) && egoIds.has(e.target))
      return { filteredNodes: egoNodes, filteredEdges: edges }
    }

    return { filteredNodes: baseNodes, filteredEdges: edges }
  }, [graph.nodes, graph.edges, visibleNodeTypes, visibleEdgeTypes, selectedClusterId, focusNodeId])

  // Initialize / update node positions when graph, filters, or layoutMode changes
  useEffect(() => {
    const prevMap = simMapRef.current
    const nCount = filteredNodes.length
    const nextNodes: PositionedNode[] = []
    const nextMap = new Map<string, PositionedNode>()

    if (layoutMode === 'hierarchy') {
      const tiers = new Map<number, GraphNode[]>()
      for (const n of filteredNodes) {
        const t = TYPE_TIER[n.type] ?? 3
        if (!tiers.has(t)) tiers.set(t, [])
        tiers.get(t)!.push(n)
      }
      const tierKeys = Array.from(tiers.keys()).sort((a, b) => a - b)
      tierKeys.forEach((tier, tIdx) => {
        const row = tiers.get(tier)!
        const y = (tIdx - (tierKeys.length - 1) / 2) * 145
        const spacing = Math.max(76, Math.min(130, 1100 / Math.max(1, row.length)))
        row.forEach((n, i) => {
          const x = (i - (row.length - 1) / 2) * spacing
          const p: PositionedNode = { ...n, x, y, vx: 0, vy: 0, fx: x, fy: y, radius: nodeRadius(n) }
          nextNodes.push(p)
          nextMap.set(n.id, p)
        })
      })
    } else if (layoutMode === 'radial') {
      const centerId = focusNodeId || selectedNodeId || filteredNodes[0]?.id
      const centerNode = filteredNodes.find((n) => n.id === centerId) ?? filteredNodes[0]
      const hop1 = new Set<string>()
      for (const e of filteredEdges) {
        if (centerNode && e.source === centerNode.id) hop1.add(e.target)
        if (centerNode && e.target === centerNode.id) hop1.add(e.source)
      }
      const ring1 = filteredNodes.filter((n) => centerNode && n.id !== centerNode.id && hop1.has(n.id))
      const ring2 = filteredNodes.filter((n) => centerNode && n.id !== centerNode.id && !hop1.has(n.id))

      if (centerNode) {
        const p: PositionedNode = { ...centerNode, x: 0, y: 0, vx: 0, vy: 0, fx: 0, fy: 0, radius: nodeRadius(centerNode) }
        nextNodes.push(p)
        nextMap.set(centerNode.id, p)
      }
      ring1.forEach((n, idx) => {
        const angle = (idx / Math.max(1, ring1.length)) * Math.PI * 2
        const r = Math.max(170, ring1.length * 14)
        const x = Math.cos(angle) * r
        const y = Math.sin(angle) * r
        const p: PositionedNode = { ...n, x, y, vx: 0, vy: 0, fx: x, fy: y, radius: nodeRadius(n) }
        nextNodes.push(p)
        nextMap.set(n.id, p)
      })
      ring2.forEach((n, idx) => {
        const angle = (idx / Math.max(1, ring2.length)) * Math.PI * 2 + 0.25
        const r = Math.max(320, ring1.length * 14 + 170)
        const x = Math.cos(angle) * r
        const y = Math.sin(angle) * r
        const p: PositionedNode = { ...n, x, y, vx: 0, vy: 0, fx: x, fy: y, radius: nodeRadius(n) }
        nextNodes.push(p)
        nextMap.set(n.id, p)
      })
    } else {
      const spread = Math.max(180, Math.sqrt(Math.max(1, nCount)) * 58)
      filteredNodes.forEach((n, idx) => {
        const prev = prevMap.get(n.id)
        const metaX = typeof n.metadata?.x === 'number' ? n.metadata.x : undefined
        const metaY = typeof n.metadata?.y === 'number' ? n.metadata.y : undefined
        const angle = seededAngle(n.id) + idx * 0.13
        const ring = 0.25 + ((idx % 7) / 7) * 0.75
        const x = prev?.x ?? metaX ?? Math.cos(angle) * spread * ring
        const y = prev?.y ?? metaY ?? Math.sin(angle) * spread * ring
        const p: PositionedNode = {
          ...n,
          x,
          y,
          vx: prev?.vx ?? 0,
          vy: prev?.vy ?? 0,
          radius: nodeRadius(n),
        }
        nextNodes.push(p)
        nextMap.set(n.id, p)
      })
    }

    simNodesRef.current = nextNodes
    simMapRef.current = nextMap
  }, [filteredNodes, filteredEdges, layoutMode, focusNodeId, selectedNodeId])

  function fitToView() {
    const canvas = canvasRef.current
    const nodes = simNodesRef.current
    if (!canvas || nodes.length === 0) {
      cameraRef.current = { x: 0, y: 0, scale: 1 }
      setZoomPct(100)
      return
    }
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const n of nodes) {
      minX = Math.min(minX, n.x - n.radius - 64)
      maxX = Math.max(maxX, n.x + n.radius + 64)
      minY = Math.min(minY, n.y - n.radius - 28)
      maxY = Math.max(maxY, n.y + n.radius + 42)
    }
    const rect = canvas.getBoundingClientRect()
    const spanX = Math.max(180, maxX - minX + 90)
    const spanY = Math.max(180, maxY - minY + 90)
    const scale = Math.max(0.18, Math.min(1.25, Math.min(rect.width / spanX, rect.height / spanY)))
    cameraRef.current = {
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      scale,
    }
    setZoomPct(Math.round(scale * 100))
  }

  useEffect(() => {
    userMovedCameraRef.current = false
    const t1 = window.setTimeout(() => {
      if (!userMovedCameraRef.current) fitToView()
    }, 120)
    const t2 = window.setTimeout(() => {
      if (!userMovedCameraRef.current) fitToView()
    }, 750)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
    }
  }, [graph.graphId, layoutMode, focusNodeId, selectedClusterId])

  // Main physics + render animation loop
  useEffect(() => {
    let rafId = 0
    let ticks = 0
    const pathSet = new Set(highlightedPathIds)
    const pathEdgePairs = new Set<string>()
    for (let i = 0; i < highlightedPathIds.length - 1; i++) {
      const a = highlightedPathIds[i]!
      const b = highlightedPathIds[i + 1]!
      pathEdgePairs.add(`${a}->${b}`)
      pathEdgePairs.add(`${b}->${a}`)
    }

    const renderFrame = () => {
      const canvas = canvasRef.current
      const container = containerRef.current
      if (!canvas || !container) return

      const dpr = window.devicePixelRatio || 1
      const w = container.clientWidth
      const h = container.clientHeight
      if (w > 0 && h > 0 && (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr))) {
        canvas.width = Math.floor(w * dpr)
        canvas.height = Math.floor(h * dpr)
      }

      const nodes = simNodesRef.current
      const nodeMap = simMapRef.current

      // Run force-directed step for the first ~240 frames or while dragging
      if (layoutMode === 'force' && nodes.length > 1 && (ticks < 240 || dragRef.current?.kind === 'node')) {
        const repulsion = nodes.length > 260 ? 1150 : 1900
        const maxPairs = nodes.length > 350 ? 120 : nodes.length
        for (let i = 0; i < nodes.length; i++) {
          const a = nodes[i]!
          if (a.fx !== undefined && a.fy !== undefined) continue
          // Center gravity
          a.vx -= a.x * 0.0022
          a.vy -= a.y * 0.0022
          const step = nodes.length > maxPairs ? Math.ceil(nodes.length / maxPairs) : 1
          for (let j = i + step; j < nodes.length; j += step) {
            const b = nodes[j]!
            let dx = a.x - b.x
            let dy = a.y - b.y
            let distSq = dx * dx + dy * dy
            if (distSq < 1) {
              dx = 0.7
              dy = -0.7
              distSq = 1
            }
            if (distSq > 260000) continue
            const force = (repulsion * step) / distSq
            const fx = dx * force * 0.08
            const fy = dy * force * 0.08
            a.vx += fx
            a.vy += fy
            if (b.fx === undefined) {
              b.vx -= fx
              b.vy -= fy
            }
          }
        }

        for (const e of filteredEdges) {
          const s = nodeMap.get(e.source)
          const t = nodeMap.get(e.target)
          if (!s || !t) continue
          const dx = t.x - s.x
          const dy = t.y - s.y
          const dist = Math.hypot(dx, dy) || 1
          const targetLen = e.type === 'CONTAINS' ? 75 : e.type === 'SHARES_CONCEPT' ? 145 : 110
          const pull = (dist - targetLen) * 0.009 * (0.5 + e.weight * 0.5)
          const px = (dx / dist) * pull
          const py = (dy / dist) * pull
          if (s.fx === undefined) {
            s.vx += px
            s.vy += py
          }
          if (t.fx === undefined) {
            t.vx -= px
            t.vy -= py
          }
        }

        for (const n of nodes) {
          if (n.fx !== undefined && n.fy !== undefined) {
            n.x = n.fx
            n.y = n.fy
            n.vx = 0
            n.vy = 0
            continue
          }
          n.vx *= 0.82
          n.vy *= 0.82
          const speed = Math.hypot(n.vx, n.vy)
          if (speed > 18) {
            n.vx = (n.vx / speed) * 18
            n.vy = (n.vy / speed) * 18
          }
          n.x += n.vx
          n.y += n.vy
        }
        ticks++
      }

      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, w, h)

      // Subtle dot grid background
      const cam = cameraRef.current
      const gridStep = 36 * cam.scale
      if (gridStep >= 10) {
        const offX = ((w / 2 - cam.x * cam.scale) % gridStep + gridStep) % gridStep
        const offY = ((h / 2 - cam.y * cam.scale) % gridStep + gridStep) % gridStep
        ctx.fillStyle = isDark ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.06)'
        for (let gx = offX; gx < w; gx += gridStep) {
          for (let gy = offY; gy < h; gy += gridStep) {
            ctx.fillRect(gx, gy, 1.2, 1.2)
          }
        }
      }

      ctx.translate(w / 2, h / 2)
      ctx.scale(cam.scale, cam.scale)
      ctx.translate(-cam.x, -cam.y)

      const activeFocusId = hoveredNodeRef.current ?? selectedNodeId
      const neighborSet = new Set<string>()
      if (activeFocusId) {
        neighborSet.add(activeFocusId)
        for (const e of filteredEdges) {
          if (e.source === activeFocusId) neighborSet.add(e.target)
          if (e.target === activeFocusId) neighborSet.add(e.source)
        }
      }

      // Draw edges
      for (const e of filteredEdges) {
        const s = nodeMap.get(e.source)
        const t = nodeMap.get(e.target)
        if (!s || !t) continue

        const isPath = pathEdgePairs.has(`${e.source}->${e.target}`)
        const isSelected = e.id === selectedEdgeId
        const isAdjacent = activeFocusId ? e.source === activeFocusId || e.target === activeFocusId : false
        const dimmed = Boolean(activeFocusId && !isAdjacent && !isPath && !isSelected)

        ctx.save()
        if (e.provenance === 'llm' || e.type === 'RELATES_TO' || e.type === 'DEPENDS_ON' || e.type === 'CONTRADICTS') {
          ctx.setLineDash([5, 4])
        }
        ctx.lineWidth = isPath || isSelected ? 2.6 / Math.sqrt(cam.scale) : (isAdjacent ? 1.5 : 0.9) / Math.sqrt(cam.scale)
        if (isPath) {
          ctx.strokeStyle = '#f97316'
        } else if (isSelected) {
          ctx.strokeStyle = '#38bdf8'
        } else if (e.type === 'CONTRADICTS') {
          ctx.strokeStyle = dimmed ? 'rgba(244,63,94,0.12)' : 'rgba(244,63,94,0.72)'
        } else if (e.type === 'LINKS_TO' || e.type === 'IMPORTS') {
          ctx.strokeStyle = dimmed
            ? isDark
              ? 'rgba(56,189,248,0.08)'
              : 'rgba(2,132,199,0.08)'
            : isDark
              ? 'rgba(56,189,248,0.48)'
              : 'rgba(2,132,199,0.48)'
        } else {
          ctx.strokeStyle = dimmed
            ? isDark
              ? 'rgba(148,163,184,0.07)'
              : 'rgba(71,85,105,0.07)'
            : isDark
              ? 'rgba(148,163,184,0.28)'
              : 'rgba(71,85,105,0.25)'
        }

        ctx.beginPath()
        ctx.moveTo(s.x, s.y)
        ctx.lineTo(t.x, t.y)
        ctx.stroke()
        ctx.restore()
      }

      // Draw nodes
      for (const n of nodes) {
        const palette = NODE_COLORS[n.type] ?? NODE_COLORS.concept
        const isSelected = n.id === selectedNodeId
        const isHovered = n.id === hoveredNodeRef.current
        const isPath = pathSet.has(n.id)
        const dimmed = Boolean(activeFocusId && !neighborSet.has(n.id) && !isPath)

        ctx.save()
        ctx.globalAlpha = dimmed ? 0.2 : 1

        if (isSelected || isHovered || isPath) {
          ctx.beginPath()
          ctx.arc(n.x, n.y, n.radius + 4, 0, Math.PI * 2)
          ctx.fillStyle = isPath ? 'rgba(249,115,22,0.26)' : 'rgba(56,189,248,0.24)'
          ctx.fill()
        }

        ctx.beginPath()
        if (n.type === 'document') {
          const r = n.radius
          ctx.roundRect(n.x - r, n.y - r * 0.85, r * 2, r * 1.7, 4)
        } else if (n.type === 'symbol') {
          const r = n.radius * 1.05
          ctx.moveTo(n.x, n.y - r)
          ctx.lineTo(n.x + r, n.y)
          ctx.lineTo(n.x, n.y + r)
          ctx.lineTo(n.x - r, n.y)
          ctx.closePath()
        } else {
          ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2)
        }

        ctx.fillStyle = palette.fill
        ctx.fill()
        ctx.lineWidth = isSelected || isPath ? 2.2 : 1.2
        ctx.strokeStyle = isPath ? '#f97316' : isSelected ? '#ffffff' : palette.stroke
        ctx.stroke()

        // Progressive label visibility so large graphs stay clean
        const showLabel =
          isSelected ||
          isHovered ||
          isPath ||
          neighborSet.has(n.id) ||
          cam.scale >= 0.82 ||
          (cam.scale >= 0.45 && (n.type === 'document' || n.weight >= 0.52 || n.degree >= 4))

        if (showLabel) {
          const fontSize = Math.max(9.5, Math.min(13, 11 / Math.sqrt(cam.scale)))
          ctx.font = `${isSelected || n.type === 'document' ? '600' : '500'} ${fontSize}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'top'
          const label = n.label.length > 26 ? `${n.label.slice(0, 24)}…` : n.label
          const textY = n.y + n.radius + 4
          const textW = ctx.measureText(label).width
          ctx.fillStyle = isDark ? 'rgba(15,17,23,0.78)' : 'rgba(255,255,255,0.85)'
          ctx.fillRect(n.x - textW / 2 - 4, textY - 1, textW + 8, fontSize + 3)
          ctx.fillStyle = isDark ? palette.darkText : palette.lightText
          ctx.fillText(label, n.x, textY)
        }

        ctx.restore()
      }

      ctx.restore()
      rafId = window.requestAnimationFrame(renderFrame)
    }

    rafId = window.requestAnimationFrame(renderFrame)
    return () => window.cancelAnimationFrame(rafId)
  }, [filteredEdges, highlightedPathIds, layoutMode, selectedNodeId, selectedEdgeId])

  function screenToWorld(clientX: number, clientY: number) {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    const cam = cameraRef.current
    return {
      x: (clientX - rect.left - rect.width / 2) / cam.scale + cam.x,
      y: (clientY - rect.top - rect.height / 2) / cam.scale + cam.y,
    }
  }

  function findHitNode(wx: number, wy: number): PositionedNode | null {
    const nodes = simNodesRef.current
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]!
      if (Math.hypot(wx - n.x, wy - n.y) <= n.radius + 5) return n
    }
    return null
  }

  function findHitEdge(wx: number, wy: number): GraphEdge | null {
    const nodeMap = simMapRef.current
    const threshold = 7 / cameraRef.current.scale
    for (const e of filteredEdges) {
      const s = nodeMap.get(e.source)
      const t = nodeMap.get(e.target)
      if (!s || !t) continue
      const dx = t.x - s.x
      const dy = t.y - s.y
      const lenSq = dx * dx + dy * dy
      if (lenSq === 0) continue
      const proj = Math.max(0, Math.min(1, ((wx - s.x) * dx + (wy - s.y) * dy) / lenSq))
      const px = s.x + proj * dx
      const py = s.y + proj * dy
      if (Math.hypot(wx - px, wy - py) <= threshold) return e
    }
    return null
  }

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        onMouseDown={(e) => {
          const world = screenToWorld(e.clientX, e.clientY)
          const hit = findHitNode(world.x, world.y)
          if (hit) {
            dragRef.current = {
              kind: 'node',
              nodeId: hit.id,
              startX: e.clientX,
              startY: e.clientY,
              origX: hit.x,
              origY: hit.y,
              moved: false,
            }
          } else {
            dragRef.current = {
              kind: 'pan',
              startX: e.clientX,
              startY: e.clientY,
              origX: cameraRef.current.x,
              origY: cameraRef.current.y,
              moved: false,
            }
          }
        }}
        onMouseMove={(e) => {
          const drag = dragRef.current
          if (drag) {
            const dx = e.clientX - drag.startX
            const dy = e.clientY - drag.startY
            if (Math.hypot(dx, dy) > 3) drag.moved = true
            if (drag.kind === 'pan') {
              if (drag.moved) userMovedCameraRef.current = true
              cameraRef.current.x = drag.origX - dx / cameraRef.current.scale
              cameraRef.current.y = drag.origY - dy / cameraRef.current.scale
            } else if (drag.kind === 'node' && drag.nodeId) {
              const n = simMapRef.current.get(drag.nodeId)
              if (n) {
                n.x = drag.origX + dx / cameraRef.current.scale
                n.y = drag.origY + dy / cameraRef.current.scale
                n.fx = n.x
                n.fy = n.y
              }
            }
            return
          }

          const world = screenToWorld(e.clientX, e.clientY)
          const hit = findHitNode(world.x, world.y)
          hoveredNodeRef.current = hit?.id ?? null
          if (hit) {
            const rect = canvasRef.current?.getBoundingClientRect()
            setHoverInfo({
              label: hit.label,
              type: hit.type,
              degree: hit.degree,
              x: e.clientX - (rect?.left ?? 0),
              y: e.clientY - (rect?.top ?? 0),
            })
          } else {
            setHoverInfo(null)
          }
        }}
        onMouseUp={(e) => {
          const drag = dragRef.current
          dragRef.current = null
          if (drag && !drag.moved) {
            const world = screenToWorld(e.clientX, e.clientY)
            const hitNode = findHitNode(world.x, world.y)
            if (hitNode) {
              onSelectEdge(null)
              onSelectNode(hitNode.id)
              return
            }
            const hitEdge = findHitEdge(world.x, world.y)
            if (hitEdge) {
              onSelectNode(null)
              onSelectEdge(hitEdge.id)
              return
            }
            onSelectNode(null)
            onSelectEdge(null)
          }
        }}
        onDoubleClick={(e) => {
          const world = screenToWorld(e.clientX, e.clientY)
          const hit = findHitNode(world.x, world.y)
          if (hit) onToggleFocus(hit.id)
        }}
        onWheel={(e) => {
          e.preventDefault()
          userMovedCameraRef.current = true
          const canvas = canvasRef.current
          if (!canvas) return
          const rect = canvas.getBoundingClientRect()
          const cam = cameraRef.current
          const before = screenToWorld(e.clientX, e.clientY)
          const factor = e.deltaY < 0 ? 1.12 : 0.89
          const nextScale = Math.max(0.15, Math.min(3.5, cam.scale * factor))
          cam.scale = nextScale
          cam.x = before.x - (e.clientX - rect.left - rect.width / 2) / nextScale
          cam.y = before.y - (e.clientY - rect.top - rect.height / 2) / nextScale
          setZoomPct(Math.round(nextScale * 100))
        }}
      />

      {hoverInfo ? (
        <div
          className="wisp-glass-modal pointer-events-none absolute z-20 rounded-lg px-2.5 py-1.5 text-[11px] shadow-md"
          style={{ left: Math.min(hoverInfo.x + 12, (containerRef.current?.clientWidth ?? 400) - 180), top: Math.max(8, hoverInfo.y - 36) }}
        >
          <div className="font-semibold text-wisp-text">{hoverInfo.label}</div>
          <div className="font-mono text-[10px] text-wisp-text-muted">
            {hoverInfo.type} · {hoverInfo.degree} links · dbl-click focus
          </div>
        </div>
      ) : null}

      {/* Bottom-left stats & focus indicator */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2">
        <div className="wisp-glass-card pointer-events-auto rounded-lg px-2.5 py-1 font-mono text-[11px] text-wisp-text-secondary">
          {filteredNodes.length} nodes · {filteredEdges.length} edges
          {graph.buildDurationMs !== undefined ? ` · ${graph.buildDurationMs}ms` : ''}
        </div>
        {focusNodeId ? (
          <button
            type="button"
            onClick={() => onToggleFocus(focusNodeId)}
            className="wisp-btn-primary pointer-events-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium"
          >
            <LocateFixed size={12} />
            1-Hop Focus Active · Exit
          </button>
        ) : null}
      </div>

      {/* Bottom-right zoom controls */}
      <div className="wisp-glass-card absolute bottom-3 right-3 flex items-center gap-1 rounded-lg p-1">
        <button
          type="button"
          onClick={() => {
            cameraRef.current.scale = Math.max(0.15, cameraRef.current.scale * 0.85)
            setZoomPct(Math.round(cameraRef.current.scale * 100))
          }}
          title="Zoom out"
          aria-label="Zoom out"
          className="wisp-btn-subtle grid h-7 w-7 place-items-center rounded-md"
        >
          <Minus size={13} />
        </button>
        <span className="w-10 text-center font-mono text-[10px] text-wisp-text-secondary">{zoomPct}%</span>
        <button
          type="button"
          onClick={() => {
            cameraRef.current.scale = Math.min(3.5, cameraRef.current.scale * 1.18)
            setZoomPct(Math.round(cameraRef.current.scale * 100))
          }}
          title="Zoom in"
          aria-label="Zoom in"
          className="wisp-btn-subtle grid h-7 w-7 place-items-center rounded-md"
        >
          <Plus size={13} />
        </button>
        <button
          type="button"
          onClick={() => fitToView()}
          title="Fit graph to view"
          aria-label="Fit graph to view"
          className="wisp-btn-subtle grid h-7 w-7 place-items-center rounded-md"
        >
          <Maximize2 size={13} />
        </button>
        <button
          type="button"
          onClick={() => {
            for (const n of simNodesRef.current) {
              n.fx = undefined
              n.fy = undefined
            }
            fitToView()
          }}
          title="Reset pinned positions & fit"
          aria-label="Reset layout"
          className="wisp-btn-subtle grid h-7 w-7 place-items-center rounded-md"
        >
          <RotateCcw size={13} />
        </button>
      </div>
    </div>
  )
}
