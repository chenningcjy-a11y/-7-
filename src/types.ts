export type SiteCategory = "综合题库" | "免费试卷" | "名校真题" | "解析答疑" | "自定义";

export interface HomeworkSite {
  id: string;
  name: string;
  domain: string;
  category: SiteCategory;
  stages: string[];
  description: string;
  isFreeFriendly: boolean;
  isCustom?: boolean;
}

export type SearchMode = "paper" | "knowledge";

export interface DiscoveredResource {
  id: string;
  title: string;
  url: string;
  domain: string;
  siteName: string;
  snippet: string;
  resourceType: "整套试卷" | "知识点专题" | "真题解析";
}

export type QuestionType = "single_choice" | "multiple_choice" | "fill_blank" | "short_answer";

export interface QuestionOption {
  label: string;
  text: string;
}

export type FigurePrimitiveKind =
  | "rect"
  | "cuboid"
  | "circle"
  | "line"
  | "dashed_line"
  | "arrow"
  | "polygon"
  | "polyline"
  | "ground"
  | "spring"
  | "text";

export interface FigurePrimitive {
  kind: FigurePrimitiveKind;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  width?: number;
  height?: number;
  depth?: number;
  r?: number;
  points?: string;
  label?: string;
  stroke?: string;
  fill?: string;
}

export interface QuestionFigureSpec {
  caption: string;
  viewBoxWidth: number;
  viewBoxHeight: number;
  primitives: FigurePrimitive[];
}

export interface ExamQuestion {
  id: string;
  number: number;
  type: QuestionType;
  score: number;
  knowledgePoint: string;
  difficulty: "基础" | "中等" | "提高";
  stem: string;
  hasFigure?: boolean;
  imageUrl?: string;
  imageAlt?: string;
  figureSpec?: QuestionFigureSpec;
  options?: QuestionOption[];
  answer: string;
  explanation: string;
  hint?: string;
  sourceDomain?: string;
  sourceUrl?: string;
}

export interface SourceLink {
  title: string;
  url: string;
  domain: string;
}

export interface ExamPaper {
  id: string;
  title: string;
  mode: SearchMode;
  query: string;
  subject: string;
  grade: string;
  totalScore: number;
  suggestedMinutes: number;
  sourceSites: string[];
  sourceUrls: SourceLink[];
  downloadedAt: string;
  summaryNote: string;
  questions: ExamQuestion[];
}

export interface SubjectiveGradeResult {
  isCorrect: boolean;
  scoreAwarded: number;
  feedback: string;
}

export interface SavedMistake {
  id: string;
  savedAt: string;
  paperTitle: string;
  subject: string;
  question: ExamQuestion;
  userAnswer?: string;
}
