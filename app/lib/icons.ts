import {
  Activity,
  Award,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Cloud,
  Code2,
  Compass,
  Cpu,
  Database,
  FileText,
  Gauge,
  GitBranch,
  Globe,
  KeyRound,
  Layers,
  LayoutGrid,
  LifeBuoy,
  Lock,
  Mail,
  MessageSquare,
  Network,
  Package,
  Rocket,
  Search,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Terminal,
  TrendingUp,
  Users,
  Workflow,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/**
 * 门户受控静态线性图标白名单（杜绝全量 lucide-react 动态导入破坏 Tree-shaking）：
 * 1. 兼容裸名称（`shield`、`layers`）、短横线/下划线/驼峰（`shield-check`、`bar_chart`）与 `lucide:` 前缀（`lucide:globe`）；
 * 2. 未收录或空值统一平稳回落为默认线性图标 `Layers`，绝不抛错或渲染空白占位。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PORTAL_ICON_REGISTRY: Readonly<Record<string, LucideIcon>> = {
  activity: Activity,
  award: Award,
  barchart: BarChart3,
  barchart3: BarChart3,
  chart: BarChart3,
  book: BookOpen,
  bookopen: BookOpen,
  docs: BookOpen,
  briefcase: Briefcase,
  building: Building2,
  building2: Building2,
  enterprise: Building2,
  check: CheckCircle2,
  checkcircle: CheckCircle2,
  checkcircle2: CheckCircle2,
  clock: Clock,
  cloud: Cloud,
  code: Code2,
  code2: Code2,
  compass: Compass,
  cpu: Cpu,
  database: Database,
  file: FileText,
  filetext: FileText,
  gauge: Gauge,
  performance: Gauge,
  gitbranch: GitBranch,
  globe: Globe,
  key: KeyRound,
  keyround: KeyRound,
  layers: Layers,
  grid: LayoutGrid,
  layoutgrid: LayoutGrid,
  lifebuoy: LifeBuoy,
  support: LifeBuoy,
  lock: Lock,
  mail: Mail,
  message: MessageSquare,
  messagesquare: MessageSquare,
  network: Network,
  package: Package,
  rocket: Rocket,
  search: Search,
  server: Server,
  settings: Settings,
  shield: Shield,
  shieldcheck: ShieldCheck,
  security: ShieldCheck,
  sparkles: Sparkles,
  terminal: Terminal,
  trending: TrendingUp,
  trendingup: TrendingUp,
  users: Users,
  workflow: Workflow,
  wrench: Wrench,
  zap: Zap,
};

export const DEFAULT_PORTAL_ICON: LucideIcon = Layers;

/**
 * 将后端配置的图标标识解析为静态线性 Lucide 图标组件，并标明是否命中白名单。
 */
export function resolvePortalFeatureIcon(rawName: string | null | undefined): {
  readonly Icon: LucideIcon;
  readonly resolvedKey: string;
  readonly isFallback: boolean;
} {
  if (!rawName) {
    return { Icon: DEFAULT_PORTAL_ICON, resolvedKey: 'layers', isFallback: true };
  }
  const trimmed = rawName.trim().toLowerCase();
  if (!trimmed) {
    return { Icon: DEFAULT_PORTAL_ICON, resolvedKey: 'layers', isFallback: true };
  }
  // 兼容 lucide:shield-check 等命名空间前缀及中划线/下划线变体
  const withoutPrefix = trimmed.replace(/^lucide:/, '');
  const compactKey = withoutPrefix.replace(/[-_\s]+/g, '');
  const matched = PORTAL_ICON_REGISTRY[compactKey];
  if (matched) {
    return { Icon: matched, resolvedKey: compactKey, isFallback: false };
  }
  return { Icon: DEFAULT_PORTAL_ICON, resolvedKey: 'layers', isFallback: true };
}
