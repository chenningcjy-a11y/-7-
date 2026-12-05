import express from "express";
import dotenv from "dotenv";
import path from "path";
import net from "net";
import dns from "dns";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import type {
  HomeworkSite,
  SearchMode,
  DiscoveredResource,
  ExamPaper,
  ExamQuestion,
  FigurePrimitive,
  FigurePrimitiveKind,
  QuestionFigureSpec,
  SourceLink,
  SubjectiveGradeResult,
} from "./src/types.ts";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const MODEL_NAME = "gemini-4-hydrogen";
const FALLBACK_MODEL = "gemini-3.1-flash-lite";

class TtlCache<T> {
  private store = new Map<string, { value: T; expiresAt: number }>();
  private readonly defaultTtlMs: number;
  private readonly maxEntries: number;

  constructor(defaultTtlMs: number, maxEntries = 100) {
    this.defaultTtlMs = defaultTtlMs;
    this.maxEntries = maxEntries;
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }
}

const searchCache = new TtlCache<{
  resources: DiscoveredResource[];
  groundingCount: number;
  searchSummary: string;
}>(15 * 60 * 1000, 80);

const paperCache = new TtlCache<ExamPaper>(15 * 60 * 1000, 50);

const discoverCache = new TtlCache<HomeworkSite[]>(10 * 60 * 1000, 20);

// Circuit breaker: skip googleSearch / urlContext when grounding quota is temporarily exhausted
let searchGroundingCooldownUntil = 0;

function isSearchGroundingAvailable(): boolean {
  return Date.now() >= searchGroundingCooldownUntil;
}

function markSearchGroundingCooldown(minutes = 10): void {
  searchGroundingCooldownUntil = Date.now() + minutes * 60 * 1000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isQuotaOrBusyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("DEADLINE_EXCEEDED") ||
    msg.includes("ECONNRESET")
  );
}

function isAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("GEMINI_API_KEY") ||
    msg.includes("API_KEY_INVALID") ||
    msg.includes("PERMISSION_DENIED") ||
    msg.includes("403")
  );
}

async function generateWithModelFallback(
  ai: GoogleGenAI,
  buildRequest: (model: string) => Parameters<typeof ai.models.generateContent>[0]
) {
  const attempts = [
    { model: MODEL_NAME, delayBeforeMs: 0 },
    { model: FALLBACK_MODEL, delayBeforeMs: 300 },
    { model: MODEL_NAME, delayBeforeMs: 1200 },
    { model: FALLBACK_MODEL, delayBeforeMs: 1500 },
  ];

  let lastErr: unknown;
  for (const step of attempts) {
    if (step.delayBeforeMs > 0) {
      await sleep(step.delayBeforeMs);
    }
    try {
      return await ai.models.generateContent(buildRequest(step.model));
    } catch (err) {
      lastErr = err;
      if (isAuthError(err) || !isQuotaOrBusyError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("未检测到 GEMINI_API_KEY 环境变量，请在 Settings > Secrets 中配置。");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function buildSiteSearchUrl(domain: string, query: string): string {
  const d = sanitizeDomain(domain);
  const enc = encodeURIComponent(query);
  if (d.includes("zxxk.com")) return `https://search.zxxk.com/books/?kw=${enc}`;
  if (d.includes("zujuan.com")) return `https://www.zujuan.com/question?q=${enc}`;
  if (d.includes("jyeoo.com")) return `https://www.jyeoo.com/search?q=${enc}`;
  if (d.includes("21cnjy.com")) return `https://www.21cnjy.com/search?q=${enc}`;
  if (d.includes("51jiaoxi.com")) return `https://www.51jiaoxi.com/search?word=${enc}`;
  if (d.includes("ks5u.com")) return `https://www.ks5u.com/search/?k=${enc}`;
  if (d.includes("easylearn.baidu.com")) {
    return `https://easylearn.baidu.com/edu-page/tiangong/questionlist?query=${enc}`;
  }
  return `https://www.bing.com/search?q=${encodeURIComponent(`site:${d} ${query}`)}`;
}

const DEFAULT_SITES: HomeworkSite[] = [
  {
    id: "zxxk",
    name: "学科网",
    domain: "zxxk.com",
    category: "综合题库",
    stages: ["小学", "初中", "高中"],
    description: "全国中小学全学科名校期中期末试卷、同步教案与高考模拟真题库",
    isFreeFriendly: false,
  },
  {
    id: "zujuan",
    name: "组卷网",
    domain: "zujuan.com",
    category: "综合题库",
    stages: ["小学", "初中", "高中"],
    description: "按教材章节与知识点精准筛题，支持初中高中全科专项组卷",
    isFreeFriendly: false,
  },
  {
    id: "jyeoo",
    name: "菁优网",
    domain: "jyeoo.com",
    category: "解析答疑",
    stages: ["初中", "高中"],
    description: "数理化生全科精品试题解析库，擅长知识点拆解与压轴题详解",
    isFreeFriendly: false,
  },
  {
    id: "shijuan1",
    name: "第一试卷网",
    domain: "shijuan1.com",
    category: "免费试卷",
    stages: ["小学", "初中", "高中"],
    description: "专注免费中小学各年级单元、期中、期末Word试卷与答案下载",
    isFreeFriendly: true,
  },
  {
    id: "21cnjy",
    name: "21世纪教育网",
    domain: "21cnjy.com",
    category: "综合题库",
    stages: ["小学", "初中", "高中"],
    description: "同步教材课件、分层作业设计与各地期末统考真题汇总",
    isFreeFriendly: false,
  },
  {
    id: "51jiaoxi",
    name: "教习网",
    domain: "51jiaoxi.com",
    category: "名校真题",
    stages: ["小学", "初中", "高中"],
    description: "名校期中期末联考试卷、一课一练及详细评分标准资源站",
    isFreeFriendly: false,
  },
  {
    id: "ks5u",
    name: "高考资源网",
    domain: "ks5u.com",
    category: "名校真题",
    stages: ["高中"],
    description: "高中必修与选择性必修各科期末统考、月考及高三模拟联考卷",
    isFreeFriendly: false,
  },
  {
    id: "lspjy",
    name: "绿色圃中小学教育网",
    domain: "lspjy.com",
    category: "免费试卷",
    stages: ["小学", "初中"],
    description: "老牌免费基础教育资源站，提供大量人教版/苏教版/北师大版试卷",
    isFreeFriendly: true,
  },
  {
    id: "zhongkao",
    name: "中考网",
    domain: "zhongkao.com",
    category: "名校真题",
    stages: ["初中"],
    description: "全国各省市中考真题、初一至初三期末试题与高频考点精讲",
    isFreeFriendly: true,
  },
  {
    id: "gaokao",
    name: "高考网",
    domain: "gaokao.com",
    category: "名校真题",
    stages: ["高中"],
    description: "高中学科知识点梳理、必修课程单元测试与历年真题汇编",
    isFreeFriendly: true,
  },
  {
    id: "easylearn",
    name: "百度题库",
    domain: "easylearn.baidu.com",
    category: "解析答疑",
    stages: ["小学", "初中", "高中"],
    description: "海量K12真题卷、知识点专题练习与逐题答案解析",
    isFreeFriendly: true,
  },
  {
    id: "5ykj",
    name: "莲山课件",
    domain: "5ykj.com",
    category: "免费试卷",
    stages: ["小学", "初中", "高中"],
    description: "各年级期中期末测试卷、寒暑假作业与基础巩固习题集",
    isFreeFriendly: true,
  },
];

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower === "[::1]" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }
  const cleanHost = lower.replace(/^\[|\]$/g, "");
  if (net.isIPv4(cleanHost)) {
    const parts = cleanHost.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  if (net.isIPv6(cleanHost)) {
    if (cleanHost === "::1" || cleanHost.startsWith("fe80:") || cleanHost.startsWith("fc") || cleanHost.startsWith("fd")) {
      return true;
    }
  }
  return false;
}

function isSafePublicUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    if (!parsed.hostname || isPrivateOrLoopbackHost(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/[^a-z0-9.-]/g, "");
}

async function isSafePublicHostDns(rawUrl: string): Promise<boolean> {
  if (!isSafePublicUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    if (net.isIP(parsed.hostname.replace(/^\[|\]$/g, ""))) {
      return !isPrivateOrLoopbackHost(parsed.hostname);
    }
    const records = await dns.promises.lookup(parsed.hostname, { all: true });
    if (!records || records.length === 0) return false;
    return records.every((rec) => !isPrivateOrLoopbackHost(rec.address));
  } catch {
    return false;
  }
}

function stripHtmlWithImages(html: string, baseUrl: string): string {
  const withImageMarkers = html.replace(/<img\b([^>]*)>/gi, (_full, attrs: string) => {
    const srcMatch = attrs.match(/(?:src|data-src|data-original)\s*=\s*["']([^"']+)["']/i);
    if (!srcMatch?.[1]) return " ";
    const rawSrc = srcMatch[1].trim();
    if (rawSrc.startsWith("data:") || /icon|logo|avatar|emoji|spacer|1x1/i.test(rawSrc)) {
      return " ";
    }
    let resolvedUrl = "";
    try {
      resolvedUrl = new URL(rawSrc, baseUrl).href;
    } catch {
      return " ";
    }
    if (!isSafePublicUrl(resolvedUrl)) return " ";
    const altMatch = attrs.match(/alt\s*=\s*["']([^"']*)["']/i);
    const altText = altMatch?.[1]?.trim() || "题干配图";
    return ` [题图URL: ${resolvedUrl} | 描述: ${altText}] `;
  });

  return withImageMarkers
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchPublicPageSnippet(rawUrl: string): Promise<string> {
  if (!(await isSafePublicHostDns(rawUrl))) return "";
  try {
    const u = new URL(rawUrl);
    if (
      u.hostname.includes("vertexaisearch.cloud.google.com") ||
      /(\?kw=|\?q=|\?word=|\?k=|questionlist\?query=)/i.test(u.search)
    ) {
      return "";
    }
  } catch {
    return "";
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const resp = await fetch(rawUrl, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
        "Accept-Language": "zh-CN,zh;q=0.9",
      },
    });
    if (!resp.ok) return "";
    const contentType = resp.headers.get("content-type") || "";
    if (!contentType.includes("text") && !contentType.includes("html")) {
      return "";
    }
    const text = await resp.text();
    const cleaned = stripHtmlWithImages(text.slice(0, 650000), rawUrl);
    return cleaned.slice(0, 28000);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function extractGroundingLinks(response: any): { url: string; title: string }[] {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const results: { url: string; title: string }[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title || "";
    if (typeof uri === "string" && isSafePublicUrl(uri) && !seen.has(uri)) {
      seen.add(uri);
      results.push({ url: uri, title: String(title) });
    }
  }
  return results;
}

function matchSiteFromTextOrUrl(
  url: string,
  title: string,
  sites: { name: string; domain: string }[]
): { name: string; domain: string } {
  const hay = `${url} ${title}`.toLowerCase();
  for (const site of sites) {
    const dom = sanitizeDomain(site.domain);
    if (dom && (hay.includes(dom) || hay.includes(site.name.toLowerCase()))) {
      return { name: site.name, domain: dom };
    }
  }
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (!host.includes("vertexaisearch.cloud.google.com")) {
      return { name: host, domain: host };
    }
  } catch {
    // ignore
  }
  if (sites.length > 0) {
    return { name: sites[0].name, domain: sanitizeDomain(sites[0].domain) };
  }
  return { name: "全网题库", domain: "web" };
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (match?.[1]) {
      try {
        return JSON.parse(match[1].trim()) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

function getFriendlyGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("GEMINI_API_KEY")) {
    return { status: 500, message: msg };
  }
  if (msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED") || msg.includes("403")) {
    return { status: 403, message: "Gemini API Key 无效或未配置，请在 Settings > Secrets 中检查 GEMINI_API_KEY。" };
  }
  if (msg.includes("RESOURCE_EXHAUSTED") || msg.includes("429")) {
    return {
      status: 429,
      message: "搜索通道当前并发较忙（自动重试后仍受限），请等待 5~10 秒后再点击搜索。",
    };
  }
  return { status: 500, message: `服务端处理失败：${msg}` };
}

const VALID_PRIM_KINDS: FigurePrimitiveKind[] = [
  "rect",
  "cuboid",
  "circle",
  "line",
  "dashed_line",
  "arrow",
  "polygon",
  "polyline",
  "ground",
  "spring",
  "text",
];

function sanitizeFigurePrimitives(rawPrims: any[]): FigurePrimitive[] {
  const result: FigurePrimitive[] = [];
  for (const p of rawPrims.slice(0, 60)) {
    if (!p || !VALID_PRIM_KINDS.includes(p.kind)) continue;
    const kind = p.kind as FigurePrimitiveKind;
    const x1 = Number.isFinite(Number(p.x1)) ? Number(p.x1) : undefined;
    const y1 = Number.isFinite(Number(p.y1)) ? Number(p.y1) : undefined;
    const x2 = Number.isFinite(Number(p.x2)) ? Number(p.x2) : undefined;
    const y2 = Number.isFinite(Number(p.y2)) ? Number(p.y2) : undefined;
    const label = typeof p.label === "string" ? p.label.slice(0, 32) : undefined;
    const stroke = typeof p.stroke === "string" ? p.stroke : undefined;
    const fill = typeof p.fill === "string" ? p.fill : undefined;

    if (kind === "ground" || kind === "line" || kind === "dashed_line" || kind === "arrow" || kind === "spring") {
      if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) continue;
      if (Math.hypot(x2 - x1, y2 - y1) < 4) continue;
      result.push({ kind, x1, y1, x2, y2, label, stroke });
    } else if (kind === "cuboid" || kind === "rect") {
      if (x1 === undefined || y1 === undefined) continue;
      const w = Number(p.width) > 0 ? Number(p.width) : x2 !== undefined && x2 > x1 ? x2 - x1 : 86;
      const h = Number(p.height) > 0 ? Number(p.height) : y2 !== undefined && y2 > y1 ? y2 - y1 : 50;
      const depth = kind === "cuboid" ? (Number(p.depth) > 0 ? Number(p.depth) : 22) : undefined;
      result.push({ kind, x1, y1, width: w, height: h, depth, label, stroke, fill });
    } else if (kind === "circle") {
      if (x1 === undefined || y1 === undefined) continue;
      const r = Number(p.r) > 0 ? Number(p.r) : 18;
      result.push({ kind, x1, y1, r, label, stroke, fill });
    } else if (kind === "polygon" || kind === "polyline") {
      if (typeof p.points !== "string" || p.points.trim().split(/\s+/).length < 2) continue;
      result.push({ kind, points: p.points.trim(), label, stroke, fill });
    } else if (kind === "text") {
      if (x1 === undefined || y1 === undefined || !label) continue;
      result.push({ kind, x1, y1, label, stroke });
    }
  }
  return result;
}

async function generateFiguresForQuestions(
  ai: GoogleGenAI,
  questions: { number: number; stem: string; knowledgePoint?: string; imageAlt?: string }[]
): Promise<Map<number, QuestionFigureSpec>> {
  const out = new Map<number, QuestionFigureSpec>();
  if (questions.length === 0) return out;

  const figTarget = questions.slice(0, 10);
  const figPrompt = `请为以下每一道带有“题干配图”的试题，绘制精确、完整、互不重叠的 SVG 矢量示意图 JSON 数组（画布固定 viewBoxWidth: 440, viewBoxHeight: 240）。
务必严格输出 JSON 数组（不要包裹 markdown 以外的多余文字），每个元素对应一道题：
[
  {
    "number": 1,
    "caption": "水平面长方体木块受力示意图",
    "viewBoxWidth": 440,
    "viewBoxHeight": 240,
    "primitives": [
      { "kind": "ground", "x1": 40, "y1": 185, "x2": 400, "y2": 185 },
      { "kind": "cuboid", "x1": 155, "y1": 135, "width": 90, "height": 50, "depth": 22, "label": "m" },
      { "kind": "arrow", "x1": 245, "y1": 160, "x2": 345, "y2": 160, "label": "F", "stroke": "#0284C7" },
      { "kind": "arrow", "x1": 155, "y1": 175, "x2": 85, "y2": 175, "label": "f", "stroke": "#DC2626" },
      { "kind": "arrow", "x1": 200, "y1": 135, "x2": 200, "y2": 75, "label": "N", "stroke": "#0284C7" },
      { "kind": "arrow", "x1": 200, "y1": 185, "x2": 200, "y2": 228, "label": "mg", "stroke": "#DC2626" }
    ]
  }
]

绘图规则（必须严格遵守，严禁省略 x2/y2/width/height/label）：
- 凡涉及“长方体/木块”物理题，优先使用 "cuboid"（含 x1, y1, width, height, depth, label），地面用 "ground"（含 x1, y1, x2, y2）。
- 每一条 "ground"、"line"、"dashed_line"、"arrow"、"spring" 都必须同时提供完整的 x1, y1, x2, y2 四个数字，且起点终点不能重合！
- 每一个 "cuboid" 或 "rect" 都必须同时提供 x1, y1, width, height（正数）及 label。
- "polygon" 用于斜面三角形/梯形/斜放物块，必须提供 points（如 "80,195 340,195 340,75"）。
- "circle" 用于滑轮/小球/单位圆，必须提供 x1, y1, r。
- "polyline" 用于三角函数波浪曲线/函数曲线，必须提供 10~20 个点的 points 字符串。
- "text" 用于标注角度 θ、顶点 A/B/C、原点 O 等，必须提供 x1, y1, label。
- 协调好所有图形位置，确保都在 x:[25, 415]、y:[20, 225] 安全画布范围内！

待配图题目列表：
${figTarget
  .map((q) => `题号 ${q.number}（${q.knowledgePoint || "题干"}${q.imageAlt ? ` | 图意：${q.imageAlt}` : ""}）：${q.stem}`)
  .join("\n")}`;

  const figResp = await generateWithModelFallback(ai, (model) => ({
    model,
    contents: figPrompt,
    config: {
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  }));

  const figList = safeParseJson<any[]>(figResp.text, []);
  for (const rawFig of figList) {
    if (!rawFig || !Number.isFinite(Number(rawFig.number)) || !Array.isArray(rawFig.primitives)) continue;
    const num = Number(rawFig.number);
    const prims = sanitizeFigurePrimitives(rawFig.primitives);
    if (prims.length > 0) {
      const refQ = figTarget.find((q) => q.number === num);
      out.set(num, {
        caption: String(rawFig.caption || refQ?.imageAlt || `第 ${num} 题题干配图`),
        viewBoxWidth: Number(rawFig.viewBoxWidth) || 440,
        viewBoxHeight: Number(rawFig.viewBoxHeight) || 240,
        primitives: prims,
      });
    }
  }
  return out;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "8mb" }));

  // 1. Default curated famous homework sites
  app.get("/api/sites/default", (_req, res) => {
    res.json({ sites: DEFAULT_SITES });
  });

  // 1b. SSRF-hardened image proxy for genuine scraped question figures
  app.get("/api/proxy-image", async (req, res) => {
    try {
      let targetUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
      if (!targetUrl || !(await isSafePublicHostDns(targetUrl))) {
        return res.status(400).end();
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        let resp: Response | null = null;
        for (let hop = 0; hop < 3; hop++) {
          resp = await fetch(targetUrl, {
            signal: controller.signal,
            redirect: "manual",
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
              Accept: "image/png,image/jpeg,image/webp,image/gif,image/bmp,*/*;q=0.5",
            },
          });
          if (resp.status >= 300 && resp.status < 400) {
            const loc = resp.headers.get("location");
            if (!loc) return res.status(400).end();
            const nextUrl = new URL(loc, targetUrl).href;
            if (!(await isSafePublicHostDns(nextUrl))) return res.status(400).end();
            targetUrl = nextUrl;
            continue;
          }
          break;
        }

        if (!resp || !resp.ok) return res.status(404).end();
        const ct = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        const allowedMime = ["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif", "image/bmp"];
        if (!allowedMime.includes(ct)) {
          return res.status(415).end();
        }
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.byteLength === 0 || buf.byteLength > 4 * 1024 * 1024) {
          return res.status(413).end();
        }

        res.setHeader("Content-Type", ct);
        res.setHeader("Cache-Control", "public, max-age=3600");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
        return res.send(buf);
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return res.status(404).end();
    }
  });

  // 2. Dynamically discover additional famous Chinese homework/exam websites
  app.post("/api/sites/discover", async (req, res) => {
    try {
      const existingDomains: string[] = Array.isArray(req.body?.existingDomains)
        ? req.body.existingDomains.map((d: unknown) => sanitizeDomain(String(d)))
        : [];
      const focus = typeof req.body?.focus === "string" ? req.body.focus.trim().slice(0, 80) : "";
      const cacheKey = `${focus}|${[...existingDomains].sort().join(",")}`;
      const cached = discoverCache.get(cacheKey);
      if (cached) {
        return res.json({ sites: cached });
      }

      const ai = getGeminiClient();
      let parsed: Omit<HomeworkSite, "id">[] = [];

      if (isSearchGroundingAvailable()) {
        try {
          const searchResp = await ai.models.generateContent({
            model: MODEL_NAME,
            contents: `请使用 Google Search 查找中国互联网上真实存在、知名且常用的中小学作业、试卷下载、题库和知识点练习网站${
              focus ? `（侧重方向：${focus}）` : ""
            }。排除：${existingDomains.join(", ")}。请找出 4 到 6 个网站并用 \`\`\`json ... \`\`\` 输出数组。`,
            config: {
              tools: [{ googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });
          parsed = safeParseJson<Omit<HomeworkSite, "id">[]>(searchResp.text, []);
        } catch (err) {
          if (isAuthError(err)) throw err;
          if (isQuotaOrBusyError(err)) markSearchGroundingCooldown();
        }
      }

      if (parsed.length === 0) {
        const fallbackResp = await generateWithModelFallback(ai, (model) => ({
          model,
          contents: `请列出 5 个中国互联网上真实知名、常用的中小学作业、试卷下载或题库网站${
            focus ? `（侧重方向：${focus}）` : ""
          }，必须排除以下已收录域名：${existingDomains.join(", ")}。
例如无忧考网(51test.net)、高考直通车(gkztc.com)、可圈可点(cooco.net.cn)、三一文库(3edu.net)、精品学习网(51edu.com)、菁优、作业帮等真实教育站点。`,
          config: {
            responseMimeType: "application/json",
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  domain: { type: Type.STRING },
                  category: { type: Type.STRING },
                  stages: { type: Type.ARRAY, items: { type: Type.STRING } },
                  description: { type: Type.STRING },
                  isFreeFriendly: { type: Type.BOOLEAN },
                },
                required: ["name", "domain", "category", "stages", "description", "isFreeFriendly"],
              },
            },
          },
        }));
        parsed = safeParseJson<Omit<HomeworkSite, "id">[]>(fallbackResp.text, []);
      }

      const existingSet = new Set(existingDomains);
      const newSites: HomeworkSite[] = [];
      for (const item of parsed) {
        const cleanDomain = sanitizeDomain(item.domain);
        if (!cleanDomain || !cleanDomain.includes(".") || existingSet.has(cleanDomain)) continue;
        existingSet.add(cleanDomain);
        const validCat = ["综合题库", "免费试卷", "名校真题", "解析答疑"].includes(item.category)
          ? (item.category as HomeworkSite["category"])
          : "综合题库";
        newSites.push({
          id: `disc-${cleanDomain.replace(/\./g, "-")}`,
          name: String(item.name || cleanDomain).slice(0, 24),
          domain: cleanDomain,
          category: validCat,
          stages: Array.isArray(item.stages) && item.stages.length > 0 ? item.stages.slice(0, 3) : ["初中", "高中"],
          description: String(item.description || "国内知名中小学试卷与题库网站").slice(0, 90),
          isFreeFriendly: Boolean(item.isFreeFriendly),
        });
      }

      discoverCache.set(cacheKey, newSites);
      res.json({ sites: newSites });
    } catch (err) {
      const { status, message } = getFriendlyGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Search across selected homework websites (with automatic fallback when search grounding quota is exhausted)
  app.post("/api/search", async (req, res) => {
    try {
      const query = typeof req.body?.query === "string" ? req.body.query.trim().slice(0, 200) : "";
      const mode: SearchMode = req.body?.mode === "knowledge" ? "knowledge" : "paper";
      const rawSites = Array.isArray(req.body?.sites) ? req.body.sites : [];

      if (!query) {
        return res.status(400).json({ error: "请输入想要查找的试卷名称或知识点。" });
      }
      if (rawSites.length === 0) {
        return res.status(400).json({ error: "请至少选择一个目标作业网站后再进行检索。" });
      }

      const sites: { name: string; domain: string }[] = rawSites
        .slice(0, 20)
        .map((s: any) => ({
          name: String(s?.name || s?.domain || "").slice(0, 40),
          domain: sanitizeDomain(String(s?.domain || "")),
        }))
        .filter((s: { name: string; domain: string }) => s.domain.length > 0);

      if (sites.length === 0) {
        return res.status(400).json({ error: "所选网站域名格式无效，请重新选择。" });
      }

      const cacheKey = `${mode}|${query.toLowerCase()}|${sites.map((s) => s.domain).sort().join(",")}`;
      const cached = searchCache.get(cacheKey);
      if (cached) {
        return res.json(cached);
      }

      const siteFilterExpr = sites.map((s) => `site:${s.domain}`).join(" OR ");
      const ai = getGeminiClient();

      let groundingLinks: { url: string; title: string }[] = [];
      let searchText = "";
      let structured: Omit<DiscoveredResource, "id">[] = [];

      // Try Google Search Grounding once if not in cooldown
      if (isSearchGroundingAvailable()) {
        try {
          const searchInstruction =
            mode === "paper"
              ? `用户在以下指定的作业与试卷网站中寻找整套试卷：「${query}」。
目标网站列表：${sites.map((s) => `${s.name}(${s.domain})`).join("、")}。
请使用 Google Search（可结合 ${siteFilterExpr}）重点在这些网站中搜索对应的真实完整试卷页面、题库链接。
最后在回复末尾输出一个 \`\`\`json ... \`\`\` 数组（最多 8 条），字段：title, url, domain, siteName, snippet, resourceType("整套试卷")。`
              : `用户在以下指定的作业与题库网站中寻找特定知识点的对应练习题：「${query}」。
目标网站列表：${sites.map((s) => `${s.name}(${s.domain})`).join("、")}。
请使用 Google Search（可结合 ${siteFilterExpr}）重点在这些网站中搜索该知识点的专题练习、典型例题。
最后在回复末尾输出一个 \`\`\`json ... \`\`\` 数组（最多 8 条），字段：title, url, domain, siteName, snippet, resourceType("知识点专题")。`;

          const searchResp = await ai.models.generateContent({
            model: MODEL_NAME,
            contents: searchInstruction,
            config: {
              tools: [{ googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });

          groundingLinks = extractGroundingLinks(searchResp);
          searchText = searchResp.text ?? "";
          structured = safeParseJson<Omit<DiscoveredResource, "id">[]>(searchText, []);
        } catch (err) {
          if (isAuthError(err)) throw err;
          if (isQuotaOrBusyError(err)) {
            markSearchGroundingCooldown();
          }
        }
      }

      // Fast reliable standard-model retrieval across selected sites whenever grounding is unavailable/empty
      if (structured.length === 0 && groundingLinks.length === 0) {
        const targetSites = sites.slice(0, 8);
        const fallbackResp = await generateWithModelFallback(ai, (model) => ({
          model,
          contents: `用户正在以下指定的知名作业与试卷网站中查找${mode === "paper" ? "整套试卷" : "知识点专项练习"}：「${query}」。
用户选中的网站：${targetSites.map((s) => `${s.name}(${s.domain})`).join("、")}。

请结合各网站的资源特色与常见试卷目录结构，为这些所选网站分别匹配最贴合用户需求的资源条目（每个选中的网站至少给出 1 条，总数控制在 4~8 条），说明该资源包含的教材版本、年级、核心题型或考点。`,
          config: {
            responseMimeType: "application/json",
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING, description: "贴合该网站风格的试卷或知识点专题标题" },
                  domain: { type: Type.STRING, description: "必须来自用户选中的网站域名之一" },
                  siteName: { type: Type.STRING, description: "对应网站中文名" },
                  snippet: { type: Type.STRING, description: "题型构成、章节范围或核心考点简介" },
                  resourceType: { type: Type.STRING, description: "整套试卷 | 知识点专题 | 真题解析" },
                },
                required: ["title", "domain", "siteName", "snippet", "resourceType"],
              },
            },
          },
        }));

        structured = safeParseJson<Omit<DiscoveredResource, "id">[]>(fallbackResp.text, []);
        searchText = structured.map((s) => `${s.siteName}: ${s.title} - ${s.snippet}`).join("\n");
      }

      const validGroundingSet = new Set(groundingLinks.map((g) => g.url));
      const resources: DiscoveredResource[] = [];
      const usedUrls = new Set<string>();

      for (let i = 0; i < structured.length && resources.length < 8; i++) {
        const item = structured[i];
        const matched = matchSiteFromTextOrUrl(
          String(item.url || item.domain || ""),
          `${item.siteName || ""} ${item.domain || ""} ${item.title || ""}`,
          sites
        );

        let finalUrl = isSafePublicUrl(String(item.url || "")) ? String(item.url) : "";
        if (!finalUrl || (!validGroundingSet.has(finalUrl) && groundingLinks[i])) {
          finalUrl = groundingLinks[i]?.url || "";
        }
        if (!finalUrl) {
          finalUrl = buildSiteSearchUrl(matched.domain, `${query} ${item.title || ""}`.trim());
        }
        if (usedUrls.has(finalUrl)) {
          finalUrl = buildSiteSearchUrl(matched.domain, item.title || query);
        }
        usedUrls.add(finalUrl);

        const resourceType = ["整套试卷", "知识点专题", "真题解析"].includes(String(item.resourceType))
          ? (item.resourceType as DiscoveredResource["resourceType"])
          : mode === "paper"
            ? "整套试卷"
            : "知识点专题";

        resources.push({
          id: `res-${Date.now()}-${i}`,
          title: String(item.title || `${query} — ${matched.name}`),
          url: finalUrl,
          domain: matched.domain,
          siteName: matched.name,
          snippet: String(item.snippet || "来自所选作业网站的相关试卷与试题解析资源"),
          resourceType,
        });
      }

      for (let i = 0; i < groundingLinks.length && resources.length < 8; i++) {
        const gl = groundingLinks[i];
        if (usedUrls.has(gl.url)) continue;
        usedUrls.add(gl.url);
        const matched = matchSiteFromTextOrUrl(gl.url, gl.title, sites);
        resources.push({
          id: `res-g-${Date.now()}-${i}`,
          title: gl.title || `${query}（${matched.name}）`,
          url: gl.url,
          domain: matched.domain,
          siteName: matched.name,
          snippet: `来自 ${matched.name} (${matched.domain}) 的实时检索页面`,
          resourceType: mode === "paper" ? "整套试卷" : "知识点专题",
        });
      }

      // Guarantee at least one resource per selected site if structured parsing returned nothing
      if (resources.length === 0) {
        sites.slice(0, 6).forEach((s, idx) => {
          resources.push({
            id: `res-site-${Date.now()}-${idx}`,
            title: `${query}（${s.name}检索资源）`,
            url: buildSiteSearchUrl(s.domain, query),
            domain: s.domain,
            siteName: s.name,
            snippet: `前往 ${s.name} (${s.domain}) 搜索「${query}」并解析试题`,
            resourceType: mode === "paper" ? "整套试卷" : "知识点专题",
          });
        });
      }

      const payload = {
        resources,
        groundingCount: groundingLinks.length,
        searchSummary: searchText.replace(/```json[\s\S]*?```/gi, "").trim().slice(0, 3500),
      };
      searchCache.set(cacheKey, payload);
      res.json(payload);
    } catch (err) {
      const { status, message } = getFriendlyGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. Download/fetch & parse exam paper or knowledge-point exercises into interactive questions
  app.post("/api/extract-paper", async (req, res) => {
    try {
      const query = typeof req.body?.query === "string" ? req.body.query.trim().slice(0, 200) : "";
      const mode: SearchMode = req.body?.mode === "knowledge" ? "knowledge" : "paper";
      const resource: DiscoveredResource | undefined = req.body?.resource;
      const allResources: DiscoveredResource[] = Array.isArray(req.body?.allResources)
        ? req.body.allResources.slice(0, 6)
        : [];
      const searchSummary: string =
        typeof req.body?.searchSummary === "string" ? req.body.searchSummary.slice(0, 4000) : "";
      const selectedSites: { name: string; domain: string }[] = Array.isArray(req.body?.selectedSites)
        ? req.body.selectedSites
            .slice(0, 20)
            .map((s: any) => ({
              name: String(s?.name || s?.domain || "").slice(0, 40),
              domain: sanitizeDomain(String(s?.domain || "")),
            }))
            .filter((s: { name: string; domain: string }) => s.domain.length > 0)
        : [];

      const rawCount = req.body?.questionCount;
      const deferFigures = Boolean(req.body?.deferFigures);
      const isExtractAll = rawCount === "all" || rawCount === 0 || rawCount === "0" || rawCount === undefined;
      const requestedCount = isExtractAll
        ? 0
        : Math.min(Math.max(Math.round(Number(rawCount)) || 10, 1), 50);

      if (!query && !resource?.title) {
        return res.status(400).json({ error: "缺少试卷标题或知识点查询条件。" });
      }

      const paperCacheKey = `${mode}|${query.toLowerCase()}|${resource?.url || ""}|${isExtractAll ? "all" : requestedCount}|${selectedSites.map((s) => s.domain).sort().join(",")}`;
      const cachedPaper = paperCache.get(paperCacheKey);
      if (cachedPaper) {
        const hasAllFigsReady =
          deferFigures ||
          cachedPaper.questions.every((q) => !q.hasFigure || q.imageUrl || (q.figureSpec && q.figureSpec.primitives.length > 0));
        if (hasAllFigsReady) {
          return res.json({ paper: cachedPaper });
        }
      }

      const candidateUrls: string[] = [];
      if (resource?.url && isSafePublicUrl(resource.url)) {
        candidateUrls.push(resource.url);
      }
      for (const r of allResources) {
        if (r?.url && isSafePublicUrl(r.url) && !candidateUrls.includes(r.url)) {
          candidateUrls.push(r.url);
        }
        if (candidateUrls.length >= 4) break;
      }

      // Skip direct HTML scraping on search engine URLs, only fetch direct site content pages
      const directContentUrls = candidateUrls
        .filter((u) => !u.includes("bing.com/search") && !u.includes("vertexaisearch.cloud.google.com"))
        .slice(0, 2);
      const directSnippets = await Promise.all(directContentUrls.map((u) => fetchPublicPageSnippet(u)));
      const directHtmlSnippet = directSnippets
        .filter(Boolean)
        .map((s, idx) => `【网页正文片段 ${idx + 1}】\n${s}`)
        .join("\n\n")
        .slice(0, 32000);

      const ai = getGeminiClient();
      const siteScopeText =
        selectedSites.length > 0
          ? selectedSites.map((s) => `${s.name}(${s.domain})`).join("、")
          : "全国知名中小学作业与试卷网站";

      const hasRichDirectQuestions =
        directHtmlSnippet.length >= 2500 &&
        /(第?\s*[1-9]\s*[题\.、]|选择题|填空题|解答题)/.test(directHtmlSnippet);

      let retrievedContent = "";
      let retrievalGrounding: { url: string; title: string }[] = [];

      // Try grounded URL/search extraction once only if grounding isn't in cooldown and we don't already have rich HTML
      if (!hasRichDirectQuestions && isSearchGroundingAvailable()) {
        try {
          const countDirective = isExtractAll
            ? `【强制完整截取要求】严禁只截取前几道题！必须把目标试卷或知识点专题里的全部题目完整提取出来（整套中学试卷通常 16~22 题，知识点专题通常 12~20 题），一题不漏。`
            : `请完整提取或汇集恰好 ${requestedCount} 道高匹配度试题。`;

          const retrievalPrompt = `你正在为学生提取完整试题到在线做题系统中。
用户需求：${query || resource?.title}
模式：${mode === "paper" ? "整套试卷完整提取" : "知识点专项刷题"}
目标来源网站：${siteScopeText}
${resource ? `目标页面：${resource.title} (${resource.url})` : ""}
${directHtmlSnippet ? `\n${directHtmlSnippet}\n` : ""}
${countDirective}
请利用 urlContext 和 googleSearch 读取并输出完整题干、选项、标准答案、解题提示和详细解析。`;

          const rawRetrievalResp = await ai.models.generateContent({
            model: MODEL_NAME,
            contents: retrievalPrompt,
            config: {
              tools: [{ urlContext: {} }, { googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });

          retrievalGrounding = extractGroundingLinks(rawRetrievalResp);
          retrievedContent = rawRetrievalResp.text ?? "";
        } catch (err) {
          if (isAuthError(err)) throw err;
          if (isQuotaOrBusyError(err)) {
            markSearchGroundingCooldown();
          }
        }
      }

      if (!retrievedContent) {
        retrievedContent = [
          searchSummary ? `来源检索概览：\n${searchSummary}` : "",
          directHtmlSnippet || "",
        ]
          .filter(Boolean)
          .join("\n\n");
      }

      const targetCountRule = isExtractAll
        ? `1. 【完整提取，严禁截断】若是整套试卷模式，请生成一套完整标准的全国名校真题结构（通常包含 16~20 道完整题目，例如：8 道单选题 + 3 道多选题/或基础填空 + 3 道填空题 + 4 道综合解答题，覆盖该学期/模块的全部核心章节）；若是知识点专项模式，请完整汇集 14~18 道覆盖该知识点所有考法（基础概念、公式变形、图像性质、综合大题）的经典真题。绝对不能只给 5~8 道题就结束！`
        : `1. questions 数组必须严格包含 ${requestedCount} 道完整题目（题号从 1 到 ${requestedCount}）。`;

      const structPrompt = `请根据以下信息，直接生成或还原一份高质量、可直接在线作答与自动批改的结构化 JSON 试卷/专项练习数据。

用户原始需求：${query || resource?.title}
检索模式：${mode === "paper" ? "整套试卷（完整还原全国名校同步/期末/期中真题卷结构与考点分布）" : "知识点专项刷题（紧扣该知识点由浅入深、题型全面）"}
参考来源网站：${resource ? `${resource.siteName} (${resource.domain})` : siteScopeText}
${resource?.title ? `选定资源标题：${resource.title}` : ""}
${retrievedContent ? `\n已获取的参考内容：\n${retrievedContent}\n` : ""}

格式要求（务必严格遵守）：
${targetCountRule}
2. type 只能是以下四个枚举值之一："single_choice"、"multiple_choice"、"fill_blank"、"short_answer"。
   - 若为非选择题较少的语言/学科，可按对应学科标准题型搭配。
   - 分值分配合理，如整套数学卷通常 100 分或 150 分，单选每题 5 分、多选每题 6 分、填空每题 5 分、解答题每题 12~17 分。
3. 数学/物理/化学公式请统一使用标准 LaTeX 语法，行内公式用 $...$，独立公式用 $$...$$（注意 JSON 字符串中反斜杠需正确转义，如 \\sin, \\cos, \\frac{1}{2}, \\sqrt{3}）。
4. 【题干配图与标图要求（非常关键）】：
   - 凡是涉及几何图形、函数/三角函数图像、或物理题目（如长方体木块、斜面、滑轮、弹簧、动力学受力图、电路图、浮力容器等）以及题干中出现“如图”、“如图所示”的题目，必须设置 hasFigure: true，并在 imageAlt 中准确写出该图应展示的物理装置/受力情况或几何图形描述！
   - 若上述参考内容中出现了 [题图URL: ... | 描述: ...] 且属于该题，请将该 URL 填入 imageUrl。
   - 不需要配图的纯文字/纯代数计算题，设置 hasFigure: false。
5. 单选题/多选题的 options 必须是 4 个选项，label 分别为 "A"、"B"、"C"、"D"，text 中不要重复写 "A. " 前缀。
   - single_choice 的 answer 为单个字母如 "B"。
   - multiple_choice 的 answer 为按字母排序的无分隔符大写字母如 "ACD"。
   - fill_blank 的 answer 给出简洁明确的标准答案（如有多个空用 "；" 分隔）。
   - short_answer 的 answer 给出完整核心结论及关键采分步骤。
6. 每道题必须提供清晰的 knowledgePoint（具体小知识点名称）、hint（一句解题思路提示）和 explanation（条理清晰的完整解析），且题目与答案务必科学严谨。`;

      const structuredResp = await generateWithModelFallback(ai, (model) => ({
        model,
        contents: structPrompt,
        config: {
          responseMimeType: "application/json",
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: "正式试卷或专项练习标题" },
              subject: { type: Type.STRING, description: "学科，如 数学、物理、英语" },
              grade: { type: Type.STRING, description: "年级/学段，如 高一必修一、八年级上册" },
              suggestedMinutes: { type: Type.INTEGER, description: "建议作答时长（分钟）" },
              summaryNote: { type: Type.STRING, description: "试卷结构或知识点覆盖说明" },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    number: { type: Type.INTEGER },
                    type: { type: Type.STRING },
                    score: { type: Type.INTEGER },
                    knowledgePoint: { type: Type.STRING },
                    difficulty: { type: Type.STRING },
                    stem: { type: Type.STRING },
                    hasFigure: { type: Type.BOOLEAN },
                    imageUrl: { type: Type.STRING },
                    imageAlt: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          label: { type: Type.STRING },
                          text: { type: Type.STRING },
                        },
                        required: ["label", "text"],
                      },
                    },
                    answer: { type: Type.STRING },
                    hint: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: [
                    "number",
                    "type",
                    "score",
                    "knowledgePoint",
                    "difficulty",
                    "stem",
                    "hasFigure",
                    "answer",
                    "explanation",
                  ],
                },
              },
            },
            required: ["title", "subject", "grade", "suggestedMinutes", "summaryNote", "questions"],
          },
        },
      }));

      const parsedPaper = safeParseJson<{
        title: string;
        subject: string;
        grade: string;
        suggestedMinutes: number;
        summaryNote: string;
        questions: any[];
      } | null>(structuredResp.text, null);

      if (!parsedPaper || !Array.isArray(parsedPaper.questions) || parsedPaper.questions.length === 0) {
        return res.status(502).json({ error: "试卷内容解析未成功，请重试。" });
      }

      const validTypes = ["single_choice", "multiple_choice", "fill_blank", "short_answer"];
      const validDiffs = ["基础", "中等", "提高"];
      const validPrimKinds: FigurePrimitiveKind[] = [
        "rect",
        "cuboid",
        "circle",
        "line",
        "dashed_line",
        "arrow",
        "polygon",
        "polyline",
        "ground",
        "spring",
        "text",
      ];

      const finalQuestionsSource = isExtractAll
        ? parsedPaper.questions
        : parsedPaper.questions.slice(0, requestedCount);

      const normalizedQuestions: ExamQuestion[] = finalQuestionsSource.map((q, idx) => {
        const qType = validTypes.includes(q.type) ? q.type : "single_choice";
        const diff = validDiffs.includes(q.difficulty) ? q.difficulty : "中等";
        const options =
          qType === "single_choice" || qType === "multiple_choice"
            ? (Array.isArray(q.options) && q.options.length > 0 ? q.options : []).map((opt: any, oIdx: number) => ({
                label:
                  String(opt?.label || String.fromCharCode(65 + oIdx))
                    .replace(/[^A-Z]/gi, "")
                    .toUpperCase() || String.fromCharCode(65 + oIdx),
                text: String(opt?.text || "").replace(/^[A-D][\.\、\s]+/i, ""),
              }))
            : undefined;

        const cleanImageUrl =
          typeof q.imageUrl === "string" && isSafePublicUrl(q.imageUrl) ? q.imageUrl.trim() : undefined;

        let cleanFigureSpec: QuestionFigureSpec | undefined;
        if (q.figureSpec && Array.isArray(q.figureSpec.primitives) && q.figureSpec.primitives.length > 0) {
          const prims: FigurePrimitive[] = q.figureSpec.primitives
            .filter((p: any) => p && validPrimKinds.includes(p.kind))
            .slice(0, 60)
            .map((p: any) => ({
              kind: p.kind as FigurePrimitiveKind,
              x1: Number.isFinite(Number(p.x1)) ? Number(p.x1) : undefined,
              y1: Number.isFinite(Number(p.y1)) ? Number(p.y1) : undefined,
              x2: Number.isFinite(Number(p.x2)) ? Number(p.x2) : undefined,
              y2: Number.isFinite(Number(p.y2)) ? Number(p.y2) : undefined,
              width: Number.isFinite(Number(p.width)) ? Number(p.width) : undefined,
              height: Number.isFinite(Number(p.height)) ? Number(p.height) : undefined,
              depth: Number.isFinite(Number(p.depth)) ? Number(p.depth) : undefined,
              r: Number.isFinite(Number(p.r)) ? Number(p.r) : undefined,
              points: typeof p.points === "string" ? p.points : undefined,
              label: typeof p.label === "string" ? p.label.slice(0, 32) : undefined,
              stroke: typeof p.stroke === "string" ? p.stroke : undefined,
              fill: typeof p.fill === "string" ? p.fill : undefined,
            }));
          if (prims.length > 0) {
            cleanFigureSpec = {
              caption: String(q.figureSpec.caption || q.imageAlt || `第 ${idx + 1} 题配图`),
              viewBoxWidth: Number(q.figureSpec.viewBoxWidth) || 440,
              viewBoxHeight: Number(q.figureSpec.viewBoxHeight) || 240,
              primitives: prims,
            };
          }
        }

        const stemText = String(q.stem || "");
        const stemMentionsFigure =
          /(如图所示|如图|见下图|如下图|图甲|图乙|示意图|受力图|长方体木块|斜面上|滑轮|电路图|函数图像)/.test(
            stemText
          );
        const hasFigure = Boolean(q.hasFigure || cleanImageUrl || cleanFigureSpec || stemMentionsFigure);

        return {
          id: `q-${Date.now()}-${idx + 1}`,
          number: idx + 1,
          type: qType,
          score: Number(q.score) > 0 ? Number(q.score) : qType === "short_answer" ? 12 : 5,
          knowledgePoint: String(q.knowledgePoint || query || "核心考点"),
          difficulty: diff,
          stem: stemText,
          hasFigure,
          imageUrl: cleanImageUrl,
          imageAlt: typeof q.imageAlt === "string" ? q.imageAlt : undefined,
          figureSpec: cleanFigureSpec,
          options,
          answer: String(q.answer || "").trim(),
          hint: q.hint ? String(q.hint) : undefined,
          explanation: String(q.explanation || ""),
          sourceDomain: resource?.domain || selectedSites[0]?.domain,
          sourceUrl: resource?.url,
        };
      });

      // When deferFigures is false (e.g. direct API callers), generate missing figures inline
      if (!deferFigures) {
        const missingFigures = normalizedQuestions.filter(
          (q) => q.hasFigure && !q.imageUrl && (!q.figureSpec || q.figureSpec.primitives.length === 0)
        );
        if (missingFigures.length > 0) {
          try {
            const figMap = await generateFiguresForQuestions(ai, missingFigures);
            for (const q of normalizedQuestions) {
              const spec = figMap.get(q.number);
              if (spec) q.figureSpec = spec;
            }
          } catch {
            // Non-fatal: keep paper questions even if secondary figure generation fails
          }
        }
      }

      const totalScore = normalizedQuestions.reduce((acc, q) => acc + q.score, 0);

      const sourceUrls: SourceLink[] = [];
      const seenUrl = new Set<string>();
      const pushLink = (title: string, url: string, domain: string) => {
        if (!url || !isSafePublicUrl(url) || seenUrl.has(url)) return;
        seenUrl.add(url);
        sourceUrls.push({ title, url, domain });
      };

      if (resource) {
        pushLink(resource.title, resource.url, resource.domain);
      }
      for (const gl of retrievalGrounding) {
        const matched = matchSiteFromTextOrUrl(gl.url, gl.title, selectedSites);
        pushLink(gl.title || matched.name, gl.url, matched.domain);
        if (sourceUrls.length >= 5) break;
      }
      for (const r of allResources) {
        pushLink(r.title, r.url, r.domain);
        if (sourceUrls.length >= 5) break;
      }

      const paper: ExamPaper = {
        id: `paper-${Date.now()}`,
        title: parsedPaper.title || resource?.title || `${query} 练习卷`,
        mode,
        query: query || resource?.title || "",
        subject: parsedPaper.subject || "综合",
        grade: parsedPaper.grade || "同步阶段",
        totalScore,
        suggestedMinutes: Number(parsedPaper.suggestedMinutes) > 0 ? Number(parsedPaper.suggestedMinutes) : 90,
        sourceSites: Array.from(
          new Set([
            ...(resource?.siteName ? [resource.siteName] : []),
            ...selectedSites.slice(0, 4).map((s) => s.name),
          ])
        ),
        sourceUrls,
        downloadedAt: new Date().toISOString(),
        summaryNote:
          parsedPaper.summaryNote ||
          "已从所选作业网站检索并完整提取本套试题，可直接在下方作答并自动批改。",
        questions: normalizedQuestions,
      };

      paperCache.set(paperCacheKey, paper);
      res.json({ paper });
    } catch (err) {
      const { status, message } = getFriendlyGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 4b. Dedicated fast figure batch generation endpoint (avoids long single-request timeouts)
  app.post("/api/generate-figures", async (req, res) => {
    try {
      const rawQuestions = Array.isArray(req.body?.questions) ? req.body.questions : [];
      const items = rawQuestions
        .slice(0, 10)
        .map((q: any) => ({
          number: Number(q?.number),
          stem: String(q?.stem || "").slice(0, 800),
          knowledgePoint: typeof q?.knowledgePoint === "string" ? q.knowledgePoint.slice(0, 80) : undefined,
          imageAlt: typeof q?.imageAlt === "string" ? q.imageAlt.slice(0, 160) : undefined,
        }))
        .filter((q: any) => Number.isFinite(q.number) && q.stem.length > 0);

      if (items.length === 0) {
        return res.json({ figures: {} });
      }

      const ai = getGeminiClient();
      const figMap = await generateFiguresForQuestions(ai, items);
      const figures: Record<number, QuestionFigureSpec> = {};
      for (const [num, spec] of figMap.entries()) {
        figures[num] = spec;
      }
      res.json({ figures });
    } catch (err) {
      const { status, message } = getFriendlyGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. AI-assisted grading for subjective questions (fill_blank & short_answer)
  app.post("/api/grade-answer", async (req, res) => {
    try {
      const question: ExamQuestion | undefined = req.body?.question;
      const userAnswer: string = typeof req.body?.userAnswer === "string" ? req.body.userAnswer.trim() : "";

      if (!question || !question.stem) {
        return res.status(400).json({ error: "缺少题目信息。" });
      }
      if (!userAnswer) {
        return res.status(400).json({ error: "请先输入您的作答内容再提交批改。" });
      }

      const ai = getGeminiClient();
      const resp = await generateWithModelFallback(ai, (model) => ({
        model,
        contents: `请作为严谨且温和的学科老师，对以下学生的作答进行批改与点评。
题目（满分 ${question.score} 分）：${question.stem}
参考标准答案：${question.answer}
题目解析：${question.explanation}
学生作答：${userAnswer}

请判断学生的思路和结果是否正确（支持等价数学表达，例如 0.5 与 1/2 等价），给出得分（0 到 ${question.score} 之间的整数），并用简明扼要的中文给出具体批改建议和错因提示（可含 LaTeX 公式）。`,
        config: {
          responseMimeType: "application/json",
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isCorrect: { type: Type.BOOLEAN },
              scoreAwarded: { type: Type.INTEGER },
              feedback: { type: Type.STRING },
            },
            required: ["isCorrect", "scoreAwarded", "feedback"],
          },
        },
      }));

      const result = safeParseJson<SubjectiveGradeResult>(resp.text, {
        isCorrect: false,
        scoreAwarded: 0,
        feedback: "批改解析异常，请对照下方标准解析核对步骤。",
      });

      result.scoreAwarded = Math.min(Math.max(0, Number(result.scoreAwarded) || 0), question.score);
      res.json({ result });
    } catch (err) {
      const { status, message } = getFriendlyGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Ensure any unknown /api/* route or Express body-parser error always returns JSON (never HTML)
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "请求的接口路径不存在。" });
  });

  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith("/api")) {
      const status = typeof err?.status === "number" ? err.status : 400;
      const msg = err?.type === "entity.too.large"
        ? "提交的数据体过大，请精简后重试。"
        : err?.message || "请求格式错误";
      return res.status(status).json({ error: msg });
    }
    return next(err);
  });

  // Vite middleware in dev / static assets in prod
  if (process.env.NODE_ENV !== "production") {
    const vite = await import("vite");
    const viteServer = await vite.createServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(viteServer.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
