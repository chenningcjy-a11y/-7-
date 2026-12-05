import React, { useId, useState } from "react";
import { Image as ImageIcon, Loader2, Maximize2, X } from "lucide-react";
import type { FigurePrimitive, QuestionFigureSpec } from "../types";

interface QuestionFigureProps {
  questionNumber: number;
  hasFigure?: boolean;
  imageUrl?: string;
  imageAlt?: string;
  figureSpec?: QuestionFigureSpec;
  isLoadingFigure?: boolean;
}

function safeColor(color: string | undefined, fallback: string): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  if (/^(none|transparent|currentColor)$/i.test(trimmed)) return trimmed;
  return fallback;
}

function safePoints(points: string | undefined): string {
  if (!points) return "";
  return points
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [x, y] = pair.split(",").map(Number);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        return `${x},${y}`;
      }
      return null;
    })
    .filter(Boolean)
    .join(" ");
}

function buildSpringPath(x1: number, y1: number, x2: number, y2: number, coils = 7): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 10) return `M ${x1} ${y1} L ${x2} ${y2}`;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const lead = Math.min(12, len * 0.15);
  const bodyLen = len - 2 * lead;
  const amp = 7;

  const pts: string[] = [`M ${x1} ${y1}`, `L ${x1 + ux * lead} ${y1 + uy * lead}`];
  for (let i = 0; i <= coils * 2; i++) {
    const t = i / (coils * 2);
    const dist = lead + t * bodyLen;
    const offset = i === 0 || i === coils * 2 ? 0 : i % 2 === 1 ? amp : -amp;
    const px = x1 + ux * dist + nx * offset;
    const py = y1 + uy * dist + ny * offset;
    pts.push(`L ${px.toFixed(1)} ${py.toFixed(1)}`);
  }
  pts.push(`L ${x2} ${y2}`);
  return pts.join(" ");
}

function renderPrimitive(p: FigurePrimitive, idx: number, arrowId: string, redArrowId: string): React.ReactNode {
  const stroke = safeColor(p.stroke, "#0F172A");
  const fill = safeColor(p.fill, "none");
  const hasX2 = Number.isFinite(Number(p.x2));
  const hasY2 = Number.isFinite(Number(p.y2));
  const x1 = Number(p.x1) || 0;
  const y1 = Number(p.y1) || 0;
  const x2 = hasX2 ? Number(p.x2) : x1;
  const y2 = hasY2 ? Number(p.y2) : y1;
  const w = Number(p.width) > 0 ? Number(p.width) : hasX2 && x2 > x1 ? x2 - x1 : 80;
  const h = Number(p.height) > 0 ? Number(p.height) : hasY2 && y2 > y1 ? y2 - y1 : 48;

  switch (p.kind) {
    case "ground": {
      const gx1 = Number.isFinite(Number(p.x1)) ? Number(p.x1) : 40;
      const gy1 = Number.isFinite(Number(p.y1)) ? Number(p.y1) : 190;
      const gx2 = hasX2 ? Number(p.x2) : 400;
      const gy2 = hasY2 ? Number(p.y2) : gy1;
      const hatches: number[] = [];
      for (let x = Math.min(gx1, gx2) + 8; x < Math.max(gx1, gx2); x += 14) {
        hatches.push(x);
      }
      return (
        <g key={idx}>
          <line x1={gx1} y1={gy1} x2={gx2} y2={gy2} stroke="#334155" strokeWidth={2} />
          {hatches.map((hx) => (
            <line
              key={hx}
              x1={hx}
              y1={gy1}
              x2={hx - 8}
              y2={gy1 + 9}
              stroke="#94A3B8"
              strokeWidth={1.25}
            />
          ))}
          {p.label && (
            <text x={gx2 - 6} y={gy1 - 6} fontSize={12} fill="#475569" textAnchor="end">
              {p.label}
            </text>
          )}
        </g>
      );
    }

    case "cuboid": {
      const d = Number(p.depth) > 0 ? Number(p.depth) : Math.min(w, h) * 0.35 || 22;
      const dx = d * 0.78;
      const dy = -d * 0.55;
      const frontFill = fill === "none" ? "#F1F5F9" : fill;
      const topPts = `${x1},${y1} ${x1 + dx},${y1 + dy} ${x1 + w + dx},${y1 + dy} ${x1 + w},${y1}`;
      const sidePts = `${x1 + w},${y1} ${x1 + w + dx},${y1 + dy} ${x1 + w + dx},${y1 + h + dy} ${x1 + w},${y1 + h}`;
      return (
        <g key={idx}>
          {/* Hidden back edges */}
          <line
            x1={x1 + dx}
            y1={y1 + dy}
            x2={x1 + dx}
            y2={y1 + h + dy}
            stroke="#94A3B8"
            strokeWidth={1.1}
            strokeDasharray="4 3"
          />
          <line
            x1={x1}
            y1={y1 + h}
            x2={x1 + dx}
            y2={y1 + h + dy}
            stroke="#94A3B8"
            strokeWidth={1.1}
            strokeDasharray="4 3"
          />
          <line
            x1={x1 + dx}
            y1={y1 + h + dy}
            x2={x1 + w + dx}
            y2={y1 + h + dy}
            stroke="#94A3B8"
            strokeWidth={1.1}
            strokeDasharray="4 3"
          />
          {/* Top & right faces */}
          <polygon points={topPts} fill="#E2E8F0" stroke={stroke} strokeWidth={1.75} strokeLinejoin="round" />
          <polygon points={sidePts} fill="#CBD5E1" stroke={stroke} strokeWidth={1.75} strokeLinejoin="round" />
          {/* Front face */}
          <rect
            x={x1}
            y={y1}
            width={w}
            height={h}
            fill={frontFill}
            stroke={stroke}
            strokeWidth={1.75}
            rx={1}
          />
          {p.label && (
            <text
              x={x1 + w / 2}
              y={y1 + h / 2 + 5}
              fontSize={13}
              fontWeight={600}
              fill="#0F172A"
              textAnchor="middle"
            >
              {p.label}
            </text>
          )}
        </g>
      );
    }

    case "rect": {
      const rectFill = fill === "none" ? "#F1F5F9" : fill;
      return (
        <g key={idx}>
          <rect x={x1} y={y1} width={w} height={h} fill={rectFill} stroke={stroke} strokeWidth={1.75} rx={2} />
          {p.label && (
            <text
              x={x1 + w / 2}
              y={y1 + h / 2 + 5}
              fontSize={13}
              fontWeight={600}
              fill="#0F172A"
              textAnchor="middle"
            >
              {p.label}
            </text>
          )}
        </g>
      );
    }

    case "circle": {
      const r = Math.max(2, Number(p.r) || 18);
      return (
        <g key={idx}>
          <circle cx={x1} cy={y1} r={r} fill={fill} stroke={stroke} strokeWidth={1.75} />
          {p.label && (
            <text x={x1} y={y1 + 4} fontSize={12} fontWeight={600} fill="#0F172A" textAnchor="middle">
              {p.label}
            </text>
          )}
        </g>
      );
    }

    case "line":
      return (
        <g key={idx}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={1.75} strokeLinecap="round" />
          {p.label && (
            <text x={(x1 + x2) / 2 + 6} y={(y1 + y2) / 2 - 6} fontSize={12} fill={stroke} fontWeight={500}>
              {p.label}
            </text>
          )}
        </g>
      );

    case "dashed_line":
      return (
        <g key={idx}>
          <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={safeColor(p.stroke, "#64748B")}
            strokeWidth={1.3}
            strokeDasharray="5 4"
          />
          {p.label && (
            <text x={(x1 + x2) / 2 + 6} y={(y1 + y2) / 2 - 5} fontSize={12} fill="#475569">
              {p.label}
            </text>
          )}
        </g>
      );

    case "arrow": {
      const arrowStroke = safeColor(p.stroke, "#0284C7");
      const isRed = arrowStroke.toLowerCase().includes("dc2626") || arrowStroke.toLowerCase().includes("ef4444");
      const markerUrl = `url(#${isRed ? redArrowId : arrowId})`;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const isVertical = Math.abs(dy) > Math.abs(dx);
      return (
        <g key={idx}>
          <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={arrowStroke}
            strokeWidth={2}
            markerEnd={markerUrl}
            strokeLinecap="round"
          />
          {p.label && (
            <text
              x={isVertical ? x2 + 10 : mx}
              y={isVertical ? my + 4 : y2 - 8}
              fontSize={13}
              fontWeight={600}
              fill={arrowStroke}
              textAnchor={isVertical ? "start" : "middle"}
            >
              {p.label}
            </text>
          )}
        </g>
      );
    }

    case "polygon": {
      const pts = safePoints(p.points);
      if (!pts) return null;
      const polyFill = fill === "none" ? "#F8FAFC" : fill;
      return (
        <g key={idx}>
          <polygon points={pts} fill={polyFill} stroke={stroke} strokeWidth={1.75} strokeLinejoin="round" />
        </g>
      );
    }

    case "polyline": {
      const pts = safePoints(p.points);
      if (!pts) return null;
      return (
        <polyline
          key={idx}
          points={pts}
          fill="none"
          stroke={safeColor(p.stroke, "#0284C7")}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      );
    }

    case "spring": {
      const pathD = buildSpringPath(x1, y1, x2, y2);
      return (
        <g key={idx}>
          <path d={pathD} fill="none" stroke={stroke} strokeWidth={1.6} strokeLinejoin="round" />
          {p.label && (
            <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 12} fontSize={12} fill="#0F172A" textAnchor="middle">
              {p.label}
            </text>
          )}
        </g>
      );
    }

    case "text":
      if (!p.label) return null;
      return (
        <text
          key={idx}
          x={x1}
          y={y1}
          fontSize={13}
          fontWeight={500}
          fill={safeColor(p.stroke, "#0F172A")}
          textAnchor="middle"
        >
          {p.label}
        </text>
      );

    default:
      return null;
  }
}

export const QuestionFigure: React.FC<QuestionFigureProps> = ({
  questionNumber,
  hasFigure,
  imageUrl,
  imageAlt,
  figureSpec,
  isLoadingFigure,
}) => {
  const uid = useId().replace(/:/g, "");
  const arrowId = `arrow-blue-${uid}`;
  const redArrowId = `arrow-red-${uid}`;
  const [imgError, setImgError] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const hasValidImage = Boolean(imageUrl && !imgError);
  const hasSvgSpec = Boolean(figureSpec && Array.isArray(figureSpec.primitives) && figureSpec.primitives.length > 0);

  if (!hasFigure && !hasValidImage && !hasSvgSpec) {
    return null;
  }

  const vw = Math.min(Math.max(Number(figureSpec?.viewBoxWidth) || 440, 200), 800);
  const vh = Math.min(Math.max(Number(figureSpec?.viewBoxHeight) || 240, 120), 500);
  const caption = figureSpec?.caption || imageAlt || `第 ${questionNumber} 题题干配图`;

  const renderSvgCanvas = (className: string) => (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      className={className}
      role="img"
      aria-label={caption}
    >
      <defs>
        <marker
          id={arrowId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284C7" />
        </marker>
        <marker
          id={redArrowId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#DC2626" />
        </marker>
      </defs>
      <rect x={0} y={0} width={vw} height={vh} fill="#FFFFFF" />
      {figureSpec?.primitives.map((prim, i) => renderPrimitive(prim, i, arrowId, redArrowId))}
    </svg>
  );

  return (
    <div className="my-4 border border-slate-200 bg-slate-50/70 rounded-lg p-3.5 max-w-xl">
      <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-slate-200/80 text-xs">
        <div className="inline-flex items-center gap-1.5 font-medium text-slate-700">
          <ImageIcon className="w-3.5 h-3.5 text-sky-600" />
          <span>题干附图 · 第 {questionNumber} 题</span>
        </div>
        {(hasValidImage || hasSvgSpec) && (
          <button
            type="button"
            onClick={() => setZoomed(true)}
            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 no-print cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            放大查看
          </button>
        )}
      </div>

      {hasValidImage ? (
        <div className="bg-white border border-slate-200 rounded-md p-2 flex justify-center">
          <img
            src={`/api/proxy-image?url=${encodeURIComponent(imageUrl!)}`}
            alt={caption}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="max-h-64 w-auto object-contain rounded"
          />
        </div>
      ) : hasSvgSpec ? (
        <div className="bg-white border border-slate-200 rounded-md p-2 flex justify-center">
          {renderSvgCanvas("w-full max-h-60 h-auto")}
        </div>
      ) : isLoadingFigure ? (
        <div className="bg-white border border-slate-200 rounded-md p-4 flex items-center justify-center gap-2 text-xs text-slate-600">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600" />
          <span>正在绘制第 {questionNumber} 题题干示意图...</span>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-md p-4 text-xs text-slate-500 text-center">
          原题包含示意图（{caption}）
        </div>
      )}

      <p className="mt-2 text-xs text-slate-600 text-center">{caption}</p>

      {/* Lightbox Zoom Modal */}
      {zoomed && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 no-print"
          onClick={() => setZoomed(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <span className="text-sm font-semibold text-slate-900">{caption}</span>
              <button
                type="button"
                onClick={() => setZoomed(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                aria-label="关闭放大图"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-4 flex justify-center bg-slate-50 rounded-lg p-4">
              {hasValidImage ? (
                <img
                  src={`/api/proxy-image?url=${encodeURIComponent(imageUrl!)}`}
                  alt={caption}
                  referrerPolicy="no-referrer"
                  className="max-h-[70vh] w-auto object-contain"
                />
              ) : (
                renderSvgCanvas("w-full max-h-[65vh] h-auto")
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
